import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Alert, Button, Card, Input, Kosong, Label, Modal, Select } from '../components/ui';
import { bacaSettings, db } from '../db';
import { simpanTeks } from '../lib/berkas';
import { formatTanggal, formatTanggalJam, labelMetode, rupiah, tanggalLokal } from '../lib/format';
import { cetakHalaman } from '../lib/print';
import { useAuth } from '../store';
import { ulangiPenjualanDitolak } from '../sync';
import type { Sale } from '../types';

/** Baris daftar penjualan membawa `items_count` dari API lokal (opsional di tipe Sale). */
type SaleRiwayat = Sale & { items_count?: number };

function selCsv(nilai: unknown): string {
  const s = nilai == null ? '' : String(nilai);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV transaksi yang sedang tampil (sudah mengikuti filter tanggal, status, dan pencarian). */
function buatCsvRiwayat(rows: Sale[], toko: string, periode: string, status: string, cari: string): string {
  const baris: (string | number)[][] = [];
  baris.push([toko]);
  baris.push(['Riwayat Transaksi']);
  baris.push(['Periode', periode]);
  baris.push(['Status', status || 'Semua status']);
  baris.push(['Pencarian', cari.trim() || '-']);
  baris.push(['Dicetak', formatTanggalJam(new Date().toISOString())]);
  baris.push([]);
  baris.push([
    'No Struk',
    'Tanggal',
    'Kasir',
    'Pelanggan',
    'Metode',
    'Total',
    'Dibayar',
    'Kembalian',
    'Status',
    'Jumlah Item',
  ]);
  for (const s of rows) {
    const jumlahItem = (s as SaleRiwayat).items_count ?? (s.items ? s.items.length : '');
    baris.push([
      s.no_struk ?? s.uuid,
      formatTanggalJam(s.created_at),
      s.user_name ?? s.user?.name ?? '-',
      s.nama_pelanggan ?? s.customer_nama ?? '',
      labelMetode(s.metode_bayar),
      s.total,
      s.dibayar,
      s.kembalian,
      s.status === 'dibatalkan' ? 'Dibatalkan' : 'Selesai',
      jumlahItem,
    ]);
  }
  return `\uFEFF${baris.map((r) => r.map(selCsv).join(',')).join('\r\n')}\r\n`;
}

/**
 * Transaksi yang sudah tercetak/dibayar bersifat FINAL: tidak ada tombol "Batalkan Transaksi".
 * Satu-satunya jalan mengoreksi adalah "Hapus Permanen" (khusus superadmin), dan itu
 * membuang barisnya dari riwayat. Warna merah dipakai hanya untuk tindakan merusak itu.
 */
const LABEL_STATUS: Record<string, string> = {
  '': 'Semua status',
  selesai: 'Selesai',
  dibatalkan: 'Dibatalkan',
};

export default function Riwayat() {
  const user = useAuth((s) => s.user);
  const navigate = useNavigate();
  const superadmin = user?.role === 'superadmin';

  const [dari, setDari] = useState(tanggalLokal());
  const [sampai, setSampai] = useState(tanggalLokal());
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Sale[]>([]);
  const [memuat, setMemuat] = useState(false);
  const [error, setError] = useState('');
  const [sukses, setSukses] = useState('');
  const [detail, setDetail] = useState<Sale | null>(null);
  const [hapus, setHapus] = useState<Sale | null>(null);
  const [purge, setPurge] = useState(false);
  const [mengirim, setMengirim] = useState<string | null>(null);
  const [pesanEkspor, setPesanEkspor] = useState('');
  const [galatEkspor, setGalatEkspor] = useState('');

  const pending = useLiveQuery(() => db.pendingSales.orderBy('created_at').toArray(), [], []);
  const setting = useLiveQuery(() => bacaSettings(), []);
  const toko = setting?.toko_nama?.trim() || 'Toko Hakim';

  /**
   * Kirim ulang penjualan yang ditolak server. Hasilnya dibaca ulang dari Dexie, bukan dari
   * nilai kembalian: drainQueue bisa berhenti karena jaringan sebelum sempat mengubah status.
   */
  async function kirimUlang(uuid: string) {
    setError('');
    setSukses('');
    setMengirim(uuid);
    try {
      await ulangiPenjualanDitolak(uuid);
      const sisa = await db.pendingSales.get(uuid);
      if (!sisa) setSukses('Transaksi berhasil disinkronkan.');
      else if (sisa.status === 'gagal') setError(`Masih ditolak: ${sisa.error ?? 'alasan tidak tercatat'}`);
      else setSukses('Dikirim ulang. Menunggu sinkron, cek lagi sebentar.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal mengirim ulang');
    } finally {
      setMengirim(null);
    }
  }

  /**
   * Penyaring langsung atas baris yang SUDAH dimuat: mengetik tidak menunggu tombol
   * "Tampilkan" dan ikut mencari nama kasir, yang tidak dicari server.
   */
  const tampil = useMemo(() => {
    const kata = q.trim().toLowerCase();
    if (!kata) return rows;
    return rows.filter((s) =>
      [s.no_struk, s.uuid, s.nama_pelanggan, s.user_name, labelMetode(s.metode_bayar), s.status].some((t) =>
        (t ?? '').toLowerCase().includes(kata),
      ),
    );
  }, [rows, q]);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (dari) p.set('from', dari);
    if (sampai) p.set('to', sampai);
    if (status) p.set('status', status);
    if (q.trim()) p.set('q', q.trim());
    p.set('limit', '200');
    return p.toString();
  }, [dari, sampai, status, q]);

  async function muat() {
    setError('');
    setMemuat(true);
    try {
      const data = await api.get<Sale[] | { data: Sale[] }>(`/sales?${query}`);
      setRows(Array.isArray(data) ? data : (data.data ?? []));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat riwayat');
    } finally {
      setMemuat(false);
    }
  }

  async function bukaDetail(id: number) {
    setError('');
    try {
      setDetail(await api.get<Sale>(`/sales/${id}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat detail');
    }
  }

  async function unduhCsv() {
    if (!tampil.length) return;
    setPesanEkspor('');
    setGalatEkspor('');
    const nama = `riwayat-${dari || 'semua'}-sd-${sampai || 'semua'}.csv`;
    const periode = `${dari ? formatTanggal(dari) : 'awal'} s/d ${sampai ? formatTanggal(sampai) : 'akhir'}`;
    try {
      const csv = buatCsvRiwayat(tampil, toko, periode, status, q);
      if (await simpanTeks(nama, csv, 'text/csv;charset=utf-8')) {
        setPesanEkspor(`Berkas ${nama} disimpan/diunduh.`);
      } else {
        setGalatEkspor(`Gagal menyimpan berkas ${nama}.`);
      }
    } catch (e) {
      setGalatEkspor(e instanceof Error ? e.message : 'Gagal membuat berkas CSV riwayat.');
    }
  }

  return (
    <div className="space-y-3">
      <div className="no-print flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">Riwayat Transaksi</h1>
          <p className="mt-0.5 text-xs text-slate-600">Cari struk, cetak ulang, dan periksa transaksi yang tertunda.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => void cetakHalaman()} disabled={!tampil.length}>
            Cetak / PDF
          </Button>
          <Button variant="secondary" onClick={() => void unduhCsv()} disabled={!tampil.length}>
            Unduh CSV
          </Button>
        </div>
      </div>

      <div className="no-print space-y-2">
        {sukses && <Alert tone="sukses">{sukses}</Alert>}
        {error && <Alert>{error}</Alert>}
        {pesanEkspor && <Alert tone="sukses">{pesanEkspor}</Alert>}
        {galatEkspor && <Alert>{galatEkspor}</Alert>}
      </div>

      {pending.length > 0 && (
        <Card
          className="no-print"
          title={
            <span className="flex items-center gap-2">
              <span className="h-3.5 w-[3px] rounded-full bg-accent-500" />
              Menunggu sinkron
              <span className="rounded-full border border-accent-300 bg-accent-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-900">
                {pending.length}
              </span>
            </span>
          }
        >
          {/* HP: kartu per transaksi tertunda. */}
          <ul className="space-y-1.5 md:hidden">
            {pending.map((p) => (
              <li
                key={p.uuid}
                className="min-w-0 rounded-md border border-slate-200 border-l-[3px] border-l-accent-500 bg-white p-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 break-all font-mono text-xs">OFF-{p.uuid.slice(0, 8)}</span>
                </div>
                <p className="mt-1 text-xs text-slate-500">{formatTanggalJam(p.created_at)}</p>
                {p.status === 'gagal' ? (
                  <div className="mt-1">
                    <span className="rounded-full border border-accent-300 bg-accent-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-900">
                      gagal sinkron
                    </span>
                    <p className="mt-1 break-words text-[11px] text-slate-700">{p.error ?? 'Alasan tidak tercatat'}</p>
                  </div>
                ) : (
                  <span className="mt-1 inline-block rounded-full border border-accent-300 bg-accent-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-900">
                    menunggu sinkron
                  </span>
                )}
                <div className="mt-2 flex flex-wrap justify-end gap-1">
                  <Link to={`/kasir/struk/${p.uuid}`}>
                    <Button variant="ghost" ukuran="sm">
                      Struk
                    </Button>
                  </Link>
                  {p.status === 'gagal' && (
                    <Button
                      variant="secondary"
                      ukuran="sm"
                      disabled={mengirim === p.uuid}
                      onClick={() => void kirimUlang(p.uuid)}
                    >
                      {mengirim === p.uuid ? 'Mengirim…' : 'Kirim Ulang'}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>

          <div className="tabel-scroll hidden md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs uppercase text-slate-500">
                  <th className="py-2">Nomor sementara</th>
                  <th className="py-2">Waktu</th>
                  <th className="py-2">Status</th>
                  <th className="py-2 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {pending.map((p) => (
                  <tr key={p.uuid} className="border-b border-slate-50">
                    <td className="py-2 font-mono text-xs">OFF-{p.uuid.slice(0, 8)}</td>
                    <td className="py-2">{formatTanggalJam(p.created_at)}</td>
                    <td className="py-2">
                      {p.status === 'gagal' ? (
                        <div>
                          <span className="rounded-full border border-accent-300 bg-accent-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-900">
                            gagal sinkron
                          </span>
                          <p className="mt-1 max-w-xs break-words text-[11px] text-slate-700">
                            {p.error ?? 'Alasan tidak tercatat'}
                          </p>
                        </div>
                      ) : (
                        <span className="rounded-full border border-accent-300 bg-accent-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-900">
                          menunggu sinkron
                        </span>
                      )}
                    </td>
                    <td className="py-2 text-right">
                      <div className="flex flex-wrap justify-end gap-1">
                        <Link to={`/kasir/struk/${p.uuid}`}>
                          <Button variant="ghost">Struk</Button>
                        </Link>
                        {p.status === 'gagal' && (
                          <Button
                            variant="secondary"
                            disabled={mengirim === p.uuid}
                            onClick={() => void kirimUlang(p.uuid)}
                          >
                            {mengirim === p.uuid ? 'Mengirim…' : 'Kirim Ulang'}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pending.some((p) => p.status === 'gagal') && (
            <p className="mt-2.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 text-[11px] leading-4 text-slate-600">
              Transaksi tetap tercatat dan struknya sudah diserahkan ke pembeli. Perbaiki penyebabnya
              (mis. stok barang habis), lalu tekan <strong>Kirim Ulang</strong>.
            </p>
          )}
        </Card>
      )}

      <Card
        className="no-print"
        title={
          <span className="flex items-center gap-2">
            <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
            Filter
          </span>
        }
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
          <div className="min-w-0">
            <Label>Dari tanggal</Label>
            <Input type="date" value={dari} onChange={(e) => setDari(e.target.value)} />
          </div>
          <div className="min-w-0">
            <Label>Sampai tanggal</Label>
            <Input type="date" value={sampai} onChange={(e) => setSampai(e.target.value)} />
          </div>
          <div className="min-w-0">
            <Label>Status</Label>
            <Select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Semua</option>
              <option value="selesai">Selesai</option>
              <option value="dibatalkan">Dibatalkan</option>
            </Select>
          </div>
          <div className="col-span-2 min-w-0 sm:col-span-1">
            <Label>Cari no struk / pelanggan / kasir</Label>
            <Input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="INV-…"
              aria-label="Cari transaksi"
              className="text-xs"
            />
          </div>
          <div className="col-span-2 flex items-end lg:col-span-1">
            <Button className="w-full" onClick={muat} disabled={memuat}>
              {memuat ? 'Memuat…' : 'Tampilkan'}
            </Button>
          </div>
        </div>
      </Card>

      <div className="area-laporan space-y-3">
        <div className="hidden print:block">
          <p className="text-base font-bold">{toko}</p>
          <p className="mt-1 text-sm font-semibold">Riwayat Transaksi</p>
          <p className="text-xs">
            Periode: {dari ? formatTanggal(dari) : 'awal'} s/d {sampai ? formatTanggal(sampai) : 'akhir'}
            {status ? ` · Status: ${LABEL_STATUS[status] ?? status}` : ''}
            {q.trim() ? ` · Pencarian: ${q.trim()}` : ''}
          </p>
          <p className="text-xs">Dicetak: {formatTanggalJam(new Date().toISOString())}</p>
        </div>

        <Card
          padat
          title={
            <span className="flex items-center gap-2">
              <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
              Transaksi
              <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600">
                {tampil.length}
              </span>
            </span>
          }
          actions={
            superadmin ? (
              <Button variant="danger" ukuran="sm" className="no-print" onClick={() => setPurge(true)}>
                Hapus Riwayat per Tanggal
              </Button>
            ) : undefined
          }
        >
        {/* HP: kartu satu kolom. Tabel lebar hanya muncul dari md ke atas. */}
        <ul className="space-y-1.5 p-2.5 md:hidden print:hidden">
          {tampil.map((s) => (
            <li
              key={s.id}
              className={`min-w-0 rounded-md border border-slate-200 border-l-[3px] bg-white p-2.5 ${
                s.status === 'dibatalkan' ? 'border-l-red-400' : 'border-l-teal-700/70'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-all font-mono text-xs">{s.no_struk ?? s.uuid.slice(0, 8)}</span>
                <PilStatus status={s.status} />
              </div>
              <p className="mt-1 text-xs text-slate-500">{formatTanggalJam(s.created_at)}</p>
              <p className="text-xs text-slate-500">Kasir: {s.user_name ?? '-'}</p>
              <p className="mt-1 text-lg font-bold tabular-nums text-slate-900">{rupiah(s.total)}</p>
              <AksiTransaksi
                sale={s}
                superadmin={superadmin}
                tumpuk
                onDetail={bukaDetail}
                onCetak={(uuid) => navigate(`/kasir/struk/${uuid}`)}
                onHapus={setHapus}
              />
            </li>
          ))}
        </ul>

        <div className="tabel-scroll hidden md:block print:block">
          <table className="min-w-[860px] w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/60 text-left text-[11px] uppercase tracking-wide text-slate-500">
                <th className="py-2">No struk</th>
                <th className="py-2">Waktu</th>
                <th className="py-2">Kasir</th>
                <th className="py-2">Metode</th>
                <th className="py-2 text-right">Total</th>
                <th className="py-2">Status</th>
                <th className="py-2 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {tampil.map((s) => (
                <tr key={s.id} className="border-b border-slate-50">
                  <td className="py-2 font-mono text-xs">{s.no_struk ?? s.uuid.slice(0, 8)}</td>
                  <td className="whitespace-nowrap py-2">{formatTanggalJam(s.created_at)}</td>
                  <td className="py-2">{s.user_name ?? '-'}</td>
                  <td className="py-2">{labelMetode(s.metode_bayar)}</td>
                  <td className="py-2 text-right font-semibold tabular-nums text-slate-900">{rupiah(s.total)}</td>
                  <td className="py-2">
                    <PilStatus status={s.status} />
                  </td>
                  <td className="py-2">
                    <AksiTransaksi
                      sale={s}
                      superadmin={superadmin}
                      tumpuk={false}
                      onDetail={bukaDetail}
                      onCetak={(uuid) => navigate(`/kasir/struk/${uuid}`)}
                      onHapus={setHapus}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <Kosong>Belum ada transaksi pada rentang ini.</Kosong>}
        {!!rows.length && !tampil.length && (
          <Kosong>Tidak ada transaksi yang cocok dengan pencarian "{q.trim()}".</Kosong>
        )}
        </Card>
      </div>

      <Modal
        open={!!detail}
        title={`Detail ${detail?.no_struk ?? ''}`}
        onClose={() => setDetail(null)}
        width="max-w-2xl"
        tinggiPenuh
      >
        {detail && (
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-1 gap-2 text-xs text-slate-600 sm:grid-cols-2">
              <p>Waktu: {formatTanggalJam(detail.created_at)}</p>
              <p>Kasir: {detail.user_name ?? detail.user?.name ?? '-'}</p>
              <p>Metode: {labelMetode(detail.metode_bayar)}</p>
              <p>Status: {detail.status}</p>
              {detail.nama_pelanggan && <p>Tuan/Nyonya: {detail.nama_pelanggan}</p>}
              {detail.status === 'dibatalkan' && <p className="sm:col-span-2">Alasan batal: {detail.alasan_batal}</p>}
            </div>
            {/* HP: kartu per item supaya kolom harga tidak berdesakan. */}
            <ul className="space-y-2 md:hidden">
              {(detail.items ?? []).map((it, i) => (
                <li key={i} className="min-w-0 rounded-md border border-slate-200 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 break-words text-sm font-medium">
                      {it.product_name ?? `#${it.product_id}`}
                    </p>
                    <p className="shrink-0 text-sm font-semibold">{rupiah(it.subtotal)}</p>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {it.qty} {it.unit_name} × {rupiah(it.harga_snapshot)}
                  </p>
                  {it.alasan_ubah_harga && (
                    <p className="mt-1 break-words text-xs text-slate-600">
                      Alasan ubah harga: {it.alasan_ubah_harga}
                    </p>
                  )}
                </li>
              ))}
            </ul>

            <div className="tabel-scroll hidden md:block">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-xs uppercase text-slate-500">
                    <th className="py-2">Item</th>
                    <th className="py-2">Satuan</th>
                    <th className="py-2 text-right">Qty</th>
                    <th className="py-2 text-right">Harga</th>
                    <th className="py-2 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  {(detail.items ?? []).map((it, i) => (
                    <tr key={i} className="border-b border-slate-50">
                      <td className="py-2">
                        {it.product_name ?? `#${it.product_id}`}
                        {it.alasan_ubah_harga && (
                          <span className="block text-xs text-slate-600">Alasan ubah harga: {it.alasan_ubah_harga}</span>
                        )}
                      </td>
                      <td className="py-2">{it.unit_name}</td>
                      <td className="py-2 text-right">{it.qty}</td>
                      <td className="py-2 text-right">{rupiah(it.harga_snapshot)}</td>
                      <td className="py-2 text-right">{rupiah(it.subtotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-end justify-end gap-x-6 gap-y-1 border-t border-slate-100 pt-2">
              <span className="text-xs text-slate-600">
                Total <b className="ml-1 text-base font-bold tabular-nums text-slate-900">{rupiah(detail.total)}</b>
              </span>
              <span className="text-xs text-slate-600">
                Dibayar <b className="ml-1 tabular-nums text-slate-900">{rupiah(detail.dibayar)}</b>
              </span>
              <span className="text-xs text-slate-600">
                Kembalian <b className="ml-1 tabular-nums text-slate-900">{rupiah(detail.kembalian)}</b>
              </span>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!hapus} title="Hapus Transaksi Permanen" onClose={() => setHapus(null)}>
        {hapus && (
          <FormHapus
            sale={hapus}
            onSelesai={(pesan) => {
              setHapus(null);
              if (!pesan) return; // sekadar menutup modal, tidak perlu memuat ulang
              setSukses(pesan);
              void muat();
            }}
          />
        )}
      </Modal>

      <Modal open={purge} title="Hapus Riwayat per Rentang Tanggal" onClose={() => setPurge(false)} tinggiPenuh>
        <FormPurge
          awalDari={dari}
          awalSampai={sampai}
          onSelesai={() => {
            setSukses('');
            void muat();
          }}
        />
      </Modal>
    </div>
  );
}

function PilStatus({ status }: { status: string }) {
  const batal = status === 'dibatalkan';
  return (
    <span
      className={`whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
        batal ? 'border-red-200 bg-red-50 text-red-800' : 'border-teal-200 bg-teal-50 text-teal-800'
      }`}
    >
      {batal ? 'Dibatalkan' : 'Selesai'}
    </span>
  );
}

function AksiTransaksi({
  sale,
  superadmin,
  tumpuk,
  onDetail,
  onCetak,
  onHapus,
}: {
  sale: Sale;
  superadmin: boolean;
  /** true = tombol ditumpuk penuh selebar kartu (tampilan HP). */
  tumpuk: boolean;
  onDetail: (id: number) => void;
  onCetak: (uuid: string) => void;
  onHapus: (sale: Sale) => void;
}) {
  const ukuran = tumpuk ? 'md' : 'sm';
  const lebar = tumpuk ? 'w-full' : '!min-h-[34px] !px-2 !text-xs';
  return (
    <div className={tumpuk ? 'no-print mt-2 grid grid-cols-2 gap-1.5' : 'no-print flex justify-end gap-1'}>
      <Button variant="ghost" ukuran={ukuran} className={lebar} onClick={() => onDetail(sale.id)}>
        Detail
      </Button>
      <Button variant="ghost" ukuran={ukuran} className={lebar} onClick={() => onCetak(sale.uuid)}>
        Cetak ulang
      </Button>
      {superadmin && (
        <Button
          variant="danger"
          ukuran={ukuran}
          className={tumpuk ? 'col-span-2 w-full' : '!min-h-[34px] !px-2 !text-xs'}
          onClick={() => onHapus(sale)}
        >
          Hapus Permanen
        </Button>
      )}
    </div>
  );
}

function FormHapus({ sale, onSelesai }: { sale: Sale; onSelesai: (pesan: string) => void }) {
  const [setuju, setSetuju] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const nomor = sale.no_struk ?? sale.uuid;

  async function hapus() {
    setError('');
    setLoading(true);
    try {
      // Backend mengembalikan stok transaksi 'selesai', nyatakan itu apa adanya di teks konfirmasi.
      await api.del(`/sales/${sale.id}?restore_stock=true`);
      onSelesai(`Transaksi ${nomor} sebesar ${rupiah(sale.total)} dihapus permanen dari riwayat.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus transaksi');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      <Alert>
        <span className="block font-semibold">Transaksi ini dihapus permanen dari riwayat.</span>
        No struk <b>{nomor}</b> sebesar <b>{rupiah(sale.total)}</b> hilang dan tidak bisa dikembalikan.
        <span className="mt-1 block">
          Stok transaksi ini DIKEMBALIKAN ke produk. Transaksi yang sudah tercetak tidak bisa
          dibatalkan — "Hapus" membuang barisnya dari riwayat dan mengembalikan stoknya.
        </span>
      </Alert>

      <label className="flex min-h-sentuh cursor-pointer items-center gap-3 rounded-md border border-slate-200 p-3">
        <input
          type="checkbox"
          className="h-6 w-6 shrink-0"
          checked={setuju}
          onChange={(e) => setSetuju(e.target.checked)}
        />
        <span className="text-sm">
          Saya mengerti transaksi <b>{nomor}</b> dihapus permanen dari riwayat.
        </span>
      </label>

      {error && <Alert>{error}</Alert>}

      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={() => onSelesai('')} disabled={loading}>
          Jangan hapus
        </Button>
        <Button variant="danger" onClick={hapus} disabled={!setuju || loading}>
          {loading ? 'Menghapus…' : 'Hapus Permanen'}
        </Button>
      </div>
    </div>
  );
}

function FormPurge({
  awalDari,
  awalSampai,
  onSelesai,
}: {
  awalDari: string;
  awalSampai: string;
  onSelesai: () => void;
}) {
  const [dari, setDari] = useState(awalDari);
  const [sampai, setSampai] = useState(awalSampai);
  const [status, setStatus] = useState('');
  const [restore, setRestore] = useState(false);
  const [setuju, setSetuju] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [dihapus, setDihapus] = useState<number | null>(null);

  const rentangValid = !!dari && !!sampai && dari <= sampai;
  const labelStatus = LABEL_STATUS[status] ?? status;

  // Ubah pilihan apa pun = batal centang, supaya yang dicentang benar-benar rentang terakhir.
  function ubah(fn: () => void) {
    setSetuju(false);
    setDihapus(null);
    fn();
  }

  async function jalankan() {
    setError('');
    setLoading(true);
    try {
      const res = await api.post<{ deleted?: number }>('/sales/purge', {
        from: dari,
        to: sampai,
        ...(status ? { status } : {}),
        restore_stock: restore,
      });
      setDihapus(res?.deleted ?? 0);
      setSetuju(false);
      onSelesai();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus riwayat');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      <Alert>
        <span className="block font-semibold">Riwayat yang dihapus tidak bisa dikembalikan.</span>
        Transaksi dengan tanggal <b>{dari || '(belum diisi)'}</b> sampai <b>{sampai || '(belum diisi)'}</b>, status{' '}
        <b>{labelStatus}</b>, akan dihapus permanen. Stok{' '}
        <b>{restore ? 'transaksi selesai dikembalikan ke produk' : 'TIDAK dikembalikan'}</b>.
      </Alert>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <Label>Dari tanggal</Label>
          <Input type="date" value={dari} onChange={(e) => ubah(() => setDari(e.target.value))} />
        </div>
        <div>
          <Label>Sampai tanggal</Label>
          <Input type="date" value={sampai} onChange={(e) => ubah(() => setSampai(e.target.value))} />
        </div>
        <div>
          <Label>Status yang dihapus</Label>
          <Select value={status} onChange={(e) => ubah(() => setStatus(e.target.value))}>
            <option value="">Semua status</option>
            <option value="selesai">Selesai</option>
            <option value="dibatalkan">Dibatalkan</option>
          </Select>
        </div>
      </div>

      <label className="flex min-h-sentuh cursor-pointer items-center gap-3 rounded-md border border-slate-200 p-3">
        <input
          type="checkbox"
          className="h-6 w-6 shrink-0"
          checked={restore}
          onChange={(e) => ubah(() => setRestore(e.target.checked))}
        />
        <span className="text-sm">
          Kembalikan stok transaksi berstatus selesai yang dihapus. Transaksi yang sudah dibatalkan tidak dikembalikan
          lagi karena stoknya sudah masuk saat dibatalkan.
        </span>
      </label>

      <label className="flex min-h-sentuh cursor-pointer items-center gap-3 rounded-md border border-accent-300 bg-accent-50 p-3">
        <input
          type="checkbox"
          className="h-6 w-6 shrink-0"
          checked={setuju}
          onChange={(e) => setSetuju(e.target.checked)}
        />
        <span className="text-sm text-slate-900">
          Saya mengerti seluruh riwayat transaksi <b>{dari || '…'}</b> s/d <b>{sampai || '…'}</b> ({labelStatus}) dihapus
          permanen.
        </span>
      </label>

      {dihapus !== null && (
        <Alert tone="sukses">
          {dihapus > 0
            ? `${dihapus} transaksi pada rentang ${dari} s/d ${sampai} berhasil dihapus permanen.`
            : 'Tidak ada transaksi yang cocok pada rentang dan status tersebut.'}
        </Alert>
      )}

      {error && <Alert>{error}</Alert>}

      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onSelesai} disabled={loading}>
          Tutup
        </Button>
        <Button variant="danger" onClick={jalankan} disabled={!setuju || !rentangValid || loading}>
          {loading ? 'Menghapus…' : 'Hapus Riwayat Permanen'}
        </Button>
      </div>
    </div>
  );
}
