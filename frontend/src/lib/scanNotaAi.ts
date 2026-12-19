import { alamatServer } from '../api';
import type { Product, ProductAlias, ProductUnit } from '../types';
import { diAplikasiNative } from './native';
import { normalSatuan, tebakProduk } from './ocrParse.ts';
import { pilihSatuan, type BarisNotaKasir } from './notaKasir.ts';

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

/** Kirim foto nota ke backend Gemini. Melempar Error berpesan jelas saat offline/gagal. */
export async function kirimScanNotaAi(file: File, timeoutMs = 65_000): Promise<HasilScanNotaAi[]> {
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

  const form = new FormData();
  form.append('nota', file, file.name || 'nota.jpg');

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(alamatScanNota(base), { method: 'POST', body: form, signal: ctrl.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Scan Nota AI terlalu lama merespons. Coba lagi atau input barang manual.');
    }
    throw new Error(
      'Tidak dapat terhubung ke server Scan Nota AI. Periksa koneksi ke server lalu coba lagi, atau input barang manual.',
    );
  } finally {
    clearTimeout(timer);
  }

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* balasan bukan JSON; ditangani lewat status di bawah */
  }

  if (!res.ok) {
    const pesanServer = ambilPesanError(data);
    throw new Error(pesanServer || `Scan Nota AI gagal (HTTP ${res.status}). Coba lagi atau input manual.`);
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
