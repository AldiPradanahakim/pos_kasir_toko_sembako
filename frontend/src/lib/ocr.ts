import { createWorker, PSM } from 'tesseract.js';
import { parseStruk } from './ocrParse';

/** Lebar sasaran gambar yang dikirim ke OCR: cukup besar untuk tulisan tangan, tetap hemat. */
const LEBAR_SASARAN = 2000;
/** Batas lebar & tinggi supaya kanvas dan data piksel tidak menghabiskan memori HP. */
const LEBAR_MAKS = 2600;
const TINGGI_MAKS = 4000;
/** Batas kenaikan skala untuk gambar sangat kecil (menghindari piksel raksasa buram). */
const SKALA_NAIK_MAKS = 4;

export type Progres = { status: string; progress: number };

const LABEL_PROGRES: Record<string, string> = {
  'loading tesseract core': 'Menyiapkan mesin pembaca',
  'initializing tesseract': 'Menyalakan mesin pembaca',
  'loading language traineddata': 'Mengunduh data bahasa Indonesia',
  'loading language traineddata (from cache)': 'Memuat data bahasa dari simpanan',
  'initializing api': 'Menyiapkan pembaca teks',
  'recognizing text': 'Membaca teks struk',
  'menyiapkan gambar': 'Menyiapkan gambar',
  'membaca variasi': 'Membaca teks struk',
};

export function labelProgres(status: string): string {
  return LABEL_PROGRES[status] ?? 'Memproses gambar';
}

type Varian = { kontras: HTMLCanvasElement; adaptif: HTMLCanvasElement; miring: number };

function buatKanvas(lebar: number, tinggi: number): { kanvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const kanvas = document.createElement('canvas');
  kanvas.width = lebar;
  kanvas.height = tinggi;
  const ctx = kanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Kanvas gambar tidak tersedia di peramban ini.');
  return { kanvas, ctx };
}

/** Integral image O(n) dari citra abu-abu (Uint32, hemat memori). */
function integralAbu(abu: Uint8Array, w: number, h: number): Uint32Array {
  const iw = w + 1;
  const integral = new Uint32Array(iw * (h + 1));
  for (let y = 0; y < h; y++) {
    let baris = 0;
    const atas = y * iw;
    const kini = (y + 1) * iw;
    const src = y * w;
    for (let x = 0; x < w; x++) {
      baris += abu[src + x];
      integral[kini + x + 1] = integral[atas + x + 1] + baris;
    }
  }
  return integral;
}

/** Ambang lokal berbasis rata-rata jendela (adaptif untuk cahaya tidak rata). */
function ambangAdaptif(
  abu: Uint8Array,
  w: number,
  h: number,
  integral: Uint32Array,
  keluar: Uint8Array,
): void {
  const ukuran = Math.max(21, Math.min(61, Math.round(Math.min(w, h) / 28) | 1));
  const setengah = Math.floor(ukuran / 2);
  const iw = w + 1;
  // Teks lebih gelap dari latar lokal. Offset kecil membuang tekstur kertas.
  const offset = 10;
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - setengah);
    const y1 = Math.min(h - 1, y + setengah);
    const atas = y0 * iw;
    const bawah = (y1 + 1) * iw;
    const baris = y * w;
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - setengah);
      const x1 = Math.min(w - 1, x + setengah);
      const jumlah = integral[bawah + x1 + 1] - integral[atas + x1 + 1] - integral[bawah + x0] + integral[atas + x0];
      const luas = (y1 - y0 + 1) * (x1 - x0 + 1);
      const rata = jumlah / luas;
      keluar[baris + x] = abu[baris + x] < rata - offset ? 0 : 255;
    }
  }
}

/** Buang bintik hitam terpisah (derau) dari citra biner hitam-putih. */
function buangBintik(bin: Uint8Array, w: number, h: number): void {
  const salinan = bin.slice();
  for (let y = 1; y < h - 1; y++) {
    const baris = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = baris + x;
      if (salinan[i] !== 0) continue;
      const tetangga =
        (salinan[i - w - 1] === 0 ? 1 : 0) +
        (salinan[i - w] === 0 ? 1 : 0) +
        (salinan[i - w + 1] === 0 ? 1 : 0) +
        (salinan[i - 1] === 0 ? 1 : 0) +
        (salinan[i + 1] === 0 ? 1 : 0) +
        (salinan[i + w - 1] === 0 ? 1 : 0) +
        (salinan[i + w] === 0 ? 1 : 0) +
        (salinan[i + w + 1] === 0 ? 1 : 0);
      if (tetangga <= 1) bin[i] = 255;
    }
  }
}

/**
 * Deteksi kemiringan ringan (-4°..+4°, langkah 0,5°) dengan profil proyeksi baris.
 * Diukur pada salinan biner yang diperkecil; dipakai hanya bila jelas lebih rapi.
 */
function deteksiMiring(bin: Uint8Array, w: number, h: number): number {
  const langkah = Math.max(1, Math.ceil(Math.max(w, h) / 600));
  const bw = Math.floor(w / langkah);
  const bh = Math.floor(h / langkah);
  const titik: [number, number][] = [];
  for (let y = 0; y < bh; y++) {
    const sy = y * langkah;
    for (let x = 0; x < bw; x++) {
      if (bin[sy * w + x * langkah] === 0) titik.push([x - bw / 2, y - bh / 2]);
    }
  }
  if (titik.length < 40) return 0;

  const tinggiProyeksi = Math.ceil(Math.hypot(bw, bh)) + 2;
  let terbaik = 0;
  let varTerbaik = 0;
  let varNol = 0;
  for (let derajat = -4; derajat <= 4.001; derajat += 0.5) {
    const rad = (derajat * Math.PI) / 180;
    const sin = Math.sin(rad);
    const cos = Math.cos(rad);
    const profil = new Uint32Array(tinggiProyeksi);
    const geser = Math.floor(tinggiProyeksi / 2);
    for (const [x, y] of titik) {
      const baris = Math.round(x * sin + y * cos) + geser;
      if (baris >= 0 && baris < tinggiProyeksi) profil[baris]++;
    }
    let jumlah = 0;
    let jumlahKuadrat = 0;
    for (const n of profil) {
      jumlah += n;
      jumlahKuadrat += n * n;
    }
    const rata = jumlah / tinggiProyeksi;
    const varians = jumlahKuadrat / tinggiProyeksi - rata * rata;
    if (derajat === 0) varNol = varians;
    if (varians > varTerbaik) {
      varTerbaik = varians;
      terbaik = derajat;
    }
  }
  // Hanya putar kalau perbaikan profil jelas; gambar lurus dibiarkan apa adanya.
  if (Math.abs(terbaik) < 0.5 || varTerbaik < varNol * 1.05) return 0;
  return terbaik;
}

/** Putar kanvas di atas latar putih; sudut kecil, ukuran kanvas mengikuti kotak pembatas. */
function putarKanvas(sumber: HTMLCanvasElement, derajat: number, halus: boolean): HTMLCanvasElement {
  if (!derajat) return sumber;
  const rad = (derajat * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const lebar = Math.ceil(sumber.width * cos + sumber.height * sin);
  const tinggi = Math.ceil(sumber.width * sin + sumber.height * cos);
  const { kanvas, ctx } = buatKanvas(lebar, tinggi);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, lebar, tinggi);
  ctx.imageSmoothingEnabled = halus;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(lebar / 2, tinggi / 2);
  // Koordinat diputar oleh `deteksiMiring` untuk meluruskan baris; kanvas perlu arah sebaliknya.
  ctx.rotate(-rad);
  ctx.drawImage(sumber, -sumber.width / 2, -sumber.height / 2);
  return kanvas;
}

/**
 * Siapkan dua varian gambar dari satu foto:
 * 1) kontras: abu-abu dengan rentang kecerahan direntangkan (bagus untuk kertas bersih);
 * 2) adaptif: ambang lokal hitam-putih + bersih dari bintik (bagus untuk tulisan tipis/
 *    pencahayaan tidak rata).
 */
async function siapkanVarian(file: File): Promise<Varian> {
  const bitmap = await createImageBitmap(file);
  let skalaNaik = LEBAR_SASARAN / bitmap.width;
  if (skalaNaik > SKALA_NAIK_MAKS) skalaNaik = SKALA_NAIK_MAKS;
  let skala = bitmap.width < LEBAR_SASARAN ? skalaNaik : 1;
  if (bitmap.width * skala > LEBAR_MAKS) skala = LEBAR_MAKS / bitmap.width;
  let lebar = Math.max(1, Math.round(bitmap.width * skala));
  let tinggi = Math.max(1, Math.round(bitmap.height * skala));
  if (tinggi > TINGGI_MAKS) {
    const kecil = TINGGI_MAKS / tinggi;
    lebar = Math.max(1, Math.round(lebar * kecil));
    tinggi = Math.max(1, Math.round(tinggi * kecil));
  }

  const { ctx: ctxAsal } = buatKanvas(lebar, tinggi);
  ctxAsal.imageSmoothingEnabled = true;
  ctxAsal.imageSmoothingQuality = 'high';
  ctxAsal.drawImage(bitmap, 0, 0, lebar, tinggi);
  bitmap.close();

  const gambar = ctxAsal.getImageData(0, 0, lebar, tinggi);
  const px = gambar.data;
  const n = lebar * tinggi;
  const abu = new Uint8Array(n);
  const histogram = new Uint32Array(256);
  for (let i = 0, j = 0; i < px.length; i += 4, j++) {
    const v = (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000;
    const bulat = Math.round(v);
    abu[j] = bulat;
    histogram[bulat]++;
  }

  // Rentang kontras dari persentil 2%..98% supaya kertas tetap putih dan tinta tetap hitam.
  const batasBawah = Math.floor(n * 0.02);
  const batasAtas = Math.floor(n * 0.98);
  let lo = 0;
  let hi = 255;
  let kumulatif = 0;
  for (let v = 0; v < 256; v++) {
    kumulatif += histogram[v];
    if (kumulatif >= batasBawah) {
      lo = v;
      break;
    }
  }
  kumulatif = 0;
  for (let v = 0; v < 256; v++) {
    kumulatif += histogram[v];
    if (kumulatif >= batasAtas) {
      hi = v;
      break;
    }
  }
  if (hi - lo < 20) {
    lo = Math.max(0, lo - 10);
    hi = Math.min(255, hi + 10);
  }
  const rentang = Math.max(1, hi - lo);

  const kontrasData = new ImageData(lebar, tinggi);
  const pxK = kontrasData.data;
  for (let j = 0, i = 0; j < n; j++, i += 4) {
    const v = Math.max(0, Math.min(255, Math.round(((abu[j] - lo) * 255) / rentang)));
    pxK[i] = pxK[i + 1] = pxK[i + 2] = v;
    pxK[i + 3] = 255;
  }
  const { kanvas: kanvasKontras, ctx: ctxKontras } = buatKanvas(lebar, tinggi);
  ctxKontras.putImageData(kontrasData, 0, 0);

  const integral = integralAbu(abu, lebar, tinggi);
  const bin = new Uint8Array(n);
  ambangAdaptif(abu, lebar, tinggi, integral, bin);
  buangBintik(bin, lebar, tinggi);

  const miring = deteksiMiring(bin, lebar, tinggi);

  const binData = new ImageData(lebar, tinggi);
  const pxB = binData.data;
  for (let j = 0, i = 0; j < n; j++, i += 4) {
    const v = bin[j];
    pxB[i] = pxB[i + 1] = pxB[i + 2] = v;
    pxB[i + 3] = 255;
  }
  const { kanvas: kanvasAdaptif, ctx: ctxAdaptif } = buatKanvas(lebar, tinggi);
  ctxAdaptif.putImageData(binData, 0, 0);

  return {
    kontras: putarKanvas(kanvasKontras, miring, true),
    adaptif: putarKanvas(kanvasAdaptif, miring, false),
    miring,
  };
}

/**
 * Siapkan foto struk (versi kontras) sebagai PNG. Dipertahankan untuk pemanggil lama;
 * `bacaTeks` memakai kedua varian hasil `siapkanVarian`.
 */
export async function siapkanGambar(file: File): Promise<Blob> {
  const { kontras } = await siapkanVarian(file);
  return await new Promise<Blob>((selesai, gagal) => {
    kontras.toBlob((b) => (b ? selesai(b) : gagal(new Error('Gagal menyiapkan gambar.'))), 'image/png');
  });
}

/** Nilai kualitas teks OCR: kata & baris yang terbaca, plus baris yang bisa diurai. */
function skorTeks(teks: string): number {
  const baris = teks.split(/\r?\n/).map((b) => b.trim()).filter(Boolean);
  let skor = 0;
  for (const b of baris) {
    const kata = b.match(/\p{L}{2,}/gu) ?? [];
    const simbol = (b.match(/[^\p{L}\p{N}\s.,:/()%-]/gu) ?? []).length;
    skor += kata.length * 2 + Math.min(b.length, 40) * 0.02;
    // Baris penuh simbol hampir pasti salah baca.
    if (simbol > 0 && simbol > kata.length * 3) skor -= simbol;
  }
  skor += parseStruk(teks, { tanpaHarga: true }).length * 1.5;
  return skor;
}

/**
 * Aset OCR dilayani dari origin sendiri (`frontend/public/ocr`), bukan dari CDN.
 *
 * Alasannya keamanan: kode yang diunduh dari CDN pihak ketiga berjalan di origin aplikasi
 * ini. Kalau CDN-nya disusupi, skrip itu bisa membaca token kasir di localStorage. Dengan
 * semua aset di `self`, CSP bisa menutup jalur keluar sepenuhnya (`default-src 'self'`).
 *
 * - worker.min.js          : 124 KB, dari paket tesseract.js
 * - core/*.wasm.js         : dua varian (SIMD dan biasa); pemilihnya ada di dalam worker
 * - lang/ind.traineddata   : data bahasa Indonesia (tessdata_best, tanpa gzip), di-cache
 *                            tesseract.js di IndexedDB
 *
 * Catatan APK: Android AAPT meng-gunzip berkas `.gz` di `assets/public`, sehingga
 * permintaan `/ocr/lang/ind.traineddata.gz` akan 404. Karena itu model disimpan mentah
 * dan `gzip: false`.
 */
const OCR_BASE = '/ocr';

export async function bacaTeks(file: File, lapor?: (p: Progres) => void): Promise<string> {
  lapor?.({ status: 'menyiapkan gambar', progress: 0.02 });
  const varian = await siapkanVarian(file);

  const laporan = (status: string, progress: number) => {
    lapor?.({ status, progress: Math.max(0, Math.min(1, progress)) });
  };

  let fase: 'muat' | 'baca' = 'muat';
  let indeksPutaran = 0;
  let jumlahPutaran = 1;
  const worker = await createWorker('ind', 1, {
    workerPath: `${OCR_BASE}/worker.min.js`,
    corePath: `${OCR_BASE}/core`,
    langPath: `${OCR_BASE}/lang`,
    gzip: false,
    logger: (m: { status: string; progress: number }) => {
      if (fase === 'muat') laporan(m.status, m.progress * 0.15);
      else laporan(m.status, 0.15 + ((indeksPutaran + m.progress) / jumlahPutaran) * 0.85);
    },
  });

  try {
    const putaran: { kanvas: HTMLCanvasElement; psm: PSM }[] = [
      { kanvas: varian.kontras, psm: PSM.SINGLE_BLOCK },
      { kanvas: varian.adaptif, psm: PSM.SINGLE_BLOCK },
    ];
    // Catatan daftar belanja tulisan tangan sering tersebar; tambah satu putaran
    // sparse-text bila dua putaran utama belum menghasilkan baris yang bisa diurai.
    fase = 'baca';
    jumlahPutaran = putaran.length;
    let terbaik = '';
    let skorTerbaik = -Infinity;
    for (indeksPutaran = 0; indeksPutaran < putaran.length; indeksPutaran++) {
      const p = putaran[indeksPutaran];
      await worker.setParameters({
        tessedit_pageseg_mode: p.psm,
        preserve_interword_spaces: '1',
        user_defined_dpi: '300',
      });
      laporan('membaca variasi', 0.15 + (indeksPutaran / jumlahPutaran) * 0.85);
      const hasil = await worker.recognize(p.kanvas);
      const teks = hasil.data.text ?? '';
      const skor = skorTeks(teks);
      if (skor > skorTerbaik) {
        skorTerbaik = skor;
        terbaik = teks;
      }
    }
    // Tulisan tangan yang tersebar (poin-poin daftar belanja) sering gagal di mode blok.
    // Bila belum ada satu baris pun yang bisa diurai, coba mode teks tersebar.
    if (parseStruk(terbaik, { tanpaHarga: true }).length === 0) {
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
        preserve_interword_spaces: '1',
        user_defined_dpi: '300',
      });
      laporan('membaca tulisan tangan', 0.95);
      const hasilSparse = await worker.recognize(varian.adaptif);
      const teksSparse = hasilSparse.data.text ?? '';
      if (skorTeks(teksSparse) > skorTerbaik) terbaik = teksSparse;
    }
    return terbaik;
  } finally {
    await worker.terminate();
  }
}
