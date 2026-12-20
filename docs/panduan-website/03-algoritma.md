# 03 — Algoritma

Dokumen ini menjelaskan **algoritma yang benar-benar dipakai** di kode, lengkap dengan
rumus, berkas sumber, dan alasan pemilihannya. Urutannya mengikuti alur bisnis: stok →
transaksi → sinkronisasi → OCR → laporan.

---

## 3.1 Buku besar stok (event sourcing ringan)

**Berkas:** `backend/src/lib.js` (`stockByProduct`, `stockList`), `backend/src/routes/stock.js`,
`backend/migrations/001_init.sql`.

Stok **tidak** disimpan sebagai satu kolom yang ditimpa. Setiap perubahan adalah baris di
`stock_movements`, dan stok kini dihitung sebagai jumlah seluruh baris:

```
stok_base(p) = Σ qty_base untuk semua movement produk p
```

`qty_base` selalu dalam satuan dasar produk (`pcs` atau `gram`). Konversi dari satuan jual:

```
qty_base = isi_satuan × qty
```

Contoh: jual 2 dus, dus isi 40 → `qty_base = 40 × 2 = 80` pcs.

| Jenis movement | Arah | Contoh pemakaian |
|---|---|---|
| `masuk` | + | pembelian supplier, stok masuk, retur penjualan |
| `keluar` | − | penjualan, retur pembelian |
| `penyesuaian` | ± | stok opname, hapus pembelian, hapus penjualan |
| `pembatalan` | + | pembatalan transaksi |

Catatan penting:

- Penjualan menulis `qty_base` **negatif** dengan `type = 'keluar'`; laporan membalik
  tandanya (`-SUM(qty_base)`) saat menghitung "terjual".
- Tidak ada `UPDATE` stok. Koreksi selalu berupa movement baru, sehingga riwayat tetap utuh.
- Stok minus adalah keadaan sah: penjualan yang membuatnya minus hanya diizinkan bila
  `products.izin_minus = true`.

**Kenapa:** audit trail gratis, koreksi tidak menghapus sejarah, dan laporan arus stok
bisa dihitung per periode tanpa tabel tambahan.

---

## 3.2 Konversi satuan dan tampilan stok

**Berkas:** `backend/src/lib.js` (`displayStock`, `displayHitung`, `satuanHitungOf`),
`frontend/src/lib/format.ts` (`displayStok`), `frontend/src/sync.ts` (`hitungStok`).

### 3.2.1 Dekomposisi greedy satuan terbesar

`displayStock(stok, baseUnit, units)`:

```
abs = |stok|
selama ada satuan dengan isi > 1 (urut isi menurun):
    n = floor(abs / isi)
    jika n > 0: tulis "n nama_satuan", abs = abs − n × isi
jika sisa > 0: tulis "sisa base_unit"
```

Contoh: stok 132 pcs, satuan dus isi 40, renceng isi 10:

```
132 / 40 = 3 dus, sisa 12
12 / 10  = 1 renceng, sisa 2
hasil    = "3 dus 1 renceng 2 pcs"
```

Algoritma ini **greedy** dan sengaja tidak mencari kombinasi optimal: satuan toko
bertingkat (pcs < renceng < dus < slop), jadi memakai satuan terbesar selalu masuk akal
dan mudah dibaca kasir.

### 3.2.2 Satuan hitung (satuan tampilan pilihan)

Superadmin dapat memilih `products.base_unit_id` (mis. dus untuk rokok). Aturan pemilihan
di `satuanHitungOf()`:

1. Jika `base_unit_id` diisi dan satuan itu ada → pakai itu.
2. Jika tidak → satuan dengan `isi > 1` **terbesar**.
3. Jika tidak ada → `base_unit` produk (isi = 1, tanpa pembagian).

Angka tampilan:

```
stok_hitung = round(stok_base / isi × 100) / 100
```

Format Indonesia: maksimal 2 desimal, koma sebagai pemisah, nol ekor dibuang.
`132 base` dengan dus isi 40 → `3,3 dus`; `120 base` → `3 dus`.

Aturan yang sama **wajib** dipakai di tiga tempat agar angkanya tidak berbeda:
`GET /stock`, `GET /sync/pull`, dan saran pembelian. Karena itu frontend menyalin rumus
yang sama di `hitungStok()` untuk menghitung stok lokal setelah transaksi offline.

---

## 3.3 Nomor struk atomic dan tidak bolong

**Berkas:** `backend/src/routes/sales.js` (`nextNoStruk`), migrasi `005`.

Format: `INV-<tahun>-<6 digit>`, contoh `INV-2026-000123`.

Algoritma di dalam transaksi penjualan:

```sql
INSERT INTO struk_counters_tahun (tahun, last)
VALUES ($1, 1)
ON CONFLICT (tahun)
DO UPDATE SET last = struk_counters_tahun.last + 1
RETURNING last;
```

Sifat yang dijamin:

- **Atomic:** `INSERT … ON CONFLICT … RETURNING` mengunci baris counter selama transaksi,
  sehingga dua kasir yang menyimpan bersamaan mendapat nomor berbeda.
- **Tidak bolong:** nomor diberikan sebelum `sales` di-commit; kalau transaksi gagal,
  kenaikan counter ikut di-rollback.
- **Tidak dipakai ulang:** menghapus transaksi tidak menurunkan counter. Nomor yang sudah
  keluar tetap unik dan tidak pernah lahir kembali.
- **Per tahun Jakarta:** tahun diambil dari `created_at` transaksi, bukan jam server mentah.
- Kapasitas 999.999 transaksi per tahun; 6 digit dipilih karena 4 digit per hari tidak cukup
  begitu satu hari melewati 999 struk.

---

## 3.4 Idempotensi dan pencegahan balapan (race)

**Berkas:** `backend/src/routes/sales.js`, `frontend/src/sync.ts`, migrasi `001`.

### 3.4.1 UUID dari perangkat

Setiap transaksi membawa `uuid` v4 yang dibuat **sebelum** dikirim:

```ts
// crypto.randomUUID hanya ada di secure context; toko sering diakses via http://IP-LAN
if (crypto.randomUUID) return crypto.randomUUID();
// fallback: 16 byte acak + set versi 4 + varian RFC 4122
```

UUID adalah kunci idempotensi:

- `sales.uuid` punya `UNIQUE` constraint;
- server memeriksa UUID sebelum transaksi (`saleDetail('s.uuid = $1')`);
- di dalam transaksi diperiksa lagi;
- constraint unik menjadi penjaga terakhir bila dua request benar-benar bersamaan.

Hasilnya: request pertama `201`, pengiriman ulang `200` dengan `duplicate: true` dan data
transaksi yang sama. Tidak ada transaksi ganda, tidak ada struk ganda.

### 3.4.2 Dua sync bersamaan tidak boleh menjual stok yang sama

Masalah: `SELECT … FOR UPDATE` pada produk lalu menghitung stok di **query yang sama**
masih memakai snapshot saat pernyataan dimulai (READ COMMITTED = snapshot per pernyataan).
Dua transaksi bisa sama-sama melihat stok lama dan dua-duanya lolos.

Solusi dua langkah, urutannya penting:

```sql
-- langkah 1: kunci baris produk, urut id agar tidak deadlock
SELECT id FROM products WHERE id = ANY($1) ORDER BY id FOR UPDATE;

-- langkah 2: BARU baca stok (query terpisah, snapshot sudah memuat commit saingan)
SELECT p.id, p.izin_minus,
       COALESCE((SELECT SUM(qty_base) FROM stock_movements WHERE product_id = p.id), 0)
FROM products p WHERE p.id = ANY($1);
```

Kebutuhan per produk diagregasi lebih dulu:

```
butuh(p) = Σ (isi_snapshot × qty) untuk semua baris transaksi produk p
```

Penjagaan:

```
jika stok(p) − butuh(p) < 0 dan bukan izin_minus → tolak 422
```

Pesan penolakan menyebut sisa dan kebutuhan, supaya kasir tahu apa yang kurang.

### 3.4.3 Buka kas ganda

`POST /shifts/buka` mengunci baris user (`SELECT id FROM users WHERE id = $1 FOR UPDATE`)
lalu memeriksa shift terbuka. Ditambah indeks unik parsial
`shifts_satu_terbuka ON shifts(user_id) WHERE ditutup_pada IS NULL`, dua ketukan
"Buka Kas" tidak mungkin menjadi dua shift.

---

## 3.5 Sinkronisasi offline (offline-first)

**Berkas:** `frontend/src/sync.ts`, `frontend/src/db.ts`, `frontend/src/lib/shift.ts`,
`backend/src/routes/sync.js`.

### 3.5.1 Penyimpanan lokal (Dexie)

Database IndexedDB `toko-hakim-pos`, versi 1:

| Tabel | Kunci | Isi |
|---|---|---|
| `categories`, `units`, `products`, `productUnits` | id | salinan master dari server |
| `settings` | key | identitas toko + `_last_sync_at` |
| `cachedStock` | product_id | stok + display + satuan hitung |
| `pendingSales` | uuid | antrean transaksi (`pending`/`gagal`) + payload |
| `receipts` | uuid | salinan struk agar bisa dibuka/dicetak offline |

### 3.5.2 Menyimpan penjualan

`simpanPenjualan()` dalam **satu transaksi Dexie**:

1. `pendingSales.put({ uuid, status: 'pending', payload })`;
2. `receipts.put(struk)` dengan nomor sementara `OFF-YYYYMMDDHHMMSS`;
3. `cachedStock` dikurangi `qty × isi`, `display` dan `satuan_hitung` dihitung ulang;
4. `void drainQueue()` — pengiriman dicoba tanpa menunggu layar.

Struk langsung bisa dicetak walau server belum menerima transaksi.

### 3.5.3 Menguras antrean (FIFO, satu per satu)

`drainQueue()`:

```
jika sedang menguras, offline, atau tidak ada token → berhenti
pastikan shift lokal sudah terdaftar di server
ulangi:
    ambil pendingSales status 'pending' urut created_at (paling lama dulu)
    jika kosong → selesai
    POST /sales
        sukses        → update receipts (no_struk server, sale_id), hapus dari antrean
        400/422       → tandai 'gagal' + pesan, lanjut ke antrean berikutnya
        error jaringan→ berhenti; sisa antrean dicoba lagi nanti (urutan tetap)
```

Mengapa satu per satu: urutan stok harus dipertahankan, dan kegagalan jaringan tidak
boleh membuat transaksi lain "menyalip" lalu ditolak karena stok.

Transaksi yang ditolak **tidak hilang**: statusnya `gagal` dan muncul di `/riwayat`
dengan alasan + tombol **Kirim Ulang** (`ulangiPenjualanDitolak()` mengembalikan status ke
`pending` lalu menguras lagi).

### 3.5.4 Menarik master data (pull)

`pullSync()` memanggil `GET /sync/pull` (timeout 20 detik) yang mengembalikan kategori,
satuan, produk, pengaturan, dan stok dalam satu respons. Frontend:

1. `clear()` + `bulkPut()` seluruh tabel dalam satu transaksi Dexie;
2. simpan `_last_sync_at`;
3. **terapkan ulang transaksi pending** (`terapkanPendingKeStok`).

Langkah 3 penting: stok server belum memuat transaksi yang masih mengantre. Tanpa
penerapan ulang, angka stok di layar melompat balik ke nilai lama setiap pull.
Transaksi berstatus `gagal` **tidak** dihitung, karena server sudah menolaknya dan nilai
server yang benar.

### 3.5.5 Irama sinkronisasi

- Saat aplikasi dibuka.
- Saat perangkat melaporkan `online`.
- Setiap **30 detik** (`setInterval`).
- Dilewati bila tidak ada token atau akun wajib ganti password.

### 3.5.6 Shift yang dibuka offline

`localStorage` menyimpan `th_shift` (`id: null` selama offline). Sebelum antrean dikuras,
`pastikanShiftTerdaftar()`:

1. `GET /shifts/aktif`;
2. jika server belum punya shift → `POST /shifts/buka` dengan modal awal lokal;
3. simpan id server.

Tanpa langkah ini, transaksi tersinkron akan tercatat tanpa `shift_id`, uangnya hilang dari
rekap tutup kas, dan selisih terlihat minus palsu.

### 3.5.7 Status online yang jujur

`useOnline()` tidak hanya membaca `navigator.onLine`. Setiap 15 detik (saat tab terlihat)
ia menembak `GET /api/health` dengan timeout 4 detik. Online = jaringan ada **dan** server
menjawab. Jadi komputer server yang mati tidak menampilkan "Online" yang menyesatkan.

---

## 3.6 Penjagaan stok minus (aturan bisnis)

**Berkas:** `backend/src/routes/sales.js`, `frontend/src/pages/Kasir.tsx`.

- Stok masuk, pembelian, retur, dan opname **tidak pernah diblokir**: barang yang benar-benar
  datang/keluar tidak boleh ditahan.
- Hanya **penjualan** yang diperiksa.
- Dua lapis:
  1. **Frontend** — saat menambah ke keranjang, sisa = `stok_cache − isi keranjang −
     rencana batch`; jika tidak cukup dan bukan `izin_minus`, baris ditolak dengan pesan.
  2. **Backend** — pemeriksaan final di dalam transaksi dengan `FOR UPDATE` (§3.4.2).
- `izin_minus` diberikan superadmin per produk di halaman Stok.

---

## 3.7 OCR nota (Tesseract + pengurai teks + pencocokan produk)

**Berkas:** `frontend/src/lib/ocr.ts`, `frontend/src/lib/ocrParse.ts`,
`frontend/src/lib/notaKasir.ts`, `frontend/src/components/ScanNotaKasir.tsx`.

Alur lengkap:

```
Foto ─► praproses kanvas ─► Tesseract (ind) ─► teks mentah
     ─► parseStruk() ─► BarisStruk[] ─► tebakProduk() + pilihSatuan()
     ─► daftar centang (wajib diperiksa kasir) ─► keranjang
```

### 3.7.1 Praproses gambar

Foto HP sering gelap dan kurang kontras. Sebelum OCR:

1. **Perkecil** lebar maksimum 1600 px (lebih besar hanya memperlambat).
2. **Grayscale** dengan bobot persepsi:

```
v = (299R + 587G + 114B) / 1000
```

3. **Regangkan kontras** di sekitar rata-rata kecerahan:

```
rata = mean(v)
v' = rata + (v − rata) × 1.8      // dijepit 0..255 oleh Uint8ClampedArray
```

4. Ekspor PNG, lalu `worker.recognize()`.

Aset OCR (worker, core wasm SIMD/non-SIMD, `ind.traineddata.gz`) dilayani dari
`/ocr` di origin sendiri, bukan CDN. Alasan: CSP `default-src 'self'` bisa menutup semua
jalur keluar, dan kode pihak ketiga tidak berjalan di origin yang memegang token kasir.

### 3.7.2 Membaca angka gaya Indonesia

`bacaAngka()` menerima titik **dan** koma sebagai pemisah:

| Aturan | Contoh | Hasil |
|---|---|---|
| Ada dua jenis pemisah | `1.234,56` | pemisah terakhir = desimal → `1234.56` |
| Satu pemisah, bagian terakhir 3 digit | `40.000`, `40,000` | ribuan → `40000` |
| Satu pemisah, bagian terakhir bukan 3 digit | `2,5` | desimal → `2.5` |
| Lebih dari dua bagian | `1.234.567` | ribuan → `1234567` |

Baris yang mengandung kata header/pembayaran (`total`, `subtotal`, `bayar`, `kembali`,
`tunai`, `ppn`, `diskon`, `terima kasih`, `kasir`, `tanggal`, `jl`, `telp`, …) dilewati.

### 3.7.3 Menentukan qty dan harga

Untuk setiap baris, angka dikumpulkan (token `Rp` dibuang). Cabang yang dipakai:

| Pola baris | qty | harga |
|---|---|---|
| `2 x 40.000` / `2x40.000` | 2 | 40.000 |
| `40.000 2` (harga dulu, angka kecil di belakang) | 2 | 40.000 |
| `2 40.000` (angka kecil dulu) | 2 | 40.000 |
| `40.000 80.000` (harga lalu subtotal) | `80.000/40.000` bila bulat >1 | 40.000 |
| Mode nota tanpa harga | angka yang menempel pada kata satuan | 0 |

Ambang harga minimum Rp100: angka di bawah itu biasanya bagian alamat/nomor telepon,
bukan harga barang. Mode `tanpaHarga` (nota pelanggan) tetap menerima baris tanpa harga;
mode struk supplier membuang baris tanpa angka.

### 3.7.4 Memisahkan satuan dari nama barang

`pisahkanSatuan()` menerima daftar satuan master (nama + inisial) dan sinonim ejaan:

```
renteng/rentengan → renceng
pak/bungkus/bks   → pack
pc/biji/butir     → pcs
kardus            → dus
ball              → bal
```

Urutan pencocokan:

1. **Nama lengkap** — dicari dari kanan; yang paling kanan menang, karena satuan lazim
   ditulis di belakang nama.
2. **Inisial** — `(r)` → renceng, `P` → pack; tanda kurung sudah dibuang sebelum tahap ini.
3. Tidak ketemu → seluruh teks tetap nama barang, `satuan = null`.

Contoh: `GUDANG GARAM RENTENG` → nama `GUDANG GARAM`, satuan `renceng`.
`2 (r) Beng Beng` → nama `Beng Beng`, satuan `renceng`, qty 2.

Qty untuk mode tanpa harga diambil dari angka **terdekat sebelum** kata satuan:

- angka yang menempel pada huruf diabaikan (`350ML`, `1L`);
- isi tanda kurung dibuang (kotoran OCR `(4d)` tidak dianggap qty);
- hanya angka 1..999 yang dipakai.

### 3.7.5 Mencocokkan nama ke produk

`tebakProduk()` memakai tiga tingkat:

1. **Alias kasir** (`product_aliases`) — koreksi yang pernah dilakukan kasir. Cocok persis
   menang; jika tidak, alias yang menjadi substring (panjang ≥3) dan paling panjang.
2. **Nama produk persis** setelah normalisasi (huruf kecil, NFKD, buang angka/tanda baca).
3. **Kemiripan teks** dengan **Dice coefficient pada bigram**:

```
dice(a,b) = 2 × |bigram(a) ∩ bigram(b)| / (|a| + |b| − 2)
```

Skor akhir:

```
jika a memuat b atau b memuat a → max(dice, 0.75)
selain itu → max(dice, jumlah kata sama / jumlah kata maksimum)
```

Ambang **0.55**; di bawah itu produk dianggap tidak dikenali (`null`). Baris tetap
ditampilkan (tidak dicentang) agar kasir bisa memilih sendiri.

Keterbatasan yang disadari: produk dengan nama mirip (`Sedaap Soto` vs `Sedaap Ayam`)
bisa salah tebak. Karena itu hasil OCR **selalu** berupa daftar centang, bukan langsung
masuk keranjang. Koreksi kasir disimpan sebagai alias untuk memperbaiki tebakan berikutnya.

### 3.7.6 Harga tidak diambil dari nota

Nota pelanggan sering tanpa harga; nota supplier berisi harga modal. Karena itu harga jual
**selalu** dari master `product_units.harga_jual`. Kasir tetap bisa mengubahnya lewat pop up
baris, dengan alasan wajib.

---

## 3.8 Saran pembelian (velocity + days of supply)

**Berkas:** `backend/src/routes/dashboard.js` (`purchaseSuggestions`).

Parameter: `hari` (jendela penjualan, 1..365, default 30), `ambang` (target hari stok,
1..90, default 7).

### 3.8.1 Menghitung penjualan bersih

Hanya movement yang benar-benar berasal dari penjualan selesai:

```sql
terjual(p) = -SUM(qty_base)
WHERE type = 'keluar'
  AND reference_type = 'sale'
  AND penjualan berstatus 'selesai'
  AND tanggal di dalam jendela
```

Penyesuaian, retur, pembatalan, dan penjualan yang dihapus tidak dihitung.

### 3.8.2 Rumus

```
rata_per_hari    = terjual / hari
hari_tersisa     = stok_base × hari / terjual        (jika terjual > 0)
saran_qty        = max(1, ceil(max(0, rata_per_hari × ambang − stok_base) / isi))
```

`saran_qty` dinyatakan dalam **satuan hitung** produk (dus/pack/…), bukan base unit.
Jika belum pernah terjual dalam jendela (`terjual = 0`), `hari_tersisa = null` dan produk
hanya disarankan bila stoknya ≤ 0.

### 3.8.3 Filter dan urutan

```
(terjual > 0 dan hari_tersisa <= ambang) atau stok_base <= 0
ORDER BY hari_tersisa ASC, stok_base ASC
```

Batas 50 baris untuk layar; ekspor CSV memakai batas 5000 agar daftar yang dibawa ke
supplier tidak kehilangan barang.

Contoh: terjual 300 pcs dalam 30 hari, stok 20 pcs, ambang 7 hari, dus isi 40.

```
rata       = 10 pcs/hari
hari_tersisa = 20 × 30 / 300 = 2 hari
saran      = ceil((10 × 7 − 20) / 40) = ceil(50/40) = 2 dus
```

---

## 3.9 Rekonsiliasi kas shift (tutup kas)

**Berkas:** `backend/src/routes/shifts.js`, migrasi `007`.

Setiap baris kas yang terjadi selama shift menempel ke `cash_flows.shift_id`:

| Sumber | Tipe | Jumlah |
|---|---|---|
| Penjualan tunai | masuk | `sales.total` |
| Bon (DP) | masuk | `dibayar` saja, bukan total |
| Retur penjualan | keluar | `returns.jumlah` |
| Pelunasan piutang | masuk | `debt_payments.jumlah` |
| Pelunasan utang | keluar | `debt_payments.jumlah` |
| Kas keluar shift | keluar | `cash_flows.jumlah` |

Rumus:

```
kas_seharusnya = modal_awal + Σ masuk − Σ keluar
selisih        = uang_fisik − kas_seharusnya
```

- `selisih > 0` = uang fisik lebih; `selisih < 0` = kurang.
- Kas keluar shift wajib menyebut keterangan dan tidak boleh melebihi `kas_seharusnya`.
- Membatalkan kas keluar hanya boleh oleh pencatatnya, hanya selama shift terbuka, dan
  hanya untuk baris manual (`ref_type IS NULL`). Baris otomatis berasal dari transaksi.
- Laporan tutup kas memakai tabel `shifts`, bukan `sales`, sehingga shift tanpa penjualan
  tetap muncul dengan modal dan selisihnya.

---

## 3.10 Laporan: omzet, HPP, laba, dan penghindaran penggandaan

**Berkas:** `backend/src/routes/reports.js`, `backend/src/routes/dashboard.js`.

### 3.10.1 Basis angka

```
omzet        = Σ sales.total              (status 'selesai')
HPP/modal    = Σ sale_items.harga_modal_snapshot × qty
laba_kotor   = omzet − HPP
operasional  = Σ cash_flows.keluar WHERE kategori NOT IN ('pembelian','pembatalan')
laba_bersih  = laba_kotor − operasional
```

**Jebakan yang dihindari:** omzet dihitung dari tabel `sales` **sendiri**, bukan setelah
`JOIN sale_items`. Jika di-SUM setelah join, `sales.total` tergandakan sebanyak jumlah item
transaksi dan omzet/laba menjadi berkali lipat. Modal tetap dari `sale_items` di CTE
terpisah.

### 3.10.2 Snapshot harga

`harga_snapshot` dan `harga_modal_snapshot` dibekukan saat transaksi. Mengubah harga master
besok tidak mengubah laba kemarin. Ini juga yang membuat laporan bulan lalu bisa direproduksi.

### 3.10.3 Tanggal dan celah hari

Semua filter memakai tanggal Jakarta:

```sql
(s.created_at AT TIME ZONE 'Asia/Jakarta')::date
```

Laporan harian mengisi tanggal tanpa transaksi dengan nol di JavaScript
(`datesBetween` + map), bukan `generate_series`, karena rentangnya pendek dan lebih mudah
dibaca.

### 3.10.4 Transaksi dibatalkan

Semua laporan memakai `s.status = 'selesai'`. Pembatalan sudah mengeluarkan transaksi dari
omzet, jadi biaya pembatalan tidak dikurangkan lagi di laba rugi (menghindari hitung ganda).

### 3.10.5 Rekap per kasir dan per jam

- Per kasir: satu baris per shift, ditambah baris penjualan lama yang `shift_id`-nya NULL.
- Per jam: `EXTRACT(HOUR FROM created_at AT TIME ZONE 'Asia/Jakarta')`.
- Rekap tutup kas: `modal_awal + Σ arus kas shift`, `uang_fisik`, `selisih`.

---

## 3.11 Nilai stok dan modal tersimpan

**Berkas:** `backend/src/routes/reports.js` (`/reports/modal`),
`backend/src/routes/dashboard.js` (`stockValue`).

Harga per base unit diambil dari satuan dengan **isi terkecil** (pembulatan paling kecil):

```sql
DISTINCT ON (product_id) harga_modal, harga_jual, isi
ORDER BY product_id, isi ASC, id ASC
```

Lalu:

```
nilai_modal = Σ ROUND(stok_base × harga_modal / isi)   untuk stok > 0
nilai_jual  = Σ ROUND(stok_base × harga_jual  / isi)   untuk stok > 0
```

Hanya stok positif yang dihitung; stok minus bukan aset.

---

## 3.12 Autentikasi, token, dan pembatas login

**Berkas:** `backend/src/auth.js`, `backend/src/routes/auth.js`,
`backend/src/rateLimit.js`, `backend/src/password.js`.

### 3.12.1 Password

- Disimpan sebagai **bcrypt** cost 10, salt per akun.
- Kebijakan: minimal 10 karakter (maks 200), harus ada huruf dan angka, tidak boleh satu
  karakter berulang, tidak boleh ada di daftar password umum, tidak boleh memuat username.
- Reset oleh superadmin menandai `must_change_password`; sampai diganti, semua endpoint
  selain `/me`, `/logout`, dan ganti password sendiri ditolak `403`.

### 3.12.2 Token

```
token       = crypto.randomBytes(32).toString('hex')   // 64 karakter
token_hash  = SHA-256(token)                            // hanya hash yang disimpan
masa berlaku= TOKEN_TTL_HOURS (default 720 jam = 30 hari)
```

- Login baru membersihkan token kedaluwarsa (`DELETE FROM tokens WHERE expires_at <= now()`).
- Logout menghapus baris token.
- Ganti password mencabut sesi lain milik akun itu.
- Akun nonaktif ditolak saat autentikasi.

### 3.12.3 Waktu balasan seragam

Username yang tidak ada tetap dibandingkan dengan **hash umpan** bcrypt:

```
cocok = bcrypt.compare(password, user?.password ?? HASH_UMPAN)
```

Tanpa ini, username yang ada memakan ±60 ms sedangkan yang tidak ada langsung dijawab;
selisih waktu cukup untuk memetakan akun mana yang terdaftar.

### 3.12.4 Pembatas percobaan login

Algoritma fixed-window di memori proses:

- Kunci: `ip:<ip>` **dan** `user:<username huruf kecil>`.
- Hanya respons ≥400 yang dihitung; respons 200 menghapus hitungan.
- Default: 10 kegagalan dalam 15 menit (`LOGIN_MAKS_GAGAL`, `LOGIN_JENDELA_MENIT`).
- Terkunci → `429` + header `Retry-After`.
- Entri kedaluwarsa dibersihkan; jumlah entri dibatasi 5000 agar serangan banyak IP tidak
  menghabiskan memori.
- Restart server mengosongkan hitungan — aman, tidak ada yang bisa dipulihkan penyerang.

---

## 3.13 CSV aman untuk Excel

**Berkas:** `backend/src/lib.js` (`csvCell`, `buildCsv`).

- Sel yang dimulai `=`, `+`, `-`, `@`, tab, atau CR diberi awalan kutip tunggal agar tidak
  dieksekusi sebagai rumus saat dibuka di Excel/Sheets.
- Angka negatif (`-5000`) dikecualikan supaya tetap terbaca sebagai angka.
- Kutip ganda di dalam sel digandakan; sel berkoma/baris baru dikutip.
- Berkas diawali BOM UTF-8 dan memakai CRLF agar Excel membaca huruf beraksen dengan benar.
- Unduhan memakai `fetch` + `Authorization`, bukan `<a href>` biasa, supaya token tetap
  terkirim.

---

## 3.14 Waktu dan zona waktu

**Berkas:** `backend/src/lib.js`, `backend/src/db.js`.

- `todayJakarta()` memakai `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' })`
  sehingga menghasilkan `YYYY-MM-DD` yang benar walau server di zona lain.
- `jakartaDate(date)` dipakai saat menulis tanggal transaksi (termasuk `created_at` dari
  perangkat).
- SQL selalu memakai `AT TIME ZONE 'Asia/Jakarta'` untuk mengelompokkan per hari/jam.
- Batas waktu transaksi dari perangkat: kasir maksimal **30 hari ke belakang** dan
  **1 hari ke depan**; superadmin tidak dibatasi (boleh mencatat data historis).

---

## 3.15 Migrasi idempotent

**Berkas:** `backend/scripts/migrate.js`.

```
buat _migrations bila belum ada
untuk setiap migrations/*.sql urut nama:
    jika sudah tercatat → lewati
    BEGIN; jalankan SQL; catat nama; COMMIT
    gagal → ROLLBACK, hentikan dengan nama berkas
```

`--fresh` membuang skema `public` lebih dulu (khusus database uji). Karena setiap berkas
juga ditulis idempotent (`IF NOT EXISTS`, `DROP … IF EXISTS`, `ADD COLUMN IF NOT EXISTS`),
migrasi aman diulang di lingkungan yang sudah berjalan.

---

## 3.16 Ringkasan kompleksitas

| Algoritma | Kompleksitas | Catatan |
|---|---|---|
| Stok = SUM movements | `O(n movement)` per query, diindeks `product_id` | Tidak menyimpan agregat |
| Dekomposisi satuan | `O(u log u)` per produk | `u` = jumlah satuan produk (kecil) |
| Nomor struk | `O(1)` | Satu baris counter per tahun |
| Cek stok transaksi | `O(i log i)` | `i` = baris transaksi (maks 200) |
| Drain antrean | `O(q)` request | `q` = transaksi pending, satu per satu |
| Parse OCR | `O(L)` baris | Regex + pencarian kata satuan |
| Cocok produk | `O(P × A)` per baris | `P` produk, `A` alias; katalog toko kecil |
| Saran pembelian | `O(n)` query agregat | Diindeks per produk/tanggal |
| Laporan | `O(n)` query agregat | Diindeks `created_at`, `sale_id`, `product_id` |
