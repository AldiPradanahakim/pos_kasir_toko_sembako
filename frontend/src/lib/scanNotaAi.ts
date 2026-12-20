import { alamatServer } from '../api';
import type { Product, ProductAlias, ProductUnit } from '../types';
import { kompresFotoNota } from './kompresFotoNota';
import { diAplikasiNative } from './native';
import { normalSatuan, tebakProduk } from './ocrParse.ts';
import { pilihSatuan, type BarisNotaKasir } from './notaKasir.ts';
export type TahapScanNotaAi = 'kompres' | 'unggah' | 'tunggu';
export type ProgresScanNotaAi = { tahap: TahapScanNotaAi; persen?: number };
export type OpsiScanNotaAi = {
  /** Dipanggil saat tahap proses berubah; persen hanya diisi saat upload. */
  onProgres?: (progres: ProgresScanNotaAi) => void;
  /** Batalkan kompresi/upload/menunggu jawaban AI. */
  signal?: AbortSignal;
  /** Batas waktu upload + menunggu Gemini (di luar kompresi foto). */
  timeoutMs?: number;
};

/** Bentuk satu baris JSON dari POST /api/scan-nota (Gemini). */
export type HasilScanNotaAi = {
  product_id: number | null;
  nama_barang: string;
  qty: number;
  satuan: string;
};

/**
 * Alamat endpoint Scan Nota AI: alamat server tersimpan (Pengaturan / layar scan) atau
 * bawaan build, lalu path relatif untuk browser yang satu origin dengan backend.
 */
function alamatScanNota(base: string): string {
  return base ? `${base}/api/scan-nota` : '/api/scan-nota';
}

function ambilDaftarBalasan(data: unknown): unknown[] | null {
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object' && 'items' in data && Array.isArray(data.items)) return data.items;
  return null;
}

function ambilPesanError(data: unknown): string | null {
  if (data && typeof data === 'object' && 'error' in data && typeof data.error === 'string') {
    return data.error;
  }
  return null;
}

function rapikanHasil(data: unknown): HasilScanNotaAi[] {
  const daftar = ambilDaftarBalasan(data);
  if (!daftar) throw new Error('Balasan Scan Nota AI tidak valid.');

  const hasil: HasilScanNotaAi[] = [];
  for (const raw of daftar) {
    if (!raw || typeof raw !== 'object') continue;
    const nama = 'nama_barang' in raw && typeof raw.nama_barang === 'string' ? raw.nama_barang.trim() : '';
    if (!nama) continue;
    const idMentah = 'product_id' in raw ? Number(raw.product_id) : NaN;
    const productId = Number.isInteger(idMentah) && idMentah > 0 ? idMentah : null;
    const qtyMentah = 'qty' in raw ? Number(raw.qty) : NaN;
    const qty = Number.isFinite(qtyMentah) && qtyMentah > 0 ? Math.max(1, Math.round(qtyMentah)) : 1;
    const satuan =
      'satuan' in raw && typeof raw.satuan === 'string' && raw.satuan.trim() ? raw.satuan.trim() : 'pcs';
    hasil.push({ product_id: productId, nama_barang: nama, qty, satuan });
  }
  return hasil;
}

/**
 * Unggah FormData lewat XHR supaya progres upload nyata bisa ditampilkan dan request
 * benar-benar dibatalkan saat kasir menekan Batalkan. XHR dipakai, bukan fetch, karena
 * fetch tidak memberi progres unggahan.
 */
function unggahScanNota(
  url: string,
  form: FormData,
  opsi: { onProgres?: (p: ProgresScanNotaAi) => void; signal?: AbortSignal; timeoutMs: number },
): Promise<{ status: number; data: unknown }> {
  const { promise, resolve, reject } = Promise.withResolvers<{ status: number; data: unknown }>();
  const xhr = new XMLHttpRequest();
  let selesai = false;
  let waktuHabis = false;
  let timer: number | undefined;

  const bersihkan = () => {
    clearTimeout(timer);
    opsi.signal?.removeEventListener('abort', saatBatal);
  };
  const sukses = (hasil: { status: number; data: unknown }) => {
    if (selesai) return;
    selesai = true;
    bersihkan();
    resolve(hasil);
  };
  const gagal = (err: Error) => {
    if (selesai) return;
    selesai = true;
    bersihkan();
    reject(err);
  };
  const saatBatal = () => xhr.abort();

  xhr.open('POST', url);
  xhr.responseType = 'text';

  xhr.upload.onprogress = (e) => {
    if (selesai || !e.lengthComputable || e.total <= 0) return;
    const persen = Math.min(100, Math.round((e.loaded / e.total) * 100));
    opsi.onProgres?.(persen >= 100 ? { tahap: 'tunggu' } : { tahap: 'unggah', persen });
  };
  xhr.upload.onload = () => {
    if (!selesai) opsi.onProgres?.({ tahap: 'tunggu' });
  };

  xhr.onload = () => {
    let data: unknown = null;
    try {
      data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
    } catch {
      /* balasan bukan JSON; status HTTP tetap dipakai di bawah */
    }
    sukses({ status: xhr.status, data });
  };
  xhr.onerror = () =>
    gagal(
      new Error(
        'Tidak dapat terhubung ke server Scan Nota AI. Periksa koneksi ke server lalu coba lagi, atau input barang manual.',
      ),
    );
  xhr.onabort = () => {
    if (waktuHabis) {
      gagal(new Error('Scan Nota AI terlalu lama merespons. Coba lagi atau input barang manual.'));
    } else {
      gagal(new Error('Scan Nota AI dibatalkan.'));
    }
  };

  if (opsi.signal) {
    if (opsi.signal.aborted) {
      gagal(new Error('Scan Nota AI dibatalkan.'));
      return promise;
    }
    opsi.signal.addEventListener('abort', saatBatal, { once: true });
  }

  // Timeout hanya mencakup upload + menunggu jawaban AI; kompresi di perangkat tidak dihitung.
  timer = globalThis.setTimeout(() => {
    waktuHabis = true;
    xhr.abort();
  }, opsi.timeoutMs);

  try {
    xhr.send(form);
  } catch {
    gagal(
      new Error(
        'Tidak dapat terhubung ke server Scan Nota AI. Periksa koneksi server lalu coba lagi, atau input barang manual.',
      ),
    );
  }
  return promise;
}

/** Kirim foto nota ke backend Gemini. Melempar Error berpesan jelas saat offline/gagal. */
export async function kirimScanNotaAi(
  file: File,
  opsi: OpsiScanNotaAi = {},
): Promise<HasilScanNotaAi[]> {
  const { onProgres, signal, timeoutMs = 80_000 } = opsi;

  if (signal?.aborted) throw new Error('Scan Nota AI dibatalkan.');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(
      'Perangkat sedang offline. Scan Nota AI butuh koneksi internet; gunakan tab Offline atau input barang manual.',
    );
  }

  const base = alamatServer();
  if (!base && diAplikasiNative()) {
    throw new Error(
      'Alamat server Scan Nota (AI) belum diatur. Buka Pengaturan → Server Scan Nota (AI) atau isi alamat server di tab Scan Nota (AI), lalu coba lagi.',
    );
  }

  // Foto kamera HP (3-10 MB) dipampatkan dulu agar upload lewat Tailscale/data seluler cepat.
  onProgres?.({ tahap: 'kompres' });
  let berkas = file;
  try {
    berkas = await kompresFotoNota(file);
  } catch {
    berkas = file;
  }
  if (signal?.aborted) throw new Error('Scan Nota AI dibatalkan.');

  const form = new FormData();
  form.append('nota', berkas, berkas.name || 'nota.jpg');
  onProgres?.({ tahap: 'unggah', persen: 0 });

  const { status, data } = await unggahScanNota(alamatScanNota(base), form, {
    onProgres,
    signal,
    timeoutMs,
  });

  if (status < 200 || status >= 300) {
    const pesanServer = ambilPesanError(data);
    throw new Error(pesanServer || `Scan Nota AI gagal (HTTP ${status}). Coba lagi atau input manual.`);
  }

  return rapikanHasil(data);
}

function normalNama(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function namaMirip(a: string, b: string): boolean {
  const x = normalNama(a);
  const y = normalNama(b);
  if (!x || !y) return false;
  if (x === y || x.includes(y) || y.includes(x)) return true;
  const tx = new Set(x.split(' ').filter((t) => t.length >= 3));
  const ty = y.split(' ').filter((t) => t.length >= 3);
  if (!tx.size || !ty.length) return false;
  const sama = ty.filter((t) => tx.has(t)).length;
  return sama >= 2 || (sama >= 1 && Math.min(tx.size, ty.length) === 1);
}

/** "bks"/"bungkus" pada produk yang hanya punya pcs dianggap 1 bungkus = 1 pcs. */
function pilihSatuanAi(units: ProductUnit[], kata: string): { unit: ProductUnit | null; cocok: boolean } {
  const hasil = pilihSatuan(units, kata);
  if (hasil.cocok) return hasil;
  const baku = normalSatuan(kata);
  if (baku === 'pack' || baku === 'bungkus') {
    const pcs = units.find((u) => normalSatuan(u.unit_name) === 'pcs');
    if (pcs) return { unit: pcs, cocok: true };
  }
  return hasil;
}

/**
 * Ubah JSON hasil Gemini menjadi baris nota yang bisa diperiksa/diedit kasir.
 * id dari katalog PostgreSQL dipakai bila produknya ada di katalog perangkat; nama barang
 * tetap dicocokkan ke katalog lokal karena id kedua database bisa berbeda.
 */
export function barisDariHasilAi(
  hasil: HasilScanNotaAi[],
  produk: Product[],
  alias: ProductAlias[] = [],
  mulaiKunci = 0,
): { baris: BarisNotaKasir[]; kunciBerikut: number } {
  const peta = new Map(produk.map((p) => [p.id, p]));
  let kunci = mulaiKunci;

  const baris = hasil.map((item) => {
    const tebakan = tebakProduk(item.nama_barang, produk, alias);
    let p = tebakan !== null ? peta.get(tebakan) : undefined;

    if (!p && item.product_id !== null) {
      const kandidat = peta.get(item.product_id);
      if (kandidat && namaMirip(kandidat.name, item.nama_barang)) p = kandidat;
    }

    const cocokSatuan = p ? pilihSatuanAi(p.units, item.satuan) : { unit: null, cocok: false };
    const catatan = !p
      ? item.product_id !== null
        ? `AI mencocokkan produk id ${item.product_id} di katalog server, tetapi produk itu tidak ada di katalog perangkat. Pilih produk manual.`
        : 'Produk belum dikenali. Pilih sendiri atau biarkan tidak dicentang.'
      : p.units.length === 0
        ? 'Produk ini belum punya satuan/harga di master. Lengkapi dulu di halaman Produk.'
        : !cocokSatuan.cocok
          ? `Satuan "${item.satuan}" tidak ada di produk ini (${p.units.map((u) => u.unit_name).join(', ')}).`
          : null;

    return {
      kunci: ++kunci,
      nama: item.nama_barang,
      mentah: `${item.qty} ${item.satuan} ${item.nama_barang}`,
      satuanNota: item.satuan,
      productId: p?.id ?? null,
      unitId: cocokSatuan.unit?.unit_id ?? null,
      qty: item.qty,
      pilih: Boolean(p && cocokSatuan.unit),
      catatan,
    };
  });

  return { baris, kunciBerikut: kunci };
}
