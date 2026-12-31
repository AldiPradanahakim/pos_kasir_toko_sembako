import { simpanPenjualanLokal } from './lib/localRepo';
import { hitungStok } from './lib/stock';
import type { MetodeBayar } from './types';

export { hitungStok };

export interface KeranjangItem {
  product_id: number;
  name: string;
  unit_id: number;
  unit_name: string;
  isi: number;
  qty: number;
  harga: number;
  harga_asli: number;
  alasan_ubah_harga: string;
}

/** Semua data sudah lokal; tidak ada master data yang perlu ditarik dari server. */
export async function pullSync(): Promise<boolean> {
  return true;
}

/** Tidak ada antrean jaringan pada mode lokal penuh. */
export async function drainQueue(): Promise<void> {}

export async function ulangiPenjualanDitolak(_uuid: string): Promise<void> {}

/** Simpan transaksi langsung ke database lokal (satu transaksi atomik). */
export async function simpanPenjualan(args: {
  items: KeranjangItem[];
  metode_bayar: MetodeBayar;
  dibayar: number;
  kasir: string;
  nama_pelanggan?: string;
  sapaan?: string | null;
}): Promise<{ uuid: string; no_struk: string }> {
  return simpanPenjualanLokal({
    items: args.items.map((it) => ({
      product_id: it.product_id,
      unit_id: it.unit_id,
      qty: it.qty,
      harga: it.harga,
      harga_asli: it.harga_asli,
      alasan_ubah_harga: it.alasan_ubah_harga,
    })),
    metode_bayar: args.metode_bayar,
    dibayar: args.dibayar,
    kasir: args.kasir,
    nama_pelanggan: args.nama_pelanggan,
    sapaan: args.sapaan,
  });
}

/** Tidak ada sinkronisasi latar belakang; seluruh data berada di perangkat. */
export function mulaiSync(): void {}
