# Panduan Website POS Toko Hakim

Dokumentasi teknis dan fungsional aplikasi kasir **POS Toko Hakim** — grosir sembako,
rokok, dan minuman. Ditulis dari kode yang benar-benar berjalan, bukan dari rencana.

Versi dokumen: 1.0 · 1 Desember 2026

---

## Apa isi folder ini

| Berkas | Isi | Cocok dibaca oleh |
|---|---|---|
| `01-gambaran-umum.md` | Aplikasi ini apa, siapa penggunanya, fitur utama, alur kerja | Pemilik toko, orang baru |
| `02-arsitektur-dan-stack.md` | Teknologi, struktur folder, alur request, mode dev/produksi, PWA | Developer |
| `03-algoritma.md` | **Semua algoritma inti**: stok, nomor struk, idempotensi, sync offline, OCR, saran pembelian, rekonsiliasi kas, laporan | Developer, reviewer |
| `04-fitur-halaman-dan-api.md` | Daftar halaman, peran, fungsi, dan seluruh endpoint API | Developer, QA |
| `05-model-data.md` | 22 tabel, relasi, invariant, snapshot, aturan hapus | Developer, DBA |
| `06-offline-keamanan-operasional.md` | Cara kerja offline, keamanan berlapis, perintah, troubleshooting | Operator, developer |

PDF gabungan: **`Panduan-Website-POS-Toko-Hakim.pdf`** (isi sama, siap cetak/bagikan).

---

## Ringkasan satu menit

- **Apa:** aplikasi kasir (POS) untuk toko grosir sembako. Menggantikan catatan tulis:
  jual → stok berkurang otomatis → laporan harian sampai laba kotor.
- **Pengguna:** `kasir` (melayani penjualan) dan `superadmin` (semua + laporan + koreksi).
- **Stack:** React 18 + TypeScript + Vite + Tailwind (frontend), Express 5 + PostgreSQL
  (backend), Dexie/IndexedDB + service worker (offline/PWA), Tesseract.js (OCR lokal).
- **Satu alamat produksi:** backend menyajikan API **dan** hasil build frontend di
  `http://localhost:3000`.
- **Offline-first:** transaksi disimpan di perangkat dulu, dikirim ke server saat online;
  idempoten lewat UUID sehingga tidak pernah tercatat dua kali.
- **Uang:** selalu integer rupiah. **Stok:** selalu integer dalam `base_unit` produk.
- **Pembayaran:** tunai saja (tidak ada QRIS/transfer).

---

## Peta cepat: mau tahu apa, baca di mana

| Pertanyaan | Jawaban ada di |
|---|---|
| Bagaimana stok dihitung dan dikonversi antar satuan? | `03-algoritma.md` §3.1–3.2 |
| Kenapa nomor struk tidak pernah bolong? | `03-algoritma.md` §3.3 |
| Bagaimana transaksi offline tidak menjadi ganda? | `03-algoritma.md` §3.4, §3.6 |
| Bagaimana foto nota bisa menjadi daftar barang? | `03-algoritma.md` §3.7 |
| Dari mana angka "saran pembelian" berasal? | `03-algoritma.md` §3.8 |
| Bagaimana selisih kas dihitung saat tutup kas? | `03-algoritma.md` §3.9 |
| Halaman apa saja yang ada dan untuk peran apa? | `04-fitur-halaman-dan-api.md` |
| Tabel dan relasinya bagaimana? | `05-model-data.md` |
| Bagaimana keamanan login, token, dan peran dijaga? | `06-offline-keamanan-operasional.md` |
| Perintah menjalankan, migrasi, reset, backup? | `06-offline-keamanan-operasional.md` |

---

## Cara membaca untuk pembaca baru

1. Baca `01-gambaran-umum.md` sampai paham alur jual → stok → laporan.
2. Baca `02-arsitektur-dan-stack.md` untuk tahu kode ada di folder mana.
3. Saat menyentuh logika bisnis, buka `03-algoritma.md` — setiap algoritma menyebut
   berkas sumbernya.
4. Sebelum mengubah skema, baca `05-model-data.md` bagian invariant.
