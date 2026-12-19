# Rencana Rebuild Desain Toko Hakim

## Ringkasan perubahan desain lama
- Desain sebelumnya memakai biru royal/merah bata, logo lama, font Inter/system, latar bertekstur gradien, dan tombol kecil 40px.
- Yang sudah diganti: token Tailwind/CSS ke hijau `#17603F`, aksen `#F2A93B`, latar `#F4F5F3`, surface `#FFFFFF`, teks `#1C211E`, danger merah; font lokal Plus Jakarta Sans (`/fonts/plus-jakarta-sans-latin.woff2`); logo resmi `logo-toko-hakim.svg`; logo struk hitam `logo-toko-hakim-hitam.svg`; tombol minimal 44px; latar datar tanpa gradien/tekstur.
- Logika bisnis, database, dan alur transaksi tidak diubah.

## Urutan pengerjaan
1. **Fondasi brand** — token warna, font lokal, logo SVG, ikon PWA/Android, splash, favicon, logo struk hitam.
2. **Shell** — sidebar/header, Login, Superadmin, Pengaturan, Audit menggunakan token baru, datar, bersih.
3. **Halaman inti** — Kasir, Produk, Kategori, Satuan, Stok, Stok Scan, Stok Opname, Dashboard, komponen bersama.
4. **Halaman lain** — Riwayat, Riwayat Kas, Retur, Hutang & Piutang, Pelanggan, Pembelian, Arus Keuangan, Laporan, Struk/Laporan tutup kas.
5. **Verifikasi** — build, uji alur utama, cek sisa warna/logo/gradien desain lama, laporan file berubah.

## File utama yang diubah
- `frontend/tailwind.config.js`, `frontend/src/index.css`, `frontend/src/components/ui.tsx`
- `frontend/public/logo-toko-hakim.svg`, `logo-toko-hakim-hitam.svg`, `favicon.*`, `icons/*`, `fonts/*`
- `frontend/src/components/Layout.tsx`, `frontend/src/pages/Login.tsx`
- Seluruh halaman di `frontend/src/pages/**` dan komponen terkait tampilan
- `mobile/android/app/src/main/res/**`, `mobile/capacitor.config.json`
