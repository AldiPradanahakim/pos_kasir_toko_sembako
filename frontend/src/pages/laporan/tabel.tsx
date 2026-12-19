import { useState } from 'react';
import { Card, Input, Kosong, Stat } from '../../components/ui';
import { formatTanggal, formatTanggalJam, labelMetode, rupiah } from '../../lib/format';

/** Judul kolom bahasa Indonesia. Kolom baru dari laporan lanjutan cukup ditambah di sini. */
export const LABEL: Record<string, string> = {
  date: 'Tanggal',
  tanggal: 'Tanggal',
  from: 'Dari',
  to: 'Sampai',
  created_at: 'Waktu',
  no_struk: 'No Struk',
  nama: 'Nama',
  nama_pelanggan: 'Tuan/Nyonya',
  tipe: 'Jenis',
  tipe_arus: 'Jenis',
  kategori: 'Kategori',
  supplier: 'Supplier',
  transactions: 'Transaksi',
  transaksi: 'Transaksi',
  items_count: 'Jumlah Item',
  total: 'Total',
  total_omzet: 'Total Omzet',
  total_modal: 'Total Modal',
  total_item: 'Jumlah Item',
  total_transaksi: 'Jumlah Transaksi',
  total_laba: 'Total Laba',
  omzet: 'Omzet',
  modal: 'Modal',
  laba: 'Laba',
  laba_kotor: 'Laba Kotor',
  laba_bersih: 'Laba Bersih',
  pendapatan: 'Pendapatan',
  biaya: 'Biaya',
  masuk: 'Masuk',
  keluar: 'Keluar',
  saldo: 'Saldo',
  sisa: 'Sisa',
  dibayar: 'Dibayar',
  jumlah: 'Jumlah',
  selisih: 'Selisih',
  subtotal: 'Subtotal',
  diskon: 'Diskon',
  hutang: 'Hutang',
  piutang: 'Piutang',
  metode_bayar: 'Metode',
  by_kategori: 'Per Kategori',
  product_name: 'Produk',
  unit_name: 'Satuan',
  qty: 'Qty',
  harga: 'Harga',
  harga_normal: 'Harga Normal',
  harga_snapshot: 'Harga Jual',
  harga_modal_snapshot: 'Harga Modal',
  harga_beli: 'Harga Beli',
  harga_jual: 'Harga Jual',
  alasan_ubah_harga: 'Alasan',
  alasan: 'Alasan',
  kasir: 'Kasir',
  user_name: 'Petugas',
  status: 'Status',
  sale_id: 'ID Transaksi',
  purchase_id: 'ID Pembelian',
  stok_sistem: 'Stok Sistem',
  stok_fisik: 'Stok Fisik',
  stok_awal: 'Stok Awal',
  stok_akhir: 'Stok Akhir',
  catatan: 'Catatan',
  note: 'Catatan',
  keterangan: 'Keterangan',
  qty_masuk: 'Masuk',
  qty_keluar: 'Keluar',
  omzet_periode: 'Omzet Periode',
  modal_tersimpan: 'Modal Tersimpan',
  modal_terjual: 'Modal Terjual',
  produk_bersaldo: 'Produk Bersaldo',
  hpp: 'HPP',
  pengeluaran_operasional: 'Pengeluaran Operasional',
  pembelian_transaksi: 'Transaksi Pembelian',
  pemasukan: 'Pemasukan',
  pengeluaran: 'Pengeluaran',
  saldo_kas: 'Saldo Kas',
  saldo_awal: 'Saldo Awal',
  saldo_akhir: 'Saldo Akhir',
  total_masuk: 'Total Masuk',
  total_keluar: 'Total Keluar',
  produk_terlaris: 'Produk Terlaris',
  penjualan: 'Penjualan',
  pembelian: 'Pembelian',
  baris: 'Baris',
  qty_base: 'Qty Dasar',
  category_name: 'Kategori',
  category_id: 'ID Kategori',
  ref_id: 'ID Rujukan',
  item_id: 'ID Item',
  isi_snapshot: 'Isi Satuan',
  harga_diubah: 'Harga Diubah',
  alasan_batal: 'Alasan Batal',
  penyesuaian: 'Penyesuaian',
  pembatalan: 'Pembatalan',
  minus: 'Stok Minus',
  base_unit: 'Satuan',
  display: 'Stok',
  jam: 'Jam',
  shift_mulai: 'Shift Mulai',
  shift_selesai: 'Shift Selesai',
  jumlah_bon: 'Jumlah Bon',
  telepon: 'Telepon',
  items: 'Item Terjual',
};

/** Kolom rupiah. `(^|_)saldo` supaya `produk_bersaldo` (jumlah produk) tidak ikut diformat uang. */
const KOLOM_UANG =
  /(total|omzet|harga|jual|beli|pembelian|penjualan|laba|modal|dibayar|kembalian|masuk|keluar|(^|_)saldo|sisa|subtotal|pendapatan|biaya|hpp|pengeluaran|pembatalan|nilai|diskon|hutang|piutang|jumlah$|tunai)/;

/** Kolom hitungan (qty, selisih stok, jumlah transaksi): tampil apa adanya, bukan rupiah. */
const KOLOM_HITUNG = /^(qty|jumlah_|produk_|stok_|selisih|total_qty)|(^|_)transaksi$/;

/** Kolom yang tidak bermakna kalau dijumlahkan: harga satuan, isi satuan, persentase, dan id. */
const TIDAK_DIJUMLAH = /(^harga|^isi_|snapshot|persen|rata|_id$|^id$)/;

/** Kolom teknis yang tidak perlu dilihat staf toko. */
const KOLOM_SEMBUNYI = /(^id$|_id$|^from$|^to$)/;

export const judulKolom = (k: string) => LABEL[k] ?? k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export const tampilNilai = (k: string, v: unknown): string => {
  if (v === null || v === undefined || v === '') return '-';
  if (typeof v === 'number') {
    return !KOLOM_HITUNG.test(k) && KOLOM_UANG.test(k) ? rupiah(v) : v.toLocaleString('id-ID');
  }
  if (typeof v === 'boolean') return v ? 'Ya' : 'Tidak';
  if (k === 'metode_bayar') return labelMetode(String(v));
  if (k === 'tipe' || k === 'tipe_arus' || k === 'status') return String(v).charAt(0).toUpperCase() + String(v).slice(1);
  if (k === 'created_at' || k === 'synced_at') return formatTanggalJam(String(v));
  if (k === 'date' || k === 'tanggal') return formatTanggal(String(v));
  if (typeof v === 'object') {
    // mis. by_kategori: {Kopi: 1159000, Rokok: 0}
    return Object.entries(v as Record<string, unknown>)
      .map(([kk, vv]) => `${labelMetode(kk)}: ${typeof vv === 'number' ? rupiah(vv) : String(vv)}`)
      .join(' · ');
  }
  return String(v);
};

export type HasilLaporan = { rows: Record<string, unknown>[]; ringkas: Record<string, unknown> | null };

/**
 * Respons laporan bisa berupa array, `{rows, ...ringkasan}`, `{data, ...ringkasan}`,
 * objek ringkasan dengan beberapa daftar di dalamnya (mis. `by_supplier` + `by_product`),
 * atau objek angka murni (mis. Laporan Modal). Daftar terpanjang jadi tabel utama,
 * sisanya ikut ke ringkasan dan ditampilkan sebagai tabel kecil.
 */
export function normalisasi(data: unknown): HasilLaporan {
  if (Array.isArray(data)) return { rows: data as Record<string, unknown>[], ringkas: null };
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if (Array.isArray(obj.rows)) {
      const { rows, ...ringkas } = obj;
      return { rows: rows as Record<string, unknown>[], ringkas };
    }
    if (Array.isArray(obj.data)) {
      const { data: rows, ...ringkas } = obj;
      return { rows: rows as Record<string, unknown>[], ringkas };
    }
    const kunci = Object.keys(obj).filter((k) => Array.isArray(obj[k]));
    if (kunci.length) {
      const utama = kunci.reduce((a, b) => ((obj[b] as unknown[]).length > (obj[a] as unknown[]).length ? b : a));
      const { [utama]: rows, ...ringkas } = obj;
      return { rows: rows as Record<string, unknown>[], ringkas };
    }
    // Angka murni: tampilkan sebagai kartu ringkasan, bukan tabel satu baris.
    return { rows: [], ringkas: obj };
  }
  return { rows: [], ringkas: null };
}

/** Kolom yang muncul di tabel + nilainya untuk baris TOTAL. */
function hitung(rows: Record<string, unknown>[], sembunyi: string[]) {
  const kolom = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter(
    (k) => !KOLOM_SEMBUNYI.test(k) && !sembunyi.includes(k),
  );
  const total: Record<string, number> = {};
  for (const k of kolom) {
    if (TIDAK_DIJUMLAH.test(k)) continue;
    if (!rows.every((r) => typeof r[k] === 'number')) continue;
    const angka = rows.map((r) => r[k] as number);
    // Saldo berjalan: totalnya adalah nilai terakhir, bukan penjumlahannya.
    total[k] = /(^|_)saldo$/.test(k) ? angka[angka.length - 1] : angka.reduce((s, n) => s + n, 0);
  }
  return { kolom, total };
}

export function TabelLaporan({
  rows,
  kosong,
  sembunyi = [],
  cari,
}: {
  rows: Record<string, unknown>[];
  kosong?: string;
  /** Nama kolom yang tidak ditampilkan (mis. `total` pada laporan pembelian yang kini berbasis qty). */
  sembunyi?: string[];
  /** Teks placeholder kolom pencarian; tanpa ini tabel tampil apa adanya (mis. tabel ringkasan). */
  cari?: string;
}) {
  const [kata, setKata] = useState('');
  const q = kata.trim().toLowerCase();
  // Menyaring lewat nilai yang BENAR-BENAR tampil, jadi yang dicari pengguna pasti ketemu.
  const tampil = q
    ? rows.filter((r) => Object.keys(r).some((k) => tampilNilai(k, r[k]).toLowerCase().includes(q)))
    : rows;

  if (!rows.length) return <Kosong>{kosong ?? 'Tidak ada data pada rentang ini.'}</Kosong>;
  const { kolom, total } = hitung(tampil, sembunyi);
  const adaTotal = Object.keys(total).length > 0;

  return (
    <div className="min-w-0">
      {cari && (
        <div className="no-print mb-2.5 max-w-xs">
          <Input
            type="search"
            value={kata}
            onChange={(e) => setKata(e.target.value)}
            placeholder={cari}
            aria-label={cari}
            className="min-h-sentuh py-1.5 text-xs"
          />
        </div>
      )}
      {!tampil.length ? (
        <Kosong>Tidak ada baris yang cocok dengan pencarian "{kata.trim()}".</Kosong>
      ) : (
        <>
          {/* HP: kartu label-nilai supaya laporan berkolom banyak tidak perlu digeser. */}
          <div className="space-y-1.5 md:hidden print:hidden">
            {tampil.map((r, i) => (
              <div
                key={i}
                className="min-w-0 rounded-md border border-slate-200 border-l-[3px] border-l-teal-700/70 bg-white p-2.5"
              >
                {kolom.map((k, j) => (
                  <div
                    key={k}
                    className={`flex items-start justify-between gap-3 ${
                      j === 0 ? 'mb-1 border-b border-slate-100 pb-1' : 'py-0.5'
                    }`}
                  >
                    {j === 0 ? (
                      <span className="min-w-0 break-words text-sm font-semibold text-slate-800">
                        {tampilNilai(k, r[k])}
                      </span>
                    ) : (
                      <>
                        <span className="shrink-0 text-[11px] text-slate-600">{judulKolom(k)}</span>
                        <span className="min-w-0 break-words text-right text-[11px] font-medium tabular-nums text-slate-800">
                          {tampilNilai(k, r[k])}
                        </span>
                      </>
                    )}
                  </div>
                ))}
              </div>
            ))}
            {adaTotal && (
              <div className="space-y-1 rounded-md border border-slate-200 border-l-[3px] border-l-accent-500 bg-slate-50 p-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">Total</p>
                {kolom
                  .filter((k) => k in total)
                  .map((k) => (
                    <div key={k} className="flex items-start justify-between gap-3 text-[11px]">
                      <span className="text-slate-600">{judulKolom(k)}</span>
                      <span className="font-bold tabular-nums text-slate-900">{tampilNilai(k, total[k])}</span>
                    </div>
                  ))}
              </div>
            )}
          </div>

          <div className="tabel-scroll hidden print:block md:block">
            <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500 print:bg-transparent">
                {kolom.map((k) => (
                  <th key={k} className="sticky top-0 z-10 whitespace-nowrap bg-white py-2.5 pr-3 font-semibold print:bg-transparent">
                    {judulKolom(k)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tampil.map((r, i) => (
                <tr key={i} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                  {kolom.map((k) => (
                    <td key={k} className="whitespace-nowrap py-2.5 pr-3 tabular-nums text-slate-700">
                      {tampilNilai(k, r[k])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50 font-bold text-slate-900 print:bg-transparent">
                {kolom.map((k, i) => (
                  <td key={k} className="whitespace-nowrap py-2.5 pr-3 tabular-nums">
                    {i === 0
                      ? // Kolom pertama tetap menampilkan nilainya kalau bisa dijumlahkan (mis. tabel per kategori).
                        k in total
                        ? `TOTAL · ${tampilNilai(k, total[k])}`
                        : 'TOTAL'
                      : k in total
                        ? tampilNilai(k, total[k])
                        : !adaTotal && i === kolom.length - 1
                          ? `${tampil.length} baris`
                          : ''}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
          </div>
        </>
      )}
    </div>
  );
}

const toneStat = (k: string, n: number): 'netral' | 'hijau' | 'kuning' => {
  if (k === 'masuk' || k === 'pendapatan' || k === 'laba' || k === 'laba_kotor' || k === 'laba_bersih') {
    return n < 0 ? 'kuning' : 'hijau';
  }
  if (k === 'keluar' || k === 'biaya' || k === 'saldo' || k === 'sisa' || k === 'hutang' || k === 'piutang') {
    return 'kuning';
  }
  return 'netral';
};

/**
 * Ringkasan di atas tabel: angka/teks jadi kartu Stat, daftar dan objek bersarang
 * (mis. `by_kategori`, `metode_bayar`) jadi tabel kecil.
 */
export function Ringkasan({
  ringkas,
  sembunyi = [],
}: {
  ringkas: Record<string, unknown>;
  /** Nama kolom/angka yang tidak ditampilkan (lihat `TabelLaporan`). */
  sembunyi?: string[];
}) {
  const isi = Object.entries(ringkas).filter(
    ([k, v]) =>
      !KOLOM_SEMBUNYI.test(k) && !sembunyi.includes(k) && v !== null && v !== undefined && v !== '',
  );
  const skalar = isi.filter(([, v]) => typeof v === 'number' || typeof v === 'string') as [string, number | string][];
  const daftar = isi.filter(([, v]) => Array.isArray(v) && (v as unknown[]).length > 0) as [
    string,
    Record<string, unknown>[],
  ][];
  const objek = isi.filter(
    ([, v]) => typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length > 0,
  ) as [string, Record<string, unknown>][];
  if (!skalar.length && !daftar.length && !objek.length) return null;

  return (
    <>
      {skalar.length > 0 && (
        <Card
          className="print:border-slate-300 print:shadow-none"
          title={
            <span className="flex items-center gap-2">
              <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
              Ringkasan
            </span>
          }
        >
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-4">
            {skalar.map(([k, v]) => (
              <Stat
                key={k}
                label={judulKolom(k)}
                nilai={tampilNilai(k, v)}
                tone={typeof v === 'number' ? toneStat(k, v) : 'netral'}
                className="border-l-[3px] print:border-slate-300 print:bg-white print:shadow-none"
              />
            ))}
          </div>
        </Card>
      )}
      {[...objek.map(([k, o]) => [k, [o]] as [string, Record<string, unknown>[]]), ...daftar].map(([k, v]) => (
        <Card
          key={k}
          className="print:border-slate-300 print:shadow-none"
          title={
            <span className="flex items-center gap-2">
              <span className="h-3.5 w-[3px] rounded-full bg-accent-500" />
              {judulKolom(k)}
            </span>
          }
        >
          <TabelLaporan rows={v} sembunyi={sembunyi} />
        </Card>
      ))}
    </>
  );
}
