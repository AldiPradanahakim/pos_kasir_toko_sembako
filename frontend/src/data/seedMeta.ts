/** Versi data lokal. Naikkan bila seed master/stok berubah agar perangkat lama ikut diperbarui. */
export const OFFLINE_SEED_VERSION = '4';
export const SEED_SOURCE =
  'Stok_Barang_Toko.xlsx + Stok_Snack_Minuman_Kopi_Tanpa_Harga.xlsx + Daftar_Harga_Kemasan_Rokok_Plastik.xlsx';

/** Tambahan stok satu kali untuk semua produk (diterapkan ke perangkat lama lewat migrasi). */
export const TAMBAHAN_STOK = 1000;
export const PENANDA_TAMBAHAN_STOK = 'bonus_stok_1000';

/** Migrasi satu kali: isi produk berstok 0 menjadi 1000 tanpa menghapus data apa pun. */
export const PENANDA_ISI_STOK_KOSONG = 'isi_stok_kosong_1000';
export const ISI_STOK_KOSONG = 1000;
