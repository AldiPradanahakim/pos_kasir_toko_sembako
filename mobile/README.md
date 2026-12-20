# Aplikasi Android (Capacitor)

Folder ini membungkus aplikasi web di `../frontend` menjadi aplikasi Android yang bisa dipasang
di HP/tablet tanpa browser. Seluruh logika kasir tetap kode yang sama — tidak ada fitur yang
ditulis ulang di sini.

**Kapan perlu ini, kapan cukup PWA?** PWA (lihat `../README.md`, bagian *Install PWA ke Desktop*)
sudah bisa dipasang di layar utama Android dan bekerja offline. APK dipakai bila:

- aplikasi harus muncul di Play Store / dibagikan sebagai berkas `.apk`, atau
- perangkat tidak bisa membuka alamat HTTPS (misalnya server toko hanya di IP LAN `http://192.168.1.10:3000`).

Keduanya memakai database lokal yang sama (IndexedDB/Dexie), jadi transaksi tetap tercatat saat
internet mati. Login, data kasir, dan laporan berjalan lokal; server hanya dipakai opsional untuk
**Scan Nota (AI)**.

## Prasyarat

| Kebutuhan | Versi | Catatan |
|---|---|---|
| JDK | 21 | Gradle 8.11 mewajibkan Java 17+; template Capacitor memakai Java 21 |
| Android SDK | platform 35, build-tools 35 | `local.properties` menunjuk `sdk.dir`; Capacitor 7 memakai `compileSdk 35` |
| Node | 20+ | sama dengan frontend/backend |

Variabel lingkungan tidak perlu diisi — `sdk.dir` dibaca dari `android/local.properties`.
Kalau SDK ada di tempat lain, ubah satu baris itu.

## Membangun APK

```bash
cd mobile
npm install          # sekali saja
npm run apk          # build web → salin ke www/ → cap sync → assembleDebug
```

Hasilnya:

```
mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

Pasang ke perangkat yang terhubung lewat USB:

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

### Alur uji coba (emulator vs HP)

Android Studio harus dibuka pada folder **`mobile/android`** (bukan `mobile/` atau akar repo).
Tombol **Run** membangun varian **debug**; ia tidak menjalankan build frontend. Jadi urutannya:

1. Ubah kode di `frontend/` bila perlu.
2. `cd mobile && npm run sync` — build frontend, salin ke `www/`, lalu `cap sync android`.
3. Tekan **Run** (`Shift+F10`) di Android Studio pada perangkat/emulator yang dipilih. APK debug
   langsung terpasang menimpa versi sebelumnya (data aplikasi tetap).

Karena `keystore.properties` ada, varian debug kini ditandatangani dengan kunci yang sama dengan
release. Debug dan release bisa saling menimpa di perangkat yang sama tanpa uninstall. Untuk HP
nyata tetap pakai APK release (`npm run apk:release` lalu `adb install -r` atas berkas
`app-release.apk`) agar tidak ada build `DEBUGGABLE` yang tertinggal di HP kasir. Setiap rilis ke
HP: naikkan `versionCode` di `android/app/build.gradle`.

Perintah lain:

| Perintah | Isi |
|---|---|
| `npm run www` | hanya menyalin `../frontend/dist` ke `www/` (tanpa build ulang frontend) |
| `npm run sync` | build frontend + salin + `cap sync android` |
| `npm run apk:release` | `assembleRelease` — ditandatangani bila `android/keystore.properties` ada, lihat bagian Rilis di bawah |
| `npm run buka` | buka proyek di Android Studio |

`www/` dan `android/app/src/main/assets/public/` adalah hasil salinan; jangan diedit tangan.

## Scan Nota (AI) dan alamat server

Login dan seluruh data kasir tetap lokal. Fitur **Scan Nota (AI)** mengirim foto nota ke backend
Express (`POST /api/scan-nota`, PostgreSQL + `GEMINI_API_KEY`), jadi HP harus bisa menjangkau server
dan server harus bisa mengakses internet.

- **Mengatur alamat**: saat pertama membuka tab **Scan Nota (AI)**, isi kolom **Server Scan Nota (AI)**
  (misalnya `http://192.168.1.10:3000` atau `https://pos.tokohakim.id`), lalu **Simpan Alamat**.
  Alamat tersimpan di `localStorage` (`th_server`) perangkat dan bisa diubah di **Pengaturan → Server
  Scan Nota (AI)**.
- **Bawaan build**: isi variabel Vite `VITE_API_BASE` (atau `VITE_API_BASE_URL`) saat build frontend
  bila ingin alamat sudah terisi otomatis (hindari IP yang berubah-ubah).
- Alamat harus diawali `http://` atau `https://`.
- **Nota tulisan tangan** gunakan tab **Scan Nota (AI)**. Tab **Offline (OCR)** memakai Tesseract dan
  lebih cocok untuk nota cetak/struk; hasil OCR tulisan tangan sering salah.

**CORS.** Karena permintaan lintas origin, backend mengizinkan tepat tiga origin WebView
(`https://localhost`, `capacitor://localhost`, `ionic://localhost`) — lihat `backend/src/app.js`
(`ASAL_NATIVE`, `corsNative`). Origin lain tetap tidak mendapat header CORS.

**HTTP tanpa TLS.** `android:usesCleartextTraffic="true"` di
`android/app/src/main/AndroidManifest.xml` membuat `http://192.168.x.x` bisa dipakai. Ini pilihan
praktis untuk server di dalam toko; untuk akses lewat internet tetap pakai HTTPS.

## Login dan sesi

Perilaku sama dengan web: login dan sesi sepenuhnya lokal di perangkat ini; tidak ada token server.
Gunakan **Keluar** untuk menghapus sesi di perangkat.

## Yang berbeda dari versi web

- **Service worker dibuang.** `scripts/siapkan-www.mjs` menghapus `sw.js`, `registerSW.js`, dan
  `workbox-*` dari `www/`, juga tag pendaftarnya di `index.html`. Di WebView semua aset sudah
  lokal; cache service worker justru membuat APK versi lama tetap tampil setelah APK baru dipasang.
- **Manifest PWA dibuang** dari `www/index.html` karena tidak ada "install" di dalam WebView.
- **Scan Nota (OCR)** tetap bekerja offline: worker Tesseract dan data bahasa ikut di `www/ocr/`
  (~9 MB), tidak diunduh saat pertama dipakai seperti di web. **Scan Nota (AI)** memakai backend
  opsional di atas.

## Ikon dan splash

`scripts/gen-android-icons.mjs` membuat ikon launcher, adaptive icon, dan splash dari desain yang
sama dengan ikon PWA dari logo resmi `frontend/public/logo-toko-hakim.svg` (hijau `#17603F`). Jalankan ulang setelah desain berubah:

```bash
node scripts/gen-android-icons.mjs
```

`sharp` dipinjam dari `../frontend/node_modules`, jadi tidak dipasang dua kali.

## Rilis

`npm run apk:release` menandatangani APK bila `android/keystore.properties` ada. Berkas itu sudah
dibuat di mesin ini bersama `android/toko-hakim.jks`; keduanya **tidak ikut repo** (`.gitignore`).
Varian debug memakai kunci yang sama sehingga hasil Run dari Android Studio bisa memperbarui
instalasi release di perangkat yang sama (dan sebaliknya).
Hasilnya:

```
mobile/android/app/build/outputs/apk/release/app-release.apk
```

Tanpa `keystore.properties` perintah yang sama tetap jalan, tetapi menghasilkan
`app-release-unsigned.apk` yang tidak bisa dipasang — berguna hanya untuk memeriksa build.

**Cadangkan `android/toko-hakim.jks` + `android/keystore.properties` sekarang.** Kalau keduanya
hilang, aplikasi yang sudah terpasang tidak bisa diperbarui lewat jalur yang sama; pengguna harus
mencopot pemasangan dulu. Simpan di dua tempat, jangan di repo, jangan di folder yang ikut sinkron
publik.

Setiap rilis baru: naikkan `versionCode` (bilangan bulat, wajib naik) dan `versionName` di
`android/app/build.gradle` → `defaultConfig`.

Periksa tanda tangan sebelum dibagikan:

```bash
"$ANDROID_SDK/build-tools/35.0.1/apksigner.bat" verify --print-certs \
  android/app/build/outputs/apk/release/app-release.apk
```

Sertifikat yang dipakai sekarang: `CN=Toko Hakim, O=Toko Hakim, C=ID`, SHA-256
`ca25daed29952ed51cf501dfe64eea99a829ade79c39914185cd0e1d23dc8353`.

## iOS

Belum disiapkan. Proyek iOS hanya bisa dibuat di macOS: `npm install @capacitor/ios`, lalu
`npx cap add ios`. Kode frontend sudah siap (alamat server dan CORS tidak bergantung platform).
