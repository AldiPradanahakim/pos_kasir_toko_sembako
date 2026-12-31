# 01 — Gambaran Umum

## 1.1 Apa aplikasi ini

POS Toko Hakim adalah aplikasi **kasir (point of sale)** untuk toko grosir sembako campuran:
rokok, minuman, dan sembako. Aplikasi menggantikan pencatatan tulis tangan:

- kasir mencari barang, mengatur jumlah/satuan, menerima uang tunai, dan mencetak struk;
- stok berkurang otomatis dari setiap penjualan dan bertambah dari pembelian/stok masuk;
- pemilik toko melihat laporan harian, laba kotor, arus kas, stok menipis, dan saran pembelian.

Fokusnya **kasir + stok + laporan dasar**, bukan akuntansi penuh (tidak ada jurnal umum,
neraca, atau pajak).

## 1.2 Siapa penggunanya

| Peran | Halaman awal | Boleh melakukan |
|---|---|---|
| `kasir` | `/kasir` | Jual barang, buka/tutup kas, kas keluar, cetak/ulang struk, lihat stok, stok masuk, retur penjualan/pembelian, catat & lunasi hutang/piutang, catat pembelian supplier, Scan Nota |
| `superadmin` | `/kasir` (Dashboard tetap lewat menu) | Semua di atas, ditambah: master produk/kategori/satuan/pelanggan/pengguna, laporan & dashboard, buku kas manual, riwayat kas semua kasir, hapus transaksi/pembelian/retur, audit log, pengaturan toko |

Pembatasan **ditegakkan di server**, bukan hanya disembunyikan di UI. Contoh: kasir yang
menembak `GET /api/shifts/:id` milik kasir lain mendapat `403`; harga modal tidak pernah
dikirim ke perangkat kasir.

## 1.3 Fitur utama

### Penjualan (kasir)

- Cari produk dengan mengetik nama/kategori; hasil muncul di bawah kotak cari.
- Satu ketukan pada satuan (pcs/renceng/pack/dus) langsung memasukkan barang ke keranjang.
- Qty diubah langsung dengan tombol **− / +**; mengetuk nama/qty membuka pop up ubah
  qty/harga atau hapus baris.
- Harga boleh diubah kasir, **wajib disertai alasan**; perubahan tercatat dan masuk laporan.
- Nama pelanggan opsional (hanya huruf), dipakai untuk bon/piutang.
- **Bon:** bayar sebagian (DP), sisanya menjadi piutang pelanggan.
- **Scan Nota:** foto/daftar belanja pelanggan dibaca OCR di perangkat, lalu dicocokkan ke
  produk; kasir wajib memeriksa dan mencentang sebelum masuk keranjang.
- Pembayaran tunai: hitung kembalian otomatis; struk dicetak 58 mm lewat `window.print()`.

### Kas / shift

- Kasir membuka kas dengan **modal awal**, menutupnya dengan **uang fisik yang dihitung**.
- Laporan tutup kas langsung tampil: modal, uang seharusnya, uang fisik, selisih, omzet,
  dan rincian uang yang dipakai selama shift.
- **Kas Keluar** selama shift (beli barang, bayar ongkos) wajib menyebut keterangan dan
  langsung mengurangi "seharusnya di laci".
- Retur penjualan dan pelunasan piutang yang dilakukan kasir ikut menempel ke shift.
- Satu kasir hanya boleh punya satu shift terbuka (dijamin indeks unik di database).

### Stok

- Stok disimpan sebagai **buku besar pergerakan** (`stock_movements`), bukan satu kolom
  angka yang ditimpa. Stok kini = jumlah seluruh pergerakan.
- Konversi satuan otomatis: jual 2 dus isi 40 → keluar 80 pcs dari stok dasar.
- Tampilan stok ramah dibaca: `132 pcs` dengan dus isi 40 tampil `3 dus 12 pcs`.
- Superadmin memilih **satuan hitung** per produk (mis. dus untuk rokok).
- Penjualan yang membuat stok minus **ditolak** kecuali superadmin menyalakan
  **izin minus** untuk produk itu.
- Stok opname: hitung fisik, selisih otomatis menjadi penyesuaian stok.
- Stok masuk massal dari foto struk supplier (Scan Struk) + pembelajaran alias OCR.

### Keuangan

- Buku kas otomatis dari penjualan, pembelian, retur, pelunasan, dan kas keluar shift.
- Buku kas manual (listrik, gaji, setoran) khusus superadmin.
- Hutang (ke supplier) dan piutang (bon pelanggan) dengan cicilan dan status lunas.
- Retur penjualan (uang keluar, stok masuk) dan retur pembelian (uang masuk, stok keluar).

### Laporan (superadmin)

Omzet hari/bulan/tahun, penjualan harian, laba kotor, laba rugi sederhana, penjualan per
kategori, per kasir, per jam, produk terlaris, arus kas, arus stok, nilai stok/modal,
hutang-piutang, retur, perubahan harga, dan rekap tutup kas. Beberapa laporan bisa diunduh
sebagai CSV (aman dibuka di Excel).

### Dashboard

Ringkasan hari ini dan periode, grafik harian, 10 produk terlaris, stok minus/menipis,
nilai stok, kas, hutang-piutang, per kategori, per kasir, serta **saran pembelian** yang
bisa diunduh CSV untuk dibawa ke supplier.

## 1.4 Alur kerja utama

```
Buka kas (modal awal)
        │
        ▼
Cari barang / Scan Nota ──► keranjang ──► bayar tunai / bon
        │                                   │
        │                                   ├─► struk tercetak
        │                                   ├─► stok berkurang (stock_movements)
        │                                   ├─► kas masuk (cash_flows)
        │                                   └─► bon? piutang pelanggan (debts)
        ▼
Tutup kas (uang fisik) ──► selisih = uang fisik − (modal + masuk − keluar)
```

Alur offline:

```
Simpan transaksi ──► IndexedDB (pendingSales + receipts + stok lokal berkurang)
        │
        ▼ (online)
Kirim satu per satu ──► server idempoten (uuid) ──► nomor struk server
        │
        ├─ ditolak 400/422 ──► status "gagal" + alasan, bisa Kirim Ulang
        └─ gangguan jaringan ──► berhenti, sisa antrean dicoba lagi
```

## 1.5 Prinsip yang mengikat

1. **Uang integer rupiah.** Tidak ada `float` untuk uang; pembulatan hanya di tampilan.
2. **Stok integer dalam base unit.** Konversi memakai `isi` satuan, bukan harga.
3. **Snapshot.** Baris transaksi menyimpan `isi_snapshot`, `harga_snapshot`,
   `harga_modal_snapshot`; mengubah master tidak mengubah sejarah.
4. **Idempoten.** UUID dibuat perangkat; kirim ulang tidak menggandakan transaksi.
5. **Server penjaga terakhir.** UI boleh memperingatkan, tetapi aturan stok/peran/uang
   diputuskan ulang di server dalam transaksi database.
6. **Jejak audit.** Perubahan harga, produk, pengguna, hapus transaksi, koreksi kas, dan
   tutup kas dicatat di `audit_logs` (tidak bisa diubah lewat aplikasi).
7. **Tunai saja.** `metode_bayar` dikunci `'tunai'` oleh constraint database.

## 1.6 Batasan yang perlu diketahui

- Bukan akuntansi penuh: laba rugi bersifat sederhana (omzet − HPP − biaya operasional).
- Tutup kas membutuhkan koneksi (rekap "seharusnya di laci" dihitung server).
- Belum ada 2FA; belum ada alur persetujuan untuk retur/kas keluar oleh kasir.
- Kasir memegang perangkat dapat mencatat retur dan kas keluar; semuanya terlihat di
  laporan, tutup kas, dan audit, tetapi tidak menunggu persetujuan superadmin.
- OCR adalah alat bantu: hasilnya **wajib diperiksa kasir**; harga selalu dari master,
  bukan dari nota.
