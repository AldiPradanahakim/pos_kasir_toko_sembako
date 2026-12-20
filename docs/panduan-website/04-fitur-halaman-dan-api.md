# 04 — Fitur, Halaman, dan API

## 4.1 Daftar halaman

| Rute | Halaman | Peran | Fungsi utama |
|---|---|---|---|
| `/login` | Login | publik | Masuk dengan username + password, opsi "Ingat saya" |
| `/kasir` | Kasir | kasir + superadmin | Buka kas, cari barang, keranjang, Scan Nota, bayar, bon, cetak struk, kas keluar, tutup kas |
| `/kasir/struk/:uuid` | Struk | kasir + superadmin | Struk 58 mm dari salinan lokal/server, bisa dicetak ulang |
| `/riwayat` | Riwayat | kasir + superadmin | Daftar transaksi, detail, kirim ulang transaksi ditolak, hapus (superadmin) |
| `/stok` | Stok | kasir + superadmin | Stok semua produk, pergerakan, stok masuk, opname, izin minus |
| `/stok/scan` | Scan Struk | kasir + superadmin | Foto struk supplier → stok masuk massal + alias OCR |
| `/pembelian` | Pembelian | kasir + superadmin | Catat barang masuk supplier, saran pembelian + CSV |
| `/retur` | Retur | kasir + superadmin | Retur penjualan (stok masuk, uang keluar) dan retur pembelian |
| `/hutang-piutang` | Hutang & Piutang | kasir + superadmin | Catat bon/utang, cicilan pelunasan, saldo per pelanggan |
| `/pelanggan` | Pelanggan | superadmin | Master pelanggan (nama, telepon, catatan) |
| `/keuangan` | Keuangan | superadmin | Buku kas manual + ringkasan + CSV |
| `/kas` | Riwayat Kas | superadmin | Semua shift: modal, seharusnya, fisik, selisih, omzet |
| `/dashboard` | Dashboard | superadmin | Ringkasan hari/periode, grafik, stok menipis, saran pembelian |
| `/laporan` | Laporan | superadmin | Hub 19 laporan |
| `/laporan/:slug` | Laporan detail | superadmin | Satu laporan + filter rentang/tanggal + CSV |
| `/produk` | Produk | superadmin | Produk, satuan, harga jual/modal, barcode, satuan hitung, izin minus |
| `/kategori` | Kategori | superadmin | Master kategori |
| `/satuan` | Satuan | superadmin | Master satuan + inisial (r/p/d) untuk OCR |
| `/users` | Pengguna | superadmin | Akun kasir/superadmin, reset password, aktif/nonaktif |
| `/pengaturan` | Pengaturan | superadmin | Nama toko, alamat, telepon |
| `/audit` | Audit | superadmin | Jejak perubahan penting (read-only) |

Layar khusus: **Ganti Password Wajib** muncul otomatis (bukan rute) bila akun baru
direset superadmin atau masih memakai password default.

## 4.2 Detail fungsi per area

### 4.2.1 Kasir

- **Buka kas:** modal awal wajib; satu shift terbuka per kasir.
- **Cari barang:** ketik nama/kategori; hasil di bawah kotak cari; satu ketukan pada satuan
  menambahkan barang.
- **Keranjang:** tombol − / + per baris; ketuk nama/qty untuk pop up ubah qty/harga atau
  hapus. Baris dengan produk + satuan + harga sama digabung qty-nya.
- **Ubah harga:** wajib alasan; server menyimpan `harga_diubah` dan `alasan_ubah_harga`.
- **Scan Nota:** OCR di perangkat → daftar centang → masuk keranjang. Harga dari master.
- **Pelanggan & bon:** nama hanya huruf; bon boleh DP; sisa menjadi piutang.
- **Pembayaran:** tunai; kembalian dihitung; struk langsung bisa dicetak.
- **Kas keluar:** uang laci dipakai (keterangan wajib); mengurangi "seharusnya di laci".
- **Tutup kas:** masukkan uang fisik; laporan selisih tampil sekali dan bisa dicetak.

### 4.2.2 Riwayat dan struk

- Filter tanggal/status/cari (nomor struk, UUID, nama pelanggan).
- Detail transaksi: item, harga snapshot, kasir, pelanggan, sisa piutang.
- Transaksi yang ditolak server muncul dengan alasan + tombol **Kirim Ulang**.
- Superadmin: hapus permanen satu transaksi atau massal per rentang tanggal, dengan opsi
  mengembalikan stok.
- Struk: salinan lokal (offline) atau server; cetak 58 mm.

### 4.2.3 Stok

- Daftar stok dengan tampilan satuan terbesar + satuan hitung.
- Pergerakan stok per produk/tanggal.
- Stok masuk satuan apa pun (otomatis dikonversi ke base unit).
- Stok opname: isi stok fisik, selisih menjadi `penyesuaian`.
- Pengaturan per produk: satuan hitung dan izin minus (superadmin).

### 4.2.4 Pembelian dan Scan Struk

- Pembelian mencatat supplier, tanggal, dan baris barang (tanpa harga beli).
- Stok masuk otomatis sebesar `isi × qty`.
- Scan Struk: OCR struk supplier → baris barang → konfirmasi → satu transaksi massal;
  alias baru disimpan untuk memperbaiki tebakan berikutnya.
- Saran pembelian: daftar barang yang perlu dibeli + CSV untuk supplier.

### 4.2.5 Retur, hutang, piutang

- Retur penjualan: stok masuk, uang keluar dari laci, menempel ke shift.
- Retur pembelian: stok keluar, uang masuk.
- Hutang/piutang: catat, cicil, lunas otomatis; pelunasan masuk buku kas dan shift.
- Saldo per pelanggan menggabungkan bon dengan nama yang sama tanpa beda huruf besar/kecil.

### 4.2.6 Laporan

19 entri di `frontend/src/pages/laporan/daftar.ts`:

| Kelompok | Laporan |
|---|---|
| Ringkasan | Umum, Harian, Laba Kotor, Laba Rugi |
| Penjualan | Penjualan harian, Semua transaksi, per Kategori, per Kasir, per Jam, Perubahan Harga |
| Barang | Pembelian, Modal, Arus Stok, Stok Opname |
| Uang | Arus Keuangan, Hutang & Piutang, Retur |
| Unduhan CSV | per Kasir, per Jam, Arus Stok, Arus Keuangan |

Semua laporan kecuali yang disebut "harian/khusus" memakai rentang `from`–`to`
(default: awal bulan berjalan sampai hari ini) dan mengabaikan transaksi `dibatalkan`.

## 4.3 Konvensi API

- Basis: `/api`, JSON, autentikasi `Authorization: Bearer <token>`.
- Uang: integer rupiah. Tanggal: `YYYY-MM-DD`. Waktu: ISO 8601.
- `limit` default 100–200, maksimum 1000 (beberapa laporan 5000).
- Error: `{ "error": "pesan bahasa Indonesia" }` dengan status 400/401/403/404/413/422/429/500.
- Endpoint laporan dan buku kas: **superadmin**. Endpoint kasir: penjualan, stok, shift
  sendiri, retur, pembelian, hutang/piutang, sync.

## 4.4 Daftar endpoint

### Publik dan sesi

| Method | Path | Keterangan |
|---|---|---|
| GET | `/api/health` | Denyut server, tanpa database |
| POST | `/api/login` | Login (rate limited per IP + username) |
| POST | `/api/logout` | Cabut token |
| GET | `/api/me` | Profil dari token |

### Master

| Method | Path | Peran |
|---|---|---|
| GET/POST/PUT/DELETE | `/api/categories`, `/api/categories/:id` | superadmin (GET semua) |
| GET/POST/PUT/DELETE | `/api/units`, `/api/units/:id` | superadmin (GET semua) |
| GET | `/api/customers` | semua |
| POST/PUT/DELETE | `/api/customers`, `/api/customers/:id` | superadmin |
| GET | `/api/products` | semua (harga modal disaring untuk kasir) |
| POST/PUT/DELETE | `/api/products`, `/api/products/:id` | superadmin |
| PATCH | `/api/products/:id/pengaturan` | superadmin (satuan hitung, izin minus) |
| GET/POST/PUT/DELETE | `/api/users`, `/api/users/:id` | superadmin (PUT diri sendiri boleh) |
| GET | `/api/settings` | semua |
| PUT | `/api/settings` | superadmin |

### Stok

| Method | Path | Keterangan |
|---|---|---|
| GET | `/api/stock` | Daftar stok + display + satuan hitung |
| GET | `/api/stock/movements` | Riwayat pergerakan |
| POST | `/api/stock/in` | Stok masuk satu baris |
| POST | `/api/stock/in/bulk` | Stok masuk massal + alias (satu transaksi) |
| GET | `/api/product-aliases` | Alias OCR → produk |
| GET | `/api/stock-opnames` | Stok sistem + opname terakhir |
| POST | `/api/stock-opnames` | Simpan hitung fisik (superadmin) |

### Penjualan

| Method | Path | Keterangan |
|---|---|---|
| POST | `/api/sales` | Simpan penjualan, idempoten lewat `uuid` |
| GET | `/api/sales` | Daftar transaksi + filter |
| GET | `/api/sales/by-uuid/:uuid` | Detail untuk struk offline |
| GET | `/api/sales/:id` | Detail transaksi |
| DELETE | `/api/sales/:id` | Hapus permanen (superadmin) |
| POST | `/api/sales/purge` | Hapus massal per rentang (superadmin) |

### Pembelian, retur, hutang

| Method | Path | Keterangan |
|---|---|---|
| GET | `/api/purchases`, `/api/purchases/:id` | Daftar/detail |
| POST | `/api/purchases` | Catat barang masuk supplier |
| DELETE | `/api/purchases/:id` | Hapus + balik stok (superadmin) |
| GET/POST | `/api/returns` | Daftar/catat retur |
| DELETE | `/api/returns/:id` | Batalkan retur (superadmin) |
| GET | `/api/debts`, `/api/debts/pelanggan` | Daftar bon / saldo per pelanggan |
| POST | `/api/debts` | Catat hutang/piutang |
| GET/POST | `/api/debts/:id/bayar` | Riwayat / catat cicilan |
| PUT/DELETE | `/api/debts/:id` | Koreksi/hapus (superadmin) |

### Kas dan shift

| Method | Path | Keterangan |
|---|---|---|
| GET | `/api/cash-flows`, `/api/cash-flows/summary` | Buku kas + saldo (superadmin) |
| POST/PUT/DELETE | `/api/cash-flows`, `/api/cash-flows/:id` | Kas manual (superadmin) |
| GET | `/api/shifts/aktif` | Shift terbuka milik user |
| POST | `/api/shifts/buka` | Buka kas |
| POST | `/api/shifts/tutup` | Tutup kas + hitung selisih |
| POST | `/api/shifts/pengeluaran` | Kas keluar selama shift |
| DELETE | `/api/shifts/pengeluaran/:id` | Batalkan kas keluar manual |
| GET | `/api/shifts/:id` | Detail shift (sendiri / superadmin) |
| GET | `/api/shifts` | Riwayat semua shift (superadmin) |

### Sinkronisasi

| Method | Path | Keterangan |
|---|---|---|
| GET | `/api/sync/pull` | Kategori, satuan, produk, pengaturan, stok |

### Laporan dan dashboard

| Method | Path | Keterangan |
|---|---|---|
| GET | `/api/reports/omzet` | Hari/bulan/tahun |
| GET | `/api/reports/daily` | Satu hari |
| GET | `/api/reports/sales` | Omzet harian |
| GET | `/api/reports/profit` | Laba kotor harian |
| GET | `/api/reports/price-changes` | Harga yang diubah |
| GET | `/api/reports/umum` | Ringkasan lengkap |
| GET | `/api/reports/transactions` | Baris per item |
| GET | `/api/reports/cash-flow` | Arus kas + kategori |
| GET | `/api/reports/cash-flow.csv` | Unduhan arus kas |
| GET | `/api/reports/sales-by-category` | Per kategori |
| GET | `/api/reports/purchases` | Per supplier/produk |
| GET | `/api/reports/modal` | Nilai modal |
| GET | `/api/reports/debts` | Hutang/piutang + ringkasan |
| GET | `/api/reports/profit-loss` | Laba rugi sederhana |
| GET | `/api/reports/returns` | Retur |
| GET | `/api/reports/stock-flow` | Arus stok |
| GET | `/api/reports/stock-flow.csv` | Unduhan arus stok |
| GET | `/api/reports/per-kasir` | Rekap kasir/shift |
| GET | `/api/reports/per-kasir.csv` | Unduhan per kasir |
| GET | `/api/reports/per-jam` | Rekap per jam |
| GET | `/api/reports/per-jam.csv` | Unduhan per jam |
| GET | `/api/reports/dashboard` | Semua kartu dashboard |
| GET | `/api/reports/purchase-suggestions` | Saran pembelian |
| GET | `/api/reports/purchase-suggestions.csv` | Unduhan saran |

### Audit

| Method | Path | Keterangan |
|---|---|---|
| GET | `/api/audit-logs` | Filter tanggal/aksi/entitas/cari (superadmin) |
| GET | `/api/audit-logs/aksi` | Daftar jenis aksi |

## 4.5 Aturan peran yang ditegakkan server

| Tindakan | kasir | superadmin |
|---|---|---|
| Jual, buka/tutup kas, kas keluar, stok masuk, retur, pembelian, bayar bon | ya | ya |
| Lihat stok, riwayat transaksi, struk, pelanggan | ya | ya |
| Lihat shift sendiri | ya | ya |
| Lihat shift kasir lain / semua shift | tidak (403) | ya |
| Lihat harga modal | tidak (disaring) | ya |
| Kelola produk/kategori/satuan/pengguna/pelanggan | tidak | ya |
| Buku kas manual, dashboard, laporan, audit | tidak | ya |
| Hapus transaksi/pembelian/retur, koreksi kas | tidak | ya |
| Mengubah peran sendiri | tidak | ya (kecuali menurunkan diri sendiri bila aturan melarang) |

Kasir juga dibatasi mencatat `created_at` maksimal 30 hari ke belakang dan 1 hari ke depan;
superadmin tidak dibatasi.
