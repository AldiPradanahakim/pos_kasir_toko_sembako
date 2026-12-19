# POS Kasir "Toko Hakim"

Aplikasi kasir (point of sale) untuk toko grosir sembako — **offline-first**. Berjalan penuh di perangkat
tanpa server, Vercel, PostgreSQL, Docker, atau koneksi internet. Seluruh data disimpan lokal di perangkat
memakai **Dexie / IndexedDB** (Browser/WebView); Android memakai APK Capacitor yang membungkus frontend yang sama.
Scan Nota (AI) adalah fitur opsional yang memerlukan backend Express + Gemini; fitur lain tetap jalan tanpa server.

> Baru pertama kali? Buka [`MULAI-DISINI.md`](MULAI-DISINI.md).
> Detail teknis offline, backup, dan Android ada di [`docs/OFFLINE.md`](docs/OFFLINE.md).

## Fitur

Semua fitur berikut tersedia **offline penuh** (kecuali Scan Nota AI yang butuh server opsional):

- **Penjualan:** Kasir, Scan Nota (AI untuk nota tulisan tangan + OCR offline untuk nota cetak), keranjang, ubah harga dengan alasan, pembayaran tunai, cetak/lihat Struk, Riwayat transaksi.
- **Kas:** buka/tutup kas dengan modal awal dan uang fisik, Kas Keluar, rekonsiliasi, Riwayat Kas.
- **Transaksi lain:** Retur, Hutang & Piutang (termasuk bon/pelunasan), Pelanggan, Pembelian.
- **Stok:** Stok, Stok Scan (OCR nota supplier), Stok Opname, izin jual stok minus per produk.
- **Master data:** Produk, Kategori, Satuan (termasuk inisial satuan), Pengguna/Superadmin.
- **Laporan & pemilik:** Dashboard, Arus Keuangan, Laporan (penjualan, laba, stok, kas, dll.), Jejak Audit.
- **Sistem:** Pengaturan identitas toko, ganti password, backup/restore `.posbak`.

Ada dua peran:

- **Kasir** — melayani penjualan dan kas, Riwayat, Retur, Hutang & Piutang, Stok, Stok Scan, dan Pembelian.
- **Superadmin** — semua akses kasir ditambah master data, koreksi, Stok Opname, Riwayat Kas, Pelanggan, Dashboard, Arus Keuangan, Laporan, Pengaturan, Pengguna, dan Jejak Audit. Pembatasan peran diterapkan di logika lokal aplikasi.

## Data & Penyimpanan

- Database utama adalah **IndexedDB** melalui Dexie; data kasir tidak memakai `/api` atau server luar. `frontend/src/api.ts` berfungsi sebagai router lokal. Satu-satunya panggilan jaringan opsional adalah `POST /api/scan-nota` (foto nota ke backend Gemini) bila fitur Scan Nota (AI) dipakai.
- Saat pertama dibuka, aplikasi mengimpor master awal (kategori, satuan, produk) dari `frontend/src/data/seed.json`. Stok awal 0 dan belum ada transaksi.
- Data **per perangkat** — tidak tersinkron otomatis antar HP/komputer. Pindah perangkat atau memulihkan data dilakukan lewat backup.
- Menghapus data aplikasi, uninstall APK, atau membersihkan data browser akan menghapus database lokal. Cadangkan rutin.

## Backup & Restore (`.posbak`)

Superadmin membuka **Pengaturan → Backup Data Lokal**:

1. Isi password backup (minimal 10 karakter, huruf + angka), lalu buat backup. Aplikasi mengunduh berkas `pos-hakim-backup-YYYYMMDDHHMM.posbak`.
2. Simpan berkas `.posbak` dan password-nya di tempat aman (backup berisi seluruh tabel, termasuk akun pengguna).
3. Untuk memulihkan, pilih berkas `.posbak` atau tempel teks backup, masukkan password, lalu klik **Pulihkan Data**. Semua data lokal saat ini diganti, sesi dikeluarkan, dan aplikasi dimuat ulang.

Format backup dienkripsi **AES-256-GCM** dengan kunci turunan **PBKDF2-SHA256** (210.000 iterasi). Tanpa password backup, isi tidak bisa dipulihkan.

## Pertama Kali & Login

1. Buka aplikasi (APK atau mode pengembangan).
2. Jika belum ada akun, layar menampilkan **Buat akun Superadmin**. Isi nama admin, username, password, dan ulangi password.
   - Username: 3–32 karakter, huruf kecil/angka/titik/garis bawah/strip.
   - Password: minimal 10 karakter, mengandung huruf dan angka. **Tidak ada password bawaan.**
3. Setelah dibuat, aplikasi langsung masuk. Akun dan data tersimpan di perangkat ini.

Catatan keamanan:

- Password di-hash **PBKDF2-SHA256** (210.000 iterasi) dengan salt acak.
- **5 percobaan login gagal** mengunci login selama **5 menit** di perangkat tersebut.
- Sesi berakhir saat aplikasi ditutup dan terkunci otomatis setelah **10 menit** tanpa aktivitas (kecuali kasir yang kasnya masih terbuka).
- Lupa password tidak bisa direset dari server. Pulihkan backup yang memuat akun lama, atau hapus data aplikasi dan buat ulang (semua data lokal hilang).

## Menjalankan Mode Pengembangan (Tanpa Server)

Cukup frontend:

```powershell
cd frontend
npm install
npm run dev
```

Buka `http://localhost:5173`. Tidak perlu menjalankan backend atau PostgreSQL.

Untuk mencoba **Scan Nota (AI)** di mode pengembangan, jalankan juga backend Express + PostgreSQL
lalu isi `GEMINI_API_KEY` di `backend/.env`:

```powershell
npm --prefix backend install
npm --prefix backend run migrate
npm --prefix backend run seed
npm --prefix backend run dev
```

Vite dev mem-proxy `/api` ke `http://127.0.0.1:3000`, jadi tidak perlu mengatur alamat server di browser.
Tanpa backend, scan nota tetap bisa memakai tab **Offline (OCR)** atau input manual.

Pemeriksaan build:

```powershell
cd frontend
npm run typecheck
npm run build      # hasil di frontend/dist
```

Skrip di root (`package.json`) masih memanggil backend lama; untuk penggunaan offline cukup jalankan perintah di folder `frontend`.

## Menjalankan dengan Docker (Opsional, untuk Scan Nota AI)

Data kasir tetap lokal di browser/APK. Container ini berguna untuk menjalankan backend
`POST /api/scan-nota` (Express + PostgreSQL + Gemini) sekaligus menyajikan website di satu origin:
`http://localhost:8080`.

```powershell
# Teruskan GEMINI_API_KEY dari backend/.env (atau isi GEMINI_API_KEY di root .env)
docker compose --env-file backend/.env up -d --build
docker compose logs -f app
```

Untuk volume database baru, siapkan tabel dan katalog produk sekali:

```powershell
docker compose exec app node scripts/migrate.js
docker compose exec app node scripts/seed.js
docker compose exec app node scripts/seed-produk.js
```

Hentikan tanpa menghapus data: `docker compose down` (volume `pgdata` tetap ada).

## Build Android (APK)

Prasyarat: **Node 20+**, **JDK 21**, **Android SDK platform 35 + build-tools 35**, dan `sdk.dir` yang benar di `mobile/android/local.properties`.

```powershell
cd frontend
npm install                 # sekali saja

cd ..\mobile
npm install                 # sekali saja
npm run sync                # build frontend → salin ke www/ → cap sync android
npm run apk                 # assembleDebug
```

Hasil debug:

```text
mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

Pasang ke perangkat/emulator:

```powershell
adb install -r mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

APK rilis:

```powershell
cd mobile
npm run apk:release
```

- Dengan `mobile/android/keystore.properties`: `mobile/android/app/build/outputs/apk/release/app-release.apk`.
- Tanpa keystore: `app-release-unsigned.apk` (tidak bisa dipasang).
- **Cadangkan keystore dan `keystore.properties` di luar repo; jangan di-commit.**

Di APK, isi alamat backend untuk Scan Nota (AI) lewat **Pengaturan → Server Scan Nota (AI)** atau kolom
yang muncul di tab **Scan Nota (AI)** saat alamat belum diatur (misalnya `http://192.168.1.10:3000`).
Alamat ini hanya dipakai untuk scan AI; login dan data kasir tetap lokal.

Detail perintah, emulator, penandatanganan, dan troubleshooting ada di [`docs/OFFLINE.md`](docs/OFFLINE.md).

## Android: Cetak, Keyboard, dan Logo

- **Cetak:** di APK, tombol cetak memakai **dialog cetak sistem Android** (`PrintManager`) melalui jembatan `AndroidPrint`. Printer fisik opsional — pengguna bisa memilih **Save as PDF**. Ukuran struk (58mm) dan laporan (A4) diatur di CSS cetak.
- **Keyboard:** WebView memakai `adjustResize`; `frontend/src/lib/keyboard.ts` menyesuaikan tinggi visual (`--vv-height`), menggulir kolom yang difokuskan agar tidak tertutup keyboard, dan menyembunyikan bar aksi lengket saat keyboard terbuka.
- **Logo & ikon:** logo resmi `frontend/public/logo-toko-hakim.svg` (dan versi hitam struk `logo-toko-hakim-hitam.svg`), favicon, `icons/icon-192.png`, `icons/icon-512.png`. Regenerasi ikon PWA: `cd frontend && npm run gen:icons`. Ikon launcher/adaptive/splash Android: `cd mobile && node scripts/gen-android-icons.mjs` (melewati `sharp` milik frontend).

## Struktur Repo

| Path | Isi |
| --- | --- |
| `frontend/` | Aplikasi React + Vite + TypeScript + Dexie. Inti produksi offline. |
| `mobile/` | Pembungkus Capacitor untuk Android (`www/`, `android/`). |
| `docs/OFFLINE.md` | Panduan lengkap offline, backup, Android, emulator, cetak, keyboard, dan logo. |
| `backend/` | **Opsional:** diperlukan hanya untuk Scan Nota (AI) — endpoint `POST /api/scan-nota` (Express + PostgreSQL + Gemini). Data kasir tetap lokal. |
| `deploy/`, `docker-compose.yaml` | **Legacy/opsional** untuk menyiapkan backend Scan Nota (AI) atau arsitektur server lama. |
| `ISSUES.md` | Catatan masalah/pekerjaan (bukan dokumentasi penggunaan). |

## Verifikasi Cepat

```powershell
cd frontend
npm run typecheck
npm run build
```
