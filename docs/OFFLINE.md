# Panduan Offline, Backup, dan Android

Dokumen ini merangkum cara kerja **POS Toko Hakim** yang berjalan offline penuh di perangkat.
Tidak ada server aplikasi, Vercel, PostgreSQL, atau Docker yang dibutuhkan untuk fitur kasir. Satu-satunya
fitur opsional yang memerlukan backend + internet adalah **Scan Nota (AI)** (Express + PostgreSQL + Google Gemini).

## 1. Arsitektur offline

- **Database:** Dexie di atas IndexedDB perangkat (`frontend/src/db.ts`).
- **Akses data:** `frontend/src/api.ts` meneruskan operasi ke implementasi lokal (`frontend/src/lib/*Lokal.ts`); data kasir tidak memakai request jaringan. Hanya `frontend/src/lib/scanNotaAi.ts` yang memanggil `POST /api/scan-nota` bila Scan Nota (AI) dipakai.
- **Bootstrap:** `frontend/src/bootstrap.ts` mengimpor master awal dari `frontend/src/data/seed.json` (kategori, satuan, produk) beserta stok awal dari `Stok_Barang_Toko.xlsx`, tanpa transaksi. Update versi seed berikutnya memperbarui master + stok tanpa menghapus akun atau transaksi.
- **Android:** `mobile/` membungkus `frontend/dist` sebagai aset lokal dalam WebView Capacitor. Service worker dibuang saat penyalinan ke `mobile/www/`.
- **OCR:** aset Tesseract ada di `frontend/public/ocr/` dan ikut dibundel ke APK. Di web, aset ini di-cache setelah pemakaian pertama.

Semua fitur berikut tersedia offline: Kasir, Riwayat, Kas/Riwayat Kas, Retur, Hutang & Piutang, Pelanggan, Produk,
Kategori, Satuan, Stok, Stok Scan, Stok Opname, Pembelian, Dashboard, Arus Keuangan, Laporan, Pengaturan,
Pengguna/Superadmin, dan Jejak Audit. Scan Nota (AI) membutuhkan alamat backend + `GEMINI_API_KEY`; bila
server tidak tersedia, gunakan tab **Offline (OCR)** atau input manual.

Data terpisah per perangkat. Untuk memindahkan data ke perangkat lain, gunakan backup/restore.

## 2. Pertama kali & akun

Jika belum ada akun di IndexedDB, layar login menampilkan form **Buat akun Superadmin**:

- Nama admin wajib diisi.
- Username dinormalisasi ke huruf kecil; 3–32 karakter, hanya `a-z`, `0-9`, `.`, `_`, `-`.
- Password minimal 10 karakter, harus mengandung huruf dan angka, dan diketik dua kali.

Setelah dibuat, pengguna langsung masuk sebagai Superadmin. Tidak ada akun atau password bawaan.
Akun kasir dibuat Superadmin lewat menu **Pengguna**.

## 3. Login, lockout, dan sesi

- Password disimpan sebagai hash **PBKDF2-SHA256** (210.000 iterasi) dengan salt acak 16 byte.
- **5 percobaan gagal** mengunci login selama **5 menit** di perangkat tersebut; hitungan disimpan di `localStorage`.
- Tidak ada token permanen. Sesi disimpan di `sessionStorage`, sehingga berakhir saat aplikasi ditutup.
- Layar terkunci otomatis setelah **10 menit** tanpa aktivitas. Pengecualian: kasir yang kasnya masih terbuka tidak dikeluarkan paksa.
- Peran `kasir` dan `superadmin` dibatasi di logika lokal. Menu khusus Superadmin tidak dapat diakses kasir.
- Jika password lupa: tidak ada reset dari server. Pulihkan backup `.posbak` yang memuat akun tersebut, atau hapus data aplikasi dan buat akun baru (semua data lokal hilang).

## 4. Backup dan restore

Lokasi: **Pengaturan → Backup Data Lokal** (Superadmin).

- Backup mencakup semua tabel aplikasi (master, transaksi, stok, kas, pelanggan, pengguna, audit, dll.).
- Berkas berekstensi `.posbak` dienkripsi **AES-256-GCM** dengan kunci dari **PBKDF2-SHA256** password backup. Integritas diverifikasi saat dekripsi.
- Backup dapat diunduh sebagai berkas atau disalin sebagai teks.
- Restore bisa dari berkas `.posbak` atau teks yang ditempel, lalu masukkan password backup.
- Restore **mengganti seluruh data lokal** dengan isi backup, mengeluarkan sesi, dan memuat ulang aplikasi.
- Simpan berkas backup dan password di tempat aman. Tanpa password, backup tidak dapat dipulihkan. Backup memuat akun pengguna (berupa hash password).

## 5. Build web

```powershell
cd frontend
npm install
npm run dev        # http://localhost:5173
npm run typecheck
npm run build      # hasil di frontend/dist
```

Tidak ada backend yang perlu dijalankan untuk fitur kasir. `npm run build` sekaligus memeriksa TypeScript.
Untuk Scan Nota (AI) di browser, jalankan backend Express + PostgreSQL dengan `GEMINI_API_KEY` di `backend/.env`;
proxy Vite mengarahkan `/api` ke `http://127.0.0.1:3000`.

## 6. Build Android

### Prasyarat

| Kebutuhan | Versi |
| --- | --- |
| Node.js | 20+ |
| JDK | 21 |
| Android SDK | platform 35, build-tools 35 |
| Gradle | wrapper di `mobile/android/` |

Pastikan `sdk.dir` di `mobile/android/local.properties` menunjuk ke Android SDK. Tidak ada variabel lingkungan tambahan yang wajib diisi.

### Alamat server Scan Nota (AI) di APK

Login dan data kasir tetap 100% lokal. Untuk memakai Scan Nota (AI), backend Express harus berjalan dan dapat
dijangkau HP (satu Wi-Fi untuk IP LAN, atau domain HTTPS). Isi alamatnya di APK:

1. Buka tab **Scan Nota (AI)**; bila alamat belum diatur, isi kolom **Server Scan Nota (AI)** (contoh
   `http://192.168.1.10:3000`), lalu **Simpan Alamat**.
2. Alamat yang sama tersedia di **Pengaturan → Server Scan Nota (AI)**.
3. `AndroidManifest.xml` memakai `android:usesCleartextTraffic="true"` agar alamat HTTP LAN bisa dipakai;
   untuk akses internet tetap pakai HTTPS.

Alamat dapat juga dibakukan saat build dengan variabel Vite `VITE_API_BASE` (atau `VITE_API_BASE_URL`).
Backend wajib memiliki `GEMINI_API_KEY` dan produk aktif di tabel PostgreSQL.

### Perintah

```powershell
cd frontend
npm install                 # sekali saja

cd ..\mobile
npm install                 # sekali saja

npm run sync                # build frontend + salin ke www/ + cap sync android
npm run apk                 # sync + gradlew.bat assembleDebug
```

Path APK:

```text
mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

Perintah lain di `mobile/package.json`:

| Perintah | Kegunaan |
| --- | --- |
| `npm run www` | Salin `../frontend/dist` ke `www/` tanpa build ulang. |
| `npm run build:web` | Build frontend lalu salin ke `www/`. |
| `npm run sync` | `build:web` + `cap sync android`. |
| `npm run apk` | Build APK debug. |
| `npm run apk:release` | Build APK release. |
| `npm run buka` | Buka proyek di Android Studio. |

Langkah manual yang setara:

```powershell
cd frontend
npm run build

cd ..\mobile
npm run www
npx cap sync android

cd android
gradlew.bat assembleDebug
# atau: gradlew.bat assembleRelease
```

`mobile/www/` dan `mobile/android/app/src/main/assets/public/` adalah salinan hasil build; jangan diedit tangan.

### Rilis

- Dengan `mobile/android/keystore.properties` dan keystore yang dirujuknya, `npm run apk:release` menghasilkan `mobile/android/app/build/outputs/apk/release/app-release.apk` bertanda tangan.
- Tanpa keystore, hasilnya `app-release-unsigned.apk` dan tidak bisa dipasang.
- **Simpan keystore dan `keystore.properties` di luar repo; jangan di-commit.**
- Setiap rilis baru: naikkan `versionCode` (wajib bertambah) dan `versionName` di `mobile/android/app/build.gradle`.

Verifikasi tanda tangan (sesuaikan path `apksigner` dengan Android SDK):

```powershell
& "$env:ANDROID_SDK\build-tools\35.0.1\apksigner.bat" verify --print-certs `
  mobile\android\app\build\outputs\apk\release\app-release.apk
```

## 7. Emulator dan pemasangan

```powershell
adb devices
adb install -r mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

- Emulator dapat dijalankan dari **Android Studio → Device Manager**, atau lewat `emulator -avd <nama-avd>` bila `emulator` ada di `PATH`.
- Setelah terpasang, uji mode offline dengan mengaktifkan airplane mode — seluruh menu dan transaksi tetap berjalan.
- Update APK tanpa menghapus data: `adb install -r <apk>` (pastikan package sama dan kunci tanda tangan sama untuk rilis).
- Uninstall atau **Clear storage** menghapus IndexedDB. Backup terlebih dahulu.

## 8. Cetak (native print)

- Di APK, `frontend/src/lib/print.ts` memanggil `window.AndroidPrint.cetak()`. `MainActivity.java` memakai `PrintManager` Android untuk membuka **dialog cetak sistem**.
- Printer fisik tidak wajib; pilih **Save as PDF** untuk menyimpan hasil cetak.
- Ukuran cetak diatur CSS: struk `58mm auto` dan laporan `A4 portrait`.
- Di browser biasa, cetak memakai `window.print()`.

## 9. Keyboard Android

- `AndroidManifest.xml` memakai `android:windowSoftInputMode="adjustResize"`.
- `frontend/src/lib/keyboard.ts` memantau `visualViewport`, mengatur CSS variable `--vv-height` / `--vv-top`, menandai `html.keyboard-terbuka`, menggulir kolom fokus ke area terlihat, dan menyembunyikan bar aksi lengket agar tidak menutupi input.
- Input memakai ukuran font 16px untuk mencegah zoom otomatis.

## 10. Logo dan ikon

- Logo aplikasi: `frontend/public/logo-toko-hakim.svg` (dipakai di halaman login, header/sidebar, favicon, ikon PWA/Android) dan `logo-toko-hakim-hitam.svg` untuk struk thermal.
- Favicon/PWA: `frontend/public/favicon.*`, `apple-touch-icon.png`, `frontend/public/icons/icon-192.png`, `icon-512.png`.
- Regenerasi ikon PWA dari logo resmi: `cd frontend && npm run gen:icons`.
- Regenerasi ikon launcher, adaptive icon, dan splash Android: `cd mobile && node scripts/gen-android-icons.mjs` (memakai `sharp` dari `frontend/node_modules`).
- Setelah mengganti logo/ikon, build ulang frontend dan sinkronkan ulang APK (`npm run sync` lalu `npm run apk`).

## 11. Troubleshooting singkat

- **APK lama masih tampil setelah update:** pastikan build baru sudah disinkronkan (`npm run sync`) dan APK baru terpasang; service worker sengaja dibuang di APK.
- **Scan Nota (AI) gagal terhubung:** pastikan backend berjalan, HP dan komputer server satu jaringan, alamat server diisi benar, dan firewall mengizinkan port backend (default `3000`). Cek `http://IP-SERVER:3000/api/health` dari HP.
- **Scan Nota (AI) menjawab 503/502:** periksa `GEMINI_API_KEY`, model di `backend/.env`, dan kuota Gemini di server.
- **`frontend/dist belum ada` saat `npm run www`:** jalankan `npm run build` di `frontend` lebih dulu.
- **Build Android gagal karena SDK:** periksa `mobile/android/local.properties` dan pastikan platform 35 + build-tools 35 terpasang.
- **Login terkunci:** tunggu 5 menit; jangan menebak password berulang.
- **Data hilang setelah uninstall/clear data:** pulihkan dari backup `.posbak`; data tidak tersimpan di server.
- **Backup tidak bisa dipulihkan:** pastikan password backup benar dan berkas tidak terpotong/berubah.

## 12. Folder legacy

`backend/`, `deploy/`, `docker-compose.yaml`, dan sebagian skrip root adalah arsitektur server lama.
`backend/` tetap diperlukan bila ingin memakai **Scan Nota (AI)** (endpoint `POST /api/scan-nota` + katalog
PostgreSQL + `GEMINI_API_KEY`); fitur kasir lain tidak menghubunginya.
