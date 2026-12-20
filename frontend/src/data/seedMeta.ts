/** Versi data lokal. Naikkan bila seed master/stok berubah agar perangkat lama ikut diperbarui. */
export const OFFLINE_SEED_VERSION = '4';
export const SEED_SOURCE =
  'Stok_Barang_Toko.xlsx + Stok_Snack_Minuman_Kopi_Tanpa_Harga.xlsx';

/** Tambahan stok satu kali untuk semua produk (diterapkan ke perangkat lama lewat migrasi). */
export const TAMBAHAN_STOK = 1000;
export const PENANDA_TAMBAHAN_STOK = 'bonus_stok_1000';
