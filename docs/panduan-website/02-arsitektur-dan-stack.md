# 02 — Arsitektur dan Stack

## 2.1 Teknologi yang dipakai

| Lapisan | Teknologi | Keterangan |
|---|---|---|
| Frontend | React 18, TypeScript 5, Vite 5 | SPA, build statis ke `frontend/dist` |
| Routing | react-router-dom 6 | Rute per halaman, penjaga peran di `App.tsx` |
| State | Zustand 4 | Sesi login, status sync, status UI |
| Tampilan | Tailwind CSS 3 | Target sentuh ≥44 px, teks dasar 16–17 px |
| Penyimpanan lokal | Dexie 4 (IndexedDB) | Master data, stok cache, antrean transaksi, struk |
| OCR | Tesseract.js 5 | Bahasa Indonesia, berjalan di perangkat |
| PWA | vite-plugin-pwa 0.20 (Workbox) | Bisa dipasang ke desktop, cache aset |
| Backend | Node.js ≥20, Express 5 | REST API `/api`, tanpa ORM |
| Database | PostgreSQL 14/18 | SQL mentah lewat driver `pg` 8 |
| Password | bcryptjs (cost 10) | Salt per akun |
| Cetak | `window.print()` + CSS `@page` | Struk 58 mm, laporan A4 |
| Kontainer | Docker multi-stage + compose | Node 22 Alpine, PostgreSQL 18 |

Tidak ada Laravel/PHP, tidak ada Prisma/Sequelize, tidak ada library printer ESC/POS.
Backend dan frontend sama-sama JavaScript/TypeScript dengan satu runtime Node.

## 2.2 Struktur folder

```
POS Toko Hakim/
├─ backend/
│  ├─ migrations/            001…010 skema SQL berurutan
│  ├─ scripts/               migrate, seed, reset, smoke, seed-produk, backfill-kas
│  ├─ src/
│  │  ├─ app.js              susun Express, header keamanan, router, SPA fallback
│  │  ├─ server.js           listen + tangkap SIGINT/SIGTERM
│  │  ├─ db.js               pool pg, helper q() dan tx()
│  │  ├─ auth.js             token bearer, requireSuperadmin, gate ganti password
│  │  ├─ password.js         kebijakan password
│  │  ├─ rateLimit.js        pembatas login per IP + username
│  │  ├─ audit.js            tulis audit_logs (tidak pernah menggagalkan request)
│  │  ├─ lib.js              util bersama: stok, satuan, CSV, error, tanggal
│  │  └─ routes/             auth, master, stock, sales, purchases, returns,
│  │                         debts, cashflows, shifts, sync, reports, dashboard,
│  │                         settings, audit
│  └─ tests/                 uji backend (node --test) memakai pos_hakim_test
├─ frontend/
│  ├─ public/ocr/            worker + core wasm + data bahasa (self-hosted)
│  ├─ src/
│  │  ├─ App.tsx             rute + penjaga peran
│  │  ├─ api.ts              fetch wrapper, token, timeout, unduh CSV
│  │  ├─ store.ts            Zustand: auth, UI, sync
│  │  ├─ db.ts               skema Dexie (IndexedDB)
│  │  ├─ sync.ts             pull, drain antrean, stok pending, loop 30 detik
│  │  ├─ types.ts            tipe data bersama
│  │  ├─ components/         Layout, ui, CariSelect, Kalkulator, ScanNotaKasir, …
│  │  ├─ lib/                format, shift, ocr, ocrParse, notaKasir, useOnline, useOmzet
│  │  └─ pages/              Kasir, Riwayat, Struk, Stok, StokScan, Pembelian, Retur,
│  │                         HutangPiutang, Pelanggan, Keuangan, Kas, Dashboard,
│  │                         Laporan, Produk, Kategori, Satuan, Users, Pengaturan, Audit
│  └─ vite.config.ts         proxy dev + konfigurasi PWA
├─ deploy/                   panduan produksi (systemd, Caddy, backup)
├─ docker-compose.yaml       db + app
└─ Dockerfile                build frontend → runtime backend satu origin
```

## 2.3 Alur request

```
Browser (React SPA)
   │  fetch('/api/...', Authorization: Bearer <token>)
   ▼
Express app.js
   ├─ securityHeaders   CSP, nosniff, X-Frame-Options, Referrer-Policy, Cache-Control
   ├─ express.json       batas 2 MB
   ├─ /api/health        publik, tanpa database
   ├─ authRouter         /login (rate limited), /logout, /me
   ├─ authenticate       cek token hash + masa berlaku + akun aktif
   ├─ hanyaBolehGantiPassword
   ├─ router fitur       master, stock, sales, purchases, returns, debts,
   │                     cashflows, shifts, sync, reports, dashboard, settings, audit
   ├─ 404 JSON untuk /api yang tidak dikenal
   ├─ static frontend/dist + fallback index.html (produksi)
   └─ error handler      JSON rusak 400, payload besar 413, error pg → pesan 422
   ▼
PostgreSQL (pool maksimum 10 koneksi, transaksi lewat tx())
```

Aturan yang selalu dipegang:

- Semua nilai SQL lewat parameter `$1..$n`; nama tabel/kolom hanya dari konstanta kode.
- Setiap operasi yang menyentuh stok + kas + transaksi dibungkus **satu transaksi**
  (`tx()`): commit semua atau batal semua.
- Error PostgreSQL diterjemahkan di `pgError()` menjadi pesan Indonesia (duplikat,
  relasi tidak ditemukan, constraint, kolom wajib).

## 2.4 Mode pengembangan vs produksi

| Aspek | Development | Produksi |
|---|---|---|
| Frontend | Vite `http://localhost:5173` | `frontend/dist` disajikan Express |
| API | Proxy Vite `/api` → `http://127.0.0.1:3000` | Path relatif `/api` di origin yang sama |
| Perintah | `npm run dev` (root, concurrently) | `npm run build` lalu `npm start` |
| PWA | Tidak aktif (service worker hanya saat build) | Aktif setelah build |
| Port | 5173 + 3000 | 3000 (atau 8080 di compose) |

`frontend/vite.config.ts` memakai `strictPort: true`: kalau 5173 dipakai proses lain,
Vite gagal terang-terangan daripada diam-diam pindah port dan menampilkan aplikasi lain.

## 2.5 Build dan penyajian satu origin

1. `cd frontend && npm run build` menjalankan `tsc --noEmit` (cek tipe) lalu `vite build`.
2. Hasil ada di `frontend/dist`.
3. `backend/src/app.js` mendeteksi folder itu dan:
   - menyajikan aset statis (`index: false`);
   - mengembalikan `index.html` untuk semua GET/HEAD yang bukan `/api`, sehingga rute
     SPA seperti `/kasir/struk/:uuid` tetap bekerja saat halaman dimuat ulang.
4. Tidak ada CORS: browser memanggil origin yang sama.

## 2.6 PWA dan service worker

Konfigurasi di `vite.config.ts`:

- `registerType: 'autoUpdate'`, manifest `Toko Hakim POS`, tampilan `standalone`,
  ikon 192/512, warna tema hijau primary `#17603F`.
- Precache: `js, css, html, svg, png, ico, woff, woff2`.
- **Aset OCR tidak di-precache** (`globIgnores: ['ocr/**']`): worker + dua varian wasm +
  data bahasa ±9 MB, diunduh hanya saat Scan Nota pertama dipakai.
- `runtimeCaching`:
  - `GET /api/sync/pull` → **NetworkFirst**, timeout 5 detik, simpan 30 hari.
  - `GET /ocr/*` → **CacheFirst**, simpan 1 tahun.
- `navigateFallback: /index.html`, kecuali `/api/*`.

## 2.7 Deployment

- **Docker:** `Dockerfile` dua tahap. Tahap build memakai Node 22 Alpine untuk
  `npm ci` + `npm run build`; tahap runtime hanya membawa `backend/src`, `scripts`,
  `migrations`, dan `frontend/dist`, berjalan sebagai user `node`, healthcheck
  `GET /api/health`.
- **Compose:** service `db` (PostgreSQL 18 Alpine, volume `pgdata`, tanpa port host) dan
  `app` (port host `8080` → container `3000`, menunggu db sehat).
- **VPS tanpa Docker:** `deploy/PRODUKSI.md` memuat unit systemd, Caddy HTTPS, backup
  harian, dan prosedur update.
- **Zona waktu:** container dan aplikasi memakai `TZ=Asia/Jakarta`; laporan tetap
  menghitung tanggal dengan `AT TIME ZONE 'Asia/Jakarta'`, jadi tidak bergantung pada
  zona waktu proses.

## 2.8 Migrasi database

`backend/scripts/migrate.js`:

1. Membuat tabel `_migrations` bila belum ada.
2. Membaca `migrations/*.sql` urut nama.
3. Melewati berkas yang sudah tercatat.
4. Menjalankan tiap berkas dalam `BEGIN … COMMIT`; gagal → `ROLLBACK` dan berhenti.
5. Opsi `--fresh` membuang skema `public` lebih dulu (dipakai `npm test`).

Sifatnya **idempotent**: `npm run migrate` boleh diulang tanpa merusak data. `npm run seed`
juga idempotent (hanya mengisi yang belum ada).

## 2.9 Pembagian tanggung jawab frontend/backend

| Hal | Frontend | Backend |
|---|---|---|
| Cari produk | Filter di memori dari Dexie | `ILIKE` untuk master/laporan |
| Hitung total keranjang | Ya, untuk tampilan | Dihitung ulang dari `product_units` |
| Cek stok | Peringatan dini | Penjaga final dalam transaksi + `FOR UPDATE` |
| Harga | Tampil dari master | Snapshot dihitung server |
| Nomor struk | Sementara `OFF-…` saat offline | Final `INV-…` saat tersinkron |
| Peran | Menyembunyikan menu | Menolak endpoint dengan 403 |
| Harga modal | Tidak dikirim ke kasir | Disaring di `/products` dan `/sync/pull` |
