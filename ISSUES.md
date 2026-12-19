# Issue Pengerjaan — Toko Hakim POS Offline

Dibuat untuk memisahkan pengerjaan agar tidak tumpang tindih. Setiap file punya satu pemilik.

| ID | Masalah / Permintaan | Ruang lingkup file | Status |
|---|---|---|---|
| #01 | Tombol cetak tidak bekerja di Android; sediakan dialog cetak sistem (printer bukan syarat, bisa Save PDF) | `mobile/android/app/src/main/java/id/tokohakim/pos/MainActivity.java`, `frontend/src/lib/print.ts`, `pages/Struk.tsx`, `components/LaporanTutupKas.tsx` | Dikerjakan |
| #02 | Bug halaman & fitur default hilang karena endpoint lokal belum lengkap | `db.ts`, `lib/localRepo.ts`, `api.ts`, `lib/reportsLokal.ts` | Dikerjakan |
| #03 | Sidebar kurang; kembalikan seluruh menu seperti laptop/default | `components/Layout.tsx`, `App.tsx` | Dikerjakan |
| #04 | Keyboard HP menutupi kolom/halaman yang diketik di semua halaman | `lib/keyboard.ts`, `main.tsx`, `index.html`, `components/Layout.tsx`, `components/ui.tsx` | Dikerjakan |
| #05 | UI terlalu kosong/simple; desain ulang elegan, konsisten, bukan template AI | `tailwind.config.js`, `index.css`, `components/ui.tsx`, semua halaman | Dikerjakan |
| #06 | Huruf & jarak terlalu besar di HP; sesuaikan skala mobile | `tailwind.config.js`, `components/ui.tsx`, semua halaman | Dikerjakan |
| #07 | Fitur Superadmin lengkap seperti laptop/default | `App.tsx`, `Layout.tsx`, `pages/Superadmin.tsx`, `api.ts` | Dikerjakan |
| #08 | Ganti semua logo aplikasi memakai `logo-toko-hakim.svg` (hijau `#17603F`/aksen `#F2A93B`) | `frontend/public`, `mobile/android/app/src/main/res`, komponen brand | Dikerjakan |
| #09 | Redesign semua halaman dalam; hapus teks bantuan berlebih, rapatkan qty & hapus, jangan terlalu dekat | semua `pages/*`, `components/*` | Dikerjakan |
| #10 | Proses: issue dulu, kerjakan bertahap, koordinasi agent, verifikasi APK + emulator | issue ini, build, uji emulator | Dikerjakan |

## Urutan

1. Fondasi: data/API lokal lengkap (#02), desain sistem & shell (#03, #05, #06, #07), native cetak/logo/keyboard (#01, #04, #08).
2. Halaman: Kasir; Produk/Stok; Transaksi; Laporan/Keuangan; Pengaturan/akun.
3. Integrasi, typecheck, build, uji emulator Android, build APK final.

## Batasan produk

- Tetap 100% offline; tidak ada request jaringan.
- Data lama tetap aman saat update APK.
- Peran dan menu mengikuti perilaku default laptop: Kasir hanya menu operasional, Superadmin melihat semua menu.
- Tidak memakai gaya template AI: tanpa gradien ungu, tanpa kartu serba bulat besar, tanpa teks dekoratif berlebihan.
