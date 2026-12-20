# MULAI DI SINI

Panduan terpendek untuk memakai POS Toko Hakim. **Aplikasi 100% offline — tidak perlu PostgreSQL, pgAdmin, backend, Docker, atau Vercel.** Semua data tersimpan di perangkat (IndexedDB/Dexie).

## 1. Jalankan aplikasi

**Pilihan A — pasang APK (produksi):**

```powershell
cd mobile
npm install
npm run apk
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

APK debug ada di `mobile/android/app/build/outputs/apk/debug/app-debug.apk`. Build rilis: `npm run apk:release` (lihat `README.md` dan `docs/OFFLINE.md`).

**Pilihan B — coba di browser (pengembangan):**

```powershell
cd frontend
npm install
npm run dev
```

Buka `http://localhost:5173`. Tidak perlu menjalankan backend.

## 2. Buat akun Superadmin

Saat pertama dibuka di perangkat ini, layar menampilkan **Buat akun Superadmin**. Isi:

- **Nama admin**
- **Username** — 3–32 karakter, huruf kecil/angka/titik/garis bawah/strip
- **Password** — minimal 10 karakter, mengandung huruf dan angka
- **Ulangi password**

Tidak ada password bawaan. Setelah tombol **Buat Akun Superadmin & Masuk** diklik, akun dan seluruh data tersimpan lokal di perangkat ini.

## 3. Mulai jualan

- **Kasir** siap dipakai: master produk/kategori/satuan sudah tersedia; stok awal 0, jadi isi stok lewat **Stok** atau **Pembelian** terlebih dahulu.
- Menu **Retur**, **Hutang & Piutang**, **Stok Scan**, **Riwayat**, dan **Pembelian** tersedia untuk kasir.
- Menu **Dashboard**, **Arus Keuangan**, **Laporan**, **Kas/Riwayat Kas**, **Pelanggan**, **Produk**, **Kategori**, **Satuan**, **Stok Opname**, **Pengaturan**, **Pengguna**, dan **Jejak Audit** khusus Superadmin.
- Aplikasi tidak membutuhkan internet setelah terpasang.

## 4. Cadangkan data

Buka **Pengaturan → Backup Data Lokal**. Buat password backup, lalu simpan berkas `.posbak` dan password-nya di tempat aman. Backup terenkripsi AES-256-GCM. Untuk memulihkan, gunakan **Pengaturan → Pulihkan Backup**; seluruh data lokal akan diganti dan sesi dikeluarkan.

> Menghapus data aplikasi atau uninstall APK menghapus seluruh data lokal. Selalu simpan backup terbaru.

## Keamanan singkat

- Password di-hash PBKDF2-SHA256; tidak disimpan sebagai teks biasa.
- **5 percobaan login gagal** → login terkunci **5 menit** di perangkat itu.
- Sesi berakhir saat aplikasi ditutup; terkunci otomatis setelah **10 menit** idle (kecuali kasir dengan kas masih terbuka).
- Lupa password: tidak ada reset server. Pulihkan backup yang memuat akun tersebut, atau hapus data aplikasi dan buat akun baru (data hilang).

## Android: cetak & build

- Cetak struk/laporan memakai **dialog cetak sistem Android**: pilih printer atau **Save as PDF** (printer tidak wajib).
- Prasyarat build APK: Node 20+, JDK 21, Android SDK platform 35 + build-tools 35, dan `sdk.dir` di `mobile/android/local.properties`.
- Perintah: `cd mobile && npm run sync` lalu `npm run apk` (debug) atau `npm run apk:release` (rilis). Cache/build bisa dibersihkan dengan `cd mobile/android && gradlew.bat clean`.
- Emulator: jalankan emulator dari Android Studio Device Manager atau `emulator -avd <nama>`, lalu `adb install -r ...`.

Panduan lengkap: [`README.md`](README.md) dan [`docs/OFFLINE.md`](docs/OFFLINE.md).
