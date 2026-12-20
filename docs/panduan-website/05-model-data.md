# 05 — Model Data

Skema dibangun oleh 10 migrasi berurutan di `backend/migrations/`. Total **22 tabel
aplikasi** + `_migrations`. Uang selalu integer rupiah; stok selalu integer `base_unit`.

## 5.1 Peta tabel

```
users ──┬─< tokens
        ├─< sales >── customers
        ├─< shifts
        ├─< cash_flows
        └─< audit_logs

categories ──< products ──┬─< product_units >── units
                          ├─< sale_items
                          ├─< purchase_items
                          ├─< stock_movements
                          ├─< stock_opnames
                          ├─< returns
                          └─< product_aliases

sales ──< sale_items
      └─< debts >── debt_payments
              └── customers

purchases ──< purchase_items

struk_counters_tahun   (counter nomor struk per tahun)
settings               (key-value identitas toko)
```

## 5.2 Kelompok tabel

### Master

| Tabel | Kolom penting | Aturan |
|---|---|---|
| `users` | `name`, `username`, `password`, `role`, `is_active`, `must_change_password` | `role` hanya `kasir`/`superadmin`; username unik tanpa beda huruf besar/kecil |
| `categories` | `name`, `is_active` | `name` unik |
| `units` | `name`, `inisial`, `is_active` | `inisial` opsional, unik tanpa beda huruf besar/kecil (untuk OCR) |
| `products` | `name`, `category_id`, `base_unit`, `barcode`, `base_unit_id`, `izin_minus` | `base_unit` hanya `pcs`/`gram`; barcode unik bila diisi |
| `product_units` | `product_id`, `unit_id`, `isi`, `harga_jual`, `harga_modal`, `barcode` | unik `(product_id, unit_id)`; `isi > 0`; harga ≥ 0 |
| `customers` | `nama`, `telepon`, `catatan`, `is_active` | unik `lower(nama)` agar "Bu Ani" = "BU ANI" |
| `settings` | `key`, `value` | key-value: `toko_nama`, `alamat`, `telepon` |

### Transaksi penjualan

| Tabel | Kolom penting | Aturan |
|---|---|---|
| `sales` | `uuid`, `no_struk`, `user_id`, `total`, `dibayar`, `kembalian`, `status`, `created_at`, `synced_at`, `nama_pelanggan`, `customer_id`, `shift_id` | `uuid` dan `no_struk` unik; `metode_bayar` hanya `tunai`; status `selesai`/`dibatalkan` |
| `sale_items` | `sale_id`, `product_id`, `unit_id`, `unit_name`, `qty`, `isi_snapshot`, `harga_snapshot`, `harga_modal_snapshot`, `harga_diubah`, `alasan_ubah_harga` | `ON DELETE CASCADE` dari `sales`; snapshot membekukan isi/harga |

### Stok

| Tabel | Kolom penting | Aturan |
|---|---|---|
| `stock_movements` | `product_id`, `type`, `qty_base`, `reference_type`, `reference_id`, `note`, `user_id`, `created_at` | `type`: `masuk`, `keluar`, `penyesuaian`, `pembatalan` |
| `stock_opnames` | `product_id`, `stok_sistem`, `stok_fisik`, `selisih`, `catatan` | selisih = fisik − sistem; selisih ≠ 0 membuat movement penyesuaian |

### Pembelian

| Tabel | Kolom penting | Aturan |
|---|---|---|
| `purchases` | `tanggal`, `supplier`, `total`, `note`, `void` | `total` selalu 0 untuk pembelian baru (tanpa harga) |
| `purchase_items` | `purchase_id`, `product_id`, `unit_id`, `qty`, `isi_snapshot`, `harga_beli`, `subtotal` | harga beli/subtotal NULL untuk pembelian baru; `ON DELETE CASCADE` |

### Kas, hutang, retur

| Tabel | Kolom penting | Aturan |
|---|---|---|
| `cash_flows` | `tanggal`, `tipe`, `kategori`, `jumlah`, `keterangan`, `ref_type`, `ref_id`, `user_id`, `shift_id` | `tipe`: masuk/keluar; `jumlah > 0`; baris otomatis punya `ref_type` |
| `shifts` | `user_id`, `dibuka_pada`, `modal_awal`, `ditutup_pada`, `uang_fisik`, `selisih`, `catatan` | satu shift terbuka per user (indeks unik parsial) |
| `debts` | `tipe`, `pihak`, `jumlah`, `dibayar`, `jatuh_tempo`, `status`, `customer_id`, `sale_id` | tipe utang/piutang; status belum/lunas; `sale_id` cascade |
| `debt_payments` | `debt_id`, `jumlah`, `catatan`, `user_id` | satu baris per cicilan; cascade dari `debts` |
| `returns` | `tipe`, `ref_id`, `product_id`, `unit_id`, `qty`, `jumlah`, `alasan` | tipe penjualan/pembelian; alasan wajib |

### Pendukung

| Tabel | Fungsi |
|---|---|
| `struk_counters_tahun` | `tahun` (PK) + `last`; penomoran atomic per tahun |
| `product_aliases` | `alias` unik → `product_id`; hasil koreksi OCR |
| `tokens` | `token_hash` unik, `user_id`, `expires_at`; hanya hash yang disimpan |
| `audit_logs` | `aksi`, `entitas`, `entitas_id`, `detail` (jsonb), `ip`; read-only lewat aplikasi |
| `_migrations` | nama berkas migrasi yang sudah diterapkan |

## 5.3 Relasi dan aturan hapus

| Relasi | Perilaku hapus |
|---|---|
| `sales` → `sale_items` | CASCADE: item ikut hilang |
| `sales` → `debts.sale_id` | CASCADE: bon ikut hilang bila transaksi dihapus |
| `debts` → `debt_payments` | CASCADE |
| `purchases` → `purchase_items` | CASCADE |
| `products` → `product_units`, `product_aliases` | CASCADE |
| `users` → `tokens` | CASCADE |
| `users` → `audit_logs.user_id` | SET NULL (nama tetap disimpan di `user_name`) |
| `products` → `sale_items`, `stock_movements`, `purchase_items` | RESTRICT: produk yang sudah dipakai tidak bisa dihapus keras |

Penghapusan transaksi tidak menghapus riwayat nomor: `struk_counters_tahun` tidak pernah
diturunkan, sehingga nomor yang sudah keluar tidak dipakai ulang.

## 5.4 Invariant yang dijaga database

1. `sales.uuid` unik → idempotensi sync.
2. `sales.no_struk` unik → tidak ada dua struk bernomor sama.
3. `shifts` unik parsial `(user_id) WHERE ditutup_pada IS NULL` → satu kas terbuka per kasir.
4. `users` unik pada `lower(username)` → "Aldi" dan "aldi" bukan dua akun.
5. `customers` unik pada `lower(nama)` → bon menumpuk ke satu pelanggan.
6. `units` unik pada `lower(inisial)` → "p" tidak berarti pack dan pcs sekaligus.
7. `product_units` unik `(product_id, unit_id)` → satu satuan satu harga per produk.
8. `CHECK` uang dan stok: `total >= 0`, `dibayar >= 0`, `qty > 0`, `isi > 0`,
   `jumlah > 0` (kas), `stok_fisik >= 0`, `modal_awal >= 0`.
9. `sales.metode_bayar = 'tunai'` → tidak ada QRIS/transfer.
10. `products.base_unit IN ('pcs','gram')` → satuan dasar terkunci.

## 5.5 Strategi snapshot

| Tabel | Field snapshot | Tujuan |
|---|---|---|
| `sale_items` | `unit_name`, `isi_snapshot`, `harga_snapshot`, `harga_modal_snapshot` | Laba dan struk tetap benar walau master berubah/dihapus |
| `purchase_items` | `unit_name`, `isi_snapshot` | Konversi stok tetap benar walau satuan diubah |
| `debts` | `pihak`, `jumlah`, `sale_id` | Tagihan tidak berubah saat nama pelanggan diedit |
| `audit_logs` | `detail` jsonb | Nilai sebelum/sesudah tersimpan tanpa kolom baru |

Snapshot **tidak** disinkronkan ulang. Mengubah harga produk hari ini tidak mengubah
laporan kemarin.

## 5.6 Indeks penting

| Indeks | Dipakai untuk |
|---|---|
| `sales_created_idx (created_at DESC)` | Riwayat & laporan harian |
| `sales_status_idx` | Filter status |
| `sale_items_sale_idx` | Detail transaksi & laporan |
| `stock_movements_product_idx`, `stock_movements_created_idx` | Stok & arus stok |
| `cash_flows_tanggal_idx`, `cash_flows_shift_idx` | Buku kas & tutup kas |
| `tokens_user_idx` | Cabut sesi per akun |
| `debts_customer_idx`, `debts_sale_idx` | Bon per pelanggan / per transaksi |
| `audit_logs_created_idx`, `audit_logs_entitas_idx` | Halaman audit |
| `users_username_lower_idx` | Login tanpa beda huruf besar/kecil |
| `shifts_satu_terbuka` | Cegah dua kas terbuka |

## 5.7 Data awal (seed)

`npm run seed` mengisi:

- akun `superadmin` dengan password acak 20 karakter yang dicetak **sekali**;
- 10 satuan bawaan beserta inisial (`pc`, `r`, `p`, `d`, `sl`, `b`, `kr`, `kg`, …);
- nama toko "Toko Hakim".

`npm run seed` idempotent: data yang sudah ada tidak ditimpa. `npm run reset:data`
mengosongkan data transaksi dan master (kecuali superadmin) tanpa menghapus skema;
perintah itu menolak database yang namanya tidak berakhiran `_test` kecuali diberi `--force`.

## 5.8 Zona waktu dan tipe waktu

- Kolom waktu memakai `timestamptz` (dengan zona).
- Tanggal bisnis dihitung `(created_at AT TIME ZONE 'Asia/Jakarta')::date`.
- `tanggal` pada `cash_flows`/`purchases` bertipe `date` dan diisi lewat `jakartaDate()`.
- Driver `pg` mengubah `bigint` (OID 20) menjadi `number`; aman karena id/count/sum jauh
  di bawah `2^53`.
