import express from 'express';
import multer from 'multer';
import { GoogleGenAI, Type } from '@google/genai';
import { q } from '../db.js';
import { ApiError } from '../lib.js';

const router = express.Router();

const MODEL_DIMINTA = 'gemini-3.5-flash-lite';
const MODEL_CADANGAN = 'gemini-3.1-flash-lite';
const MAKS_UKURAN_GAMBAR = 10 * 1024 * 1024;
const MAKS_BARIS = 200;
// Harus lebih pendek dari timeout frontend (90 dtk) supaya klien selalu menerima alasan
// yang jelas, bukan abort upload tanpa jawaban.
const TIMEOUT_AI_MS = 45_000;

const MIME_GAMBAR = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const EKSTENSI_GAMBAR = /\.(jpe?g|png|webp|heic|heif)$/i;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAKS_UKURAN_GAMBAR, files: 1, fields: 5 },
  fileFilter(_req, file, cb) {
    const tipe = (file.mimetype || '').toLowerCase();
    const tipeDiizinkan = MIME_GAMBAR.has(tipe);
    // Sebagian WebView mengirim MIME kosong/octet-stream untuk hasil kamera; nama berkas
    // tetap bisa menentukan apakah itu gambar. Tipe yang jelas bukan gambar selalu ditolak.
    const ekstensiGambar = (!tipe || tipe === 'application/octet-stream') && EKSTENSI_GAMBAR.test(file.originalname || '');
    if (tipeDiizinkan || ekstensiGambar) return cb(null, true);
    cb(new ApiError(400, 'Format foto nota harus JPG, PNG, WEBP, HEIC, atau HEIF.'));
  },
});

/** Ambil berkas field `nota` dan ubah galat multer menjadi jawaban JSON yang jelas. */
function terimaFotoNota(req, res, next) {
  upload.single('nota')(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: 'Ukuran foto nota maksimal 10 MB.' });
      }
      if (err.code === 'LIMIT_UNEXPECTED_FILE') {
        return res.status(400).json({ error: "Unggah foto dengan field bernama 'nota'." });
      }
      return res.status(400).json({ error: 'Gagal menerima foto nota.' });
    }
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  });
}

/**
 * Endpoint scan nota AI bisa dipanggil aplikasi kasir yang login-nya lokal (token sesi
 * perangkat tidak dikenal database server), jadi dibatasi per IP agar kuota Gemini tidak
 * bisa dihabiskan sembarang perangkat di jaringan toko.
 */
const catatanScan = new Map();
const JENDELA_SCAN_MS = 60_000;
const MAKS_ENTRI_SCAN = 2000;

function batasScanPerMenit() {
  const n = Number(process.env.SCAN_NOTA_MAKS_PER_MENIT ?? 10);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 10;
}

function rateLimitScanNota(req, res, next) {
  const now = Date.now();
  const maks = batasScanPerMenit();

  for (const [ip, e] of catatanScan) {
    if (now - e.mulai >= JENDELA_SCAN_MS) catatanScan.delete(ip);
  }
  while (catatanScan.size >= MAKS_ENTRI_SCAN) {
    catatanScan.delete(catatanScan.keys().next().value);
  }

  const ip = req.ip || req.socket?.remoteAddress || 'tanpa-ip';
  let e = catatanScan.get(ip);
  if (!e || now - e.mulai >= JENDELA_SCAN_MS) {
    e = { mulai: now, jumlah: 0 };
    catatanScan.set(ip, e);
  }
  if (e.jumlah >= maks) {
    const retryAfter = Math.max(1, Math.ceil((e.mulai + JENDELA_SCAN_MS - now) / 1000));
    res.set('Retry-After', String(retryAfter));
    return res.status(429).json({
      error: `Terlalu banyak scan nota dalam satu menit. Coba lagi dalam ${retryAfter} detik.`,
    });
  }
  e.jumlah += 1;
  next();
}

/** Hanya untuk tes: kosongkan catatan rate limit. */
export function bersihkanCatatanScanNota() {
  catatanScan.clear();
}

/** Daftar produk aktif yang boleh dipakai AI untuk mencocokkan nama barang. */
async function ambilKatalogProduk() {
  const { rows } = await q('SELECT id, name FROM products WHERE is_active = true ORDER BY name');
  const produk = rows.map((r) => ({ id: r.id, name: r.name }));
  return { produk, idValid: new Set(produk.map((p) => p.id)) };
}

/** Format ringkas satu baris per produk: lebih sedikit token = AI lebih cepat menjawab. */
function formatKatalog(produk) {
  if (!produk.length) return '(katalog produk kosong)';
  return produk.map((p) => `${p.id}|${p.name}`).join('\n');
}

const INSTRUKSI = `Kamu adalah pembaca nota belanja tulisan tangan untuk toko grosir di Indonesia.
Tugasmu membaca foto nota dan mengembalikan daftar barang yang tertulis pada nota.

Aturan:
1. Setiap baris barang pada nota menjadi satu objek dengan field product_id, nama_barang, qty, dan satuan.
2. nama_barang adalah nama barang seperti tertulis di nota, tanpa angka qty dan tanpa kata satuan.
3. qty adalah jumlah barang, bilangan bulat positif. Jika tidak tertulis, gunakan 1.
4. satuan mengikuti singkatan warung berikut:
   - "r", "rcg", "renteng", "rentengan" = "renceng"
   - "bks", "bungkus" = "bungkus"
   - "pcs", "pc" = "pcs"
   - "pak", "p" = "pack"
   - "d", "dus" = "dus"
   - "sl", "slop" = "slop"
   - "b", "bal" = "bal"
   - "kr", "karung" = "karung"
   - "kg" = "kg"
   Jika satuan tidak tertulis, gunakan "pcs".
   Contoh tulisan tangan: "Kapal Api 5r" = nama_barang "Kapal Api", qty 5, satuan "renceng";
   "Floridina 2pcs" = nama_barang "Floridina", qty 2, satuan "pcs";
   "Teh Pucuk 1 dus" = nama_barang "Teh Pucuk", qty 1, satuan "dus";
   "Sosis Sonice 3 pack" = nama_barang "Sosis Sonice", qty 3, satuan "pack".
   Pisahkan angka qty dan singkatan satuan dari nama barang, termasuk bila ditulis menempel
   ("5r", "2pcs", "1dus").
5. product_id HARUS salah satu id pada KATALOG PRODUK dan hanya diisi jika nama barang di nota
   sangat yakin cocok dengan produk di katalog. Jika tidak yakin atau tidak ada yang cocok,
   isi product_id dengan null. Jangan pernah mengarang id.
6. Abaikan coretan, tanda centang, coretan harga, logo buku tulis (seperti SiDU), garis buku,
   tulisan header, tanggal, nomor nota, total, dan tulisan yang bukan barang.
7. Jangan mengarang barang yang tidak ada di nota. Jika tidak ada baris barang, kembalikan array kosong [].
8. Kembalikan hanya JSON array sesuai skema, tanpa teks lain.`;

/** Model yang sudah terbukti tidak tersedia untuk kunci API ini (404 dari Gemini). */
const modelTidakTersedia = new Set();

function modelDiminta() {
  return process.env.GEMINI_MODEL?.trim() || MODEL_DIMINTA;
}

function galatModelTidakAda(err) {
  const status = Number(err?.status);
  return status === 404 || /NOT_FOUND|no longer available/i.test(String(err?.message || ''));
}

/** Model sedang kelebihan beban (503/UNAVAILABLE): coba model cadangan, jangan diingat. */
function galatModelSibuk(err) {
  const status = Number(err?.status);
  return status === 503 || /UNAVAILABLE|high demand|overloaded/i.test(String(err?.message || ''));
}

function daftarModel() {
  const utama = modelDiminta();
  if (modelTidakTersedia.has(utama)) {
    return utama === MODEL_CADANGAN ? [utama] : [MODEL_CADANGAN];
  }
  return utama === MODEL_CADANGAN ? [utama] : [utama, MODEL_CADANGAN];
}

async function panggilGemini(ai, model, mimeType, dataGambar, teksPrompt, signal) {
  const ctrl = new AbortController();
  let waktuHabis = false;
  const timer = setTimeout(() => {
    waktuHabis = true;
    ctrl.abort();
  }, TIMEOUT_AI_MS);
  const saatBatal = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener('abort', saatBatal, { once: true });
  }
  try {
    return await ai.models.generateContent({
      model,
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType, data: dataGambar } },
            { text: teksPrompt },
          ],
        },
      ],
      config: {
        systemInstruction: INSTRUKSI,
        responseMimeType: 'application/json',
        responseSchema: SKEMA_RESPONS,
        temperature: 0,
        abortSignal: ctrl.signal,
      },
    });
  } catch (err) {
    if (waktuHabis) {
      const habis = new Error('AI terlalu lama merespons.');
      habis.name = 'TimeoutError';
      habis.status = 504;
      throw habis;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', saatBatal);
  }
}

const SKEMA_RESPONS = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      product_id: { type: Type.INTEGER, nullable: true },
      nama_barang: { type: Type.STRING },
      qty: { type: Type.NUMBER },
      satuan: { type: Type.STRING },
    },
    required: ['product_id', 'nama_barang', 'qty', 'satuan'],
    propertyOrdering: ['product_id', 'nama_barang', 'qty', 'satuan'],
  },
};

/** Validasi balasan AI: id asing menjadi null, qty dibulatkan minimal 1, baris kosong dibuang. */
function normalisasiHasil(teks, idValid) {
  if (!teks) throw new ApiError(502, 'AI tidak mengembalikan hasil bacaan nota.');
  let data;
  try {
    data = JSON.parse(teks);
  } catch {
    throw new ApiError(502, 'Format balasan AI tidak valid.');
  }
  if (!Array.isArray(data)) throw new ApiError(502, 'Balasan AI bukan daftar barang.');

  const hasil = [];
  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    const nama = String(item.nama_barang ?? '').trim();
    if (!nama) continue;

    const idMentah = Number(item.product_id);
    const productId = Number.isInteger(idMentah) && idValid.has(idMentah) ? idMentah : null;
    const qtyMentah = Number(item.qty);
    const qty = Number.isFinite(qtyMentah) && qtyMentah > 0 ? Math.max(1, Math.round(qtyMentah)) : 1;
    const satuan = String(item.satuan ?? '').trim() || 'pcs';

    hasil.push({
      product_id: productId,
      nama_barang: nama.slice(0, 200),
      qty,
      satuan: satuan.slice(0, 30),
    });
    if (hasil.length >= MAKS_BARIS) break;
  }
  return hasil;
}

router.post('/scan-nota', rateLimitScanNota, terimaFotoNota, async (req, res) => {
  if (!req.file?.buffer?.length) {
    throw new ApiError(400, "Foto nota wajib diunggah dengan field 'nota'.");
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new ApiError(503, 'Scan Nota AI belum dikonfigurasi di server (GEMINI_API_KEY kosong).');
  }

  const { produk, idValid } = await ambilKatalogProduk();
  const mimeType = req.file.mimetype && MIME_GAMBAR.has(req.file.mimetype.toLowerCase())
    ? req.file.mimetype.toLowerCase()
    : 'image/jpeg';

  const ai = new GoogleGenAI({ apiKey });
  const teksPrompt = `KATALOG PRODUK (format id|nama):\n${formatKatalog(produk)}\n\nBaca nota pada gambar dan kembalikan daftar barang sesuai skema.`;
  const dataGambar = req.file.buffer.toString('base64');

  // Klien menutup/membatalkan unggahan: hentikan panggilan Gemini agar kuota tidak
  // terbuang untuk jawaban yang tidak akan pernah dibaca.
  const batalKlien = new AbortController();
  let klienBatal = false;
  const tandaiBatal = () => {
    if (klienBatal) return;
    klienBatal = true;
    batalKlien.abort();
  };
  req.on('aborted', tandaiBatal);
  res.on('close', () => {
    if (!res.writableEnded) tandaiBatal();
  });

  // Model yang dikonfigurasi bisa menjawab 404 untuk kunci API baru; coba model cadangan
  // sekali, lalu ingat hasilnya agar permintaan berikutnya tidak membuang waktu.
  let respons = null;
  let errTerakhir = null;
  for (const model of daftarModel()) {
    try {
      respons = await panggilGemini(ai, model, mimeType, dataGambar, teksPrompt, batalKlien.signal);
      errTerakhir = null;
      break;
    } catch (err) {
      if (klienBatal) return;
      errTerakhir = err;
      if (galatModelTidakAda(err)) {
        modelTidakTersedia.add(model);
        console.warn(`[scan-nota] model ${model} tidak tersedia untuk kunci API ini, mencoba ${MODEL_CADANGAN}`);
        continue;
      }
      if (galatModelSibuk(err) && model !== daftarModel().at(-1)) {
        console.warn(`[scan-nota] model ${model} sedang sibuk, mencoba model cadangan`);
        continue;
      }
      break;
    }
  }

  if (klienBatal) return;

  if (!respons) {
    const err = errTerakhir;
    console.error('[scan-nota] panggilan Gemini gagal:', err?.message || err);
    const status = Number(err?.status);
    if (status === 429) {
      throw new ApiError(429, 'Kuota Gemini sedang penuh. Coba lagi nanti atau input barang secara manual.');
    }
    if (status === 503 || galatModelSibuk(err)) {
      throw new ApiError(503, 'Layanan AI sedang sibuk. Coba lagi beberapa saat atau input barang secara manual.');
    }
    if (status === 404) {
      throw new ApiError(502, 'Model Gemini tidak tersedia untuk kunci API ini. Periksa GEMINI_MODEL di server.');
    }
    if (status === 400 || status === 401 || status === 403) {
      throw new ApiError(502, 'Akses Gemini ditolak. Periksa GEMINI_API_KEY di server.');
    }
    if (status === 504 || err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new ApiError(504, 'AI terlalu lama merespons. Coba lagi atau input barang secara manual.');
    }
    throw new ApiError(502, 'Gagal membaca nota dengan AI. Periksa koneksi internet server lalu coba lagi.');
  }

  let teks;
  try {
    teks = respons.text;
  } catch {
    teks = undefined;
  }

  if (klienBatal) return;
  res.json(normalisasiHasil(teks, idValid));
});

export default router;
