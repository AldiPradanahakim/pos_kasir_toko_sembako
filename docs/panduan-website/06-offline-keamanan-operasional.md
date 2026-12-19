# 06 — Offline, Keamanan, dan Operasional

## 6.1 Mode offline

### 6.1.1 Prinsip

Aplikasi **offline-first untuk penjualan**: transaksi disimpan di perangkat lebih dulu,
baru dikirim ke server. Tujuannya toko tetap bisa berjualan saat internet mati atau
komputer server sedang tidak terjangkau.

Yang tetap bisa dilakukan offline:

- membuka aplikasi (bila perangkat pernah login);
- mencari produk dari salinan IndexedDB;
- menambah ke keranjang, menghitung total/kembalian;
- menyimpan transaksi dan mencetak struk sementara (`OFF-…`);
- membuka kas dengan modal awal (shift lokal);
- melihat stok salinan lokal (sudah dikurangi transaksi pending).

Yang membutuhkan server:

- tutup kas (rekap "seharusnya di laci" dihitung server);
- kas keluar, retur, pembelian, pelunasan bon;
- laporan, dashboard, master data, dan pengaturan;
- sinkronisasi nomor struk final.

### 6.1.2 Status transaksi lokal

```
        simpan
          │
          ▼
     ┌─────────┐   POST sukses    ┌──────────────┐
     │ pending │ ───────────────► │ dihapus dari │
     └─────────┘                  │  antrean     │
          │                       └──────────────┘
          │ 400/422
          ▼
     ┌─────────┐   Kirim Ulang
     │  gagal  │ ───────────────► pending
     └─────────┘
```

- `pending`: menunggu dikirim; stok lokal sudah dikurangi.
- `gagal`: server menolak (stok tidak cukup, satuan dihapus, dan sebagainya). Alasan
  ditampilkan di `/riwayat`; transaksi tidak hilang.
- Gangguan jaringan **bukan** kegagalan transaksi: antrean berhenti dan dicoba lagi nanti,
  urutan tetap.

### 6.1.3 Anti-ganda

Tiga lapis:

1. UUID dibuat perangkat sebelum simpan.
2. Server memeriksa UUID sebelum dan di dalam transaksi.
3. Constraint `UNIQUE` pada `sales.uuid` menahan balapan terakhir.

Mengirim ulang transaksi yang sama selalu menghasilkan transaksi yang sama, bukan dua.

### 6.1.4 Sinkronisasi master dan stok

- `GET /api/sync/pull` mengirim kategori, satuan, produk, pengaturan, dan stok.
- Frontend menimpa salinan lama dalam satu transaksi Dexie.
- Transaksi `pending` diterapkan ulang ke stok lokal supaya angka tidak melompat balik.
- Siklus: saat buka, saat online, lalu tiap 30 detik.
- Bila pull gagal, salinan lama tetap dipakai; aplikasi tidak kosong.

### 6.1.5 Shift offline

Shift dibuka saat offline disimpan di `localStorage` dengan `id: null`. Sebelum antrean
dikirim, shift didaftarkan ke server. Penjualan kemudian menempel ke shift itu, sehingga
tutup kas tidak menghasilkan selisih palsu.

### 6.1.6 Sesi saat offline

- Perangkat yang **belum pernah** login tidak bisa masuk offline.
- Perangkat yang pernah login dapat membuka aplikasi saat server tidak menjawab;
  pemeriksaan `/me` dibatasi 5 detik.
- Token yang **ditolak** server (401) selalu menghapus sesi dan kembali ke login.
- Menutup browser/PWA lalu membukanya lagi meminta kredensial lagi, kecuali pengguna
  mencentang "Ingat saya".

---

## 6.2 Keamanan berlapis

| Lapisan | Isi | Berkas |
|---|---|---|
| Password | bcrypt cost 10, salt per akun, kebijakan panjang/isi/daftar umum | `password.js` |
| Token | 32 byte acak, hanya SHA-256 disimpan, 30 hari, dicabut saat logout/ganti password | `auth.js` |
| Login | 10 gagal / 15 menit per IP **dan** username; `Retry-After` | `rateLimit.js` |
| Anti-enumerasi | bcrypt umpan untuk username tidak ada (waktu balasan seragam) | `routes/auth.js` |
| Peran | `authenticate` + `requireSuperadmin` per rute; kasir tidak bisa menembak endpoint superadmin | `auth.js`, `routes/*` |
| Ganti password wajib | Akun hasil reset hanya boleh `/me`, `/logout`, ganti password | `auth.js` |
| Harga modal | Disaring dari `/products` dan `/sync/pull` untuk kasir | `lib.js` |
| Header | CSP `default-src 'self'`, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, HSTS saat HTTPS | `app.js` |
| Cache API | `Cache-Control: no-store` untuk `/api` | `app.js` |
| SQL | Semua nilai parameter `$1..$n`; tabel/kolom konstanta | seluruh route |
| CSV | Sel berbahaya (`= + - @`) dinetralkan; BOM UTF-8 | `lib.js` |
| OCR | Worker/wasm/data bahasa dari origin sendiri, bukan CDN | `lib/ocr.ts`, `vite.config.ts` |
| Audit | Perubahan harga/produk/pengguna, hapus transaksi, koreksi kas, tutup kas | `audit.js` |
| Database | Constraint unik/check; satu shift terbuka per kasir | migrasi |
| Transport | HTTPS di produksi (Caddy), HSTS hanya saat `req.secure` | `app.js`, `deploy/` |

Catatan yang perlu diketahui:

- Token disimpan di `localStorage` karena aplikasi harus bisa dipakai offline; cookie
  `httpOnly` tidak mungkin untuk kebutuhan ini. Karena itu CSP menjadi lapisan utama
  menahan XSS.
- Belum ada 2FA.
- Kasir dapat mencatat retur dan kas keluar tanpa persetujuan; semuanya terlihat di
  laporan, tutup kas, dan audit.

---

## 6.3 Variabel lingkungan

Berkas `backend/.env` (contoh di `.env.example`):

| Variabel | Default | Fungsi |
|---|---|---|
| `DATABASE_URL` | wajib | Koneksi PostgreSQL utama |
| `TEST_DATABASE_URL` | wajib untuk tes | Database uji (`pos_hakim_test`) |
| `PORT` | `3000` | Port API |
| `HOST` | `0.0.0.0` | Alamat listen |
| `TZ` | sistem | Sebaiknya `Asia/Jakarta` |
| `TOKEN_TTL_HOURS` | `720` | Umur token (30 hari) |
| `LOGIN_MAKS_GAGAL` | `10` | Batas gagal login per jendela |
| `LOGIN_JENDELA_MENIT` | `15` | Panjang jendela pembatas login |

Compose memakai `DB_PASSWORD` (default khusus pengembangan `poshakim_dev`).

---

## 6.4 Perintah operasional

Dijalankan di folder `backend` kecuali ditandai.

| Perintah | Fungsi |
|---|---|
| `npm start` | Jalankan API + sajikan `frontend/dist` |
| `npm run dev` | API dengan auto-restart |
| `npm run migrate` | Terapkan migrasi (idempotent) |
| `npm run seed` | Akun superadmin + satuan + nama toko (idempotent) |
| `npm run seed:produk` | Isi contoh produk |
| `npm run smoke` | Uji alur HTTP lengkap di database uji |
| `npm test` | Uji backend dengan `node --test` |
| `npm run reset:password -- <username>` | Password acak baru + wajib ganti saat masuk |
| `npm run reset:data` | Kosongkan data (menolak DB non-`_test` tanpa `--force`) |
| `npm run backfill:kas` | Isi ulang baris kas untuk data lama |

Frontend (`cd frontend`):

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Vite di 5173, proxy `/api` ke 3000 |
| `npm run build` | Cek tipe + build produksi ke `dist` |
| `npm run preview` | Lihat hasil build |
| `npm run typecheck` | Cek TypeScript saja |

Root:

| Perintah | Fungsi |
|---|---|
| `npm run setup` | Install backend + frontend, migrate, seed |
| `npm run dev` | Backend + frontend bersamaan |
| `npm run build` | Build frontend |
| `npm start` | Build frontend lalu jalankan backend |
| `npm test` | Tes backend |

Docker:

```
# Scan Nota (AI): teruskan GEMINI_API_KEY dari backend/.env
docker compose --env-file backend/.env up -d --build
# atau: isi GEMINI_API_KEY di root .env lalu: docker compose up -d --build
# app di http://localhost:8080
docker compose logs -f app
docker compose down               # data tetap di volume pgdata
```

Pada volume database baru, jalankan sekali dari host:
```
docker compose exec app node scripts/migrate.js
docker compose exec app node scripts/seed.js
docker compose exec app node scripts/seed-produk.js
```

---

## 6.5 Backup dan pemulihan

Backup logis yang disarankan (sesuaikan kredensial):

```
pg_dump "postgres://pos_hakim:***@127.0.0.1:5433/pos_hakim" -Fc -f backup-pos-hakim.dump
```

Pemulihan:

```
pg_restore -d "postgres://pos_hakim:***@127.0.0.1:5433/pos_hakim" --clean --if-exists backup-pos-hakim.dump
```

Untuk produksi, `deploy/PRODUKSI.md` memuat jadwal backup harian dan prosedur update.
Simpan backup di luar mesin aplikasi; database berisi seluruh riwayat transaksi dan
tidak bisa direkonstruksi dari perangkat kasir.

---

## 6.6 Troubleshooting

| Gejala | Penyebab umum | Tindakan |
|---|---|---|
| `EADDRINUSE` saat `npm start` | Server sudah berjalan | Buka `http://localhost:3000`; atau hentikan proses di port 3000 |
| Gagal konek database | Port salah (5432 vs 5433) atau `.env` belum dibuat | Samakan `DATABASE_URL` dengan instance PostgreSQL yang benar |
| `must be owner of schema public` | PostgreSQL 14, schema dimiliki superuser | `ALTER SCHEMA public OWNER TO pos_hakim;` di DB toko dan DB uji |
| Vite gagal start | Port 5173 dipakai proses lain | Hentikan proses itu; `strictPort` sengaja tidak pindah port |
| Login selalu "username/password salah" | Caps Lock, atau username beda besar/kecil (seharusnya aman) | Periksa password; username tidak peka huruf besar/kecil |
| Transaksi "ditolak server" | Stok tidak cukup / satuan berubah | Perbaiki stok atau nyalakan izin minus, lalu **Kirim Ulang** |
| Tutup kas butuh koneksi | Rekap dihitung server | Sambungkan perangkat ke server, lalu tutup kas |
| Angka stok terlihat lama | Pull belum selesai | Tunggu siklus 30 detik atau buka ulang aplikasi |
| PWA tidak bisa dipasang | Akses lewat `npm run dev` / bukan HTTPS | Pakai hasil build di port 3000 atau HTTPS |
| OCR lambat pertama kali | Unduh aset ±9 MB | Hanya sekali per perangkat; berikutnya dari cache |

---

## 6.7 Batasan yang disadari

- Belum ada 2FA dan alur persetujuan transaksi sensitif.
- Tutup kas dan operasi keuangan selain penjualan membutuhkan koneksi.
- OCR bersifat heuristik; nama produk mirip bisa salah tebak dan wajib diperiksa kasir.
- Laporan adalah laba rugi sederhana, bukan akuntansi lengkap.
- Pembelian dicatat tanpa harga beli; nilai modal memakai harga modal master.
- Satu proses Node dan pembatas login di memori: cocok untuk satu toko, bukan multi-instance
  tanpa penyimpanan bersama.
