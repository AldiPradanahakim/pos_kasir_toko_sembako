import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';
import Pagination, { potongHalaman } from '../components/Pagination';
import { Alert, Button, Card, Input, Kosong, Label, Stat } from '../components/ui';
import { bacaSettings } from '../db';
import { simpanTeks } from '../lib/berkas';
import { formatTanggal, formatTanggalJam, rupiah, tanggalLokal } from '../lib/format';
import { cetakHalaman } from '../lib/print';

/* Bentuk respons GET /reports/dashboard. Tipe lokal: hanya halaman ini yang memakainya. */
interface BarisHarian {
  tanggal: string;
  omzet: number;
  transaksi: number;
  laba: number;
}

interface BarisTerlaris {
  product_id: number;
  nama: string;
  qty: number;
  omzet: number;
}

interface BarisStokMenipis {
  product_id: number;
  nama: string;
  stok_base: number;
  display: string;
  izin_minus: boolean;
}

interface BarisKategori {
  kategori: string;
  omzet: number;
  laba: number;
}

interface BarisKasir {
  kasir: string;
  transaksi: number;
  omzet: number;
}

interface DataDashboard {
  hari_ini: { omzet: number; transaksi: number; laba_kotor: number };
  ringkasan: {
    omzet: number;
    transaksi: number;
    laba_kotor: number;
    pengeluaran: number;
    laba_bersih: number;
    jumlah_item: number;
  };
  harian: BarisHarian[];
  terlaris: BarisTerlaris[];
  stok_menipis: BarisStokMenipis[];
  nilai_stok: { modal: number; jual: number };
  kas: { masuk: number; keluar: number; saldo: number };
  hutang_piutang: { piutang_belum_lunas: number; utang_belum_lunas: number };
  per_kategori: BarisKategori[];
  per_kasir: BarisKasir[];
}

const angka = (n: number | null | undefined): string => Number(n || 0).toLocaleString('id-ID');

/** Satu sel CSV yang aman untuk koma, kutip, dan baris baru. */
function selCsv(nilai: unknown): string {
  const s = nilai == null ? '' : String(nilai);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * CSV dashboard berisi beberapa bagian (ringkasan + tiap tabel) dalam satu berkas,
 * memakai BOM UTF-8 dan akhir baris CRLF supaya rapi dibuka di Excel.
 */
function buatCsvDashboard(data: DataDashboard, dari: string, sampai: string, toko: string): string {
  const baris: (string | number | boolean)[][] = [];
  const kosong: string[] = [];
  baris.push([toko]);
  baris.push(['Laporan Dashboard']);
  baris.push(['Periode', dari, 's/d', sampai]);
  baris.push(['Dicetak', formatTanggalJam(new Date().toISOString())]);

  baris.push(kosong, ['RINGKASAN']);
  baris.push(['Metrik', 'Nilai']);
  baris.push(['Omzet', data.ringkasan.omzet]);
  baris.push(['Transaksi', data.ringkasan.transaksi]);
  baris.push(['Laba kotor', data.ringkasan.laba_kotor]);
  baris.push(['Pengeluaran', data.ringkasan.pengeluaran]);
  baris.push(['Laba bersih', data.ringkasan.laba_bersih]);
  baris.push(['Jumlah item', data.ringkasan.jumlah_item]);
  baris.push(['Omzet hari ini', data.hari_ini.omzet]);
  baris.push(['Transaksi hari ini', data.hari_ini.transaksi]);
  baris.push(['Laba kotor hari ini', data.hari_ini.laba_kotor]);
  baris.push(['Nilai stok modal', data.nilai_stok.modal]);
  baris.push(['Nilai stok harga jual', data.nilai_stok.jual]);
  baris.push(['Kas masuk', data.kas.masuk]);
  baris.push(['Kas keluar', data.kas.keluar]);
  baris.push(['Saldo kas', data.kas.saldo]);
  baris.push(['Piutang belum lunas', data.hutang_piutang.piutang_belum_lunas]);
  baris.push(['Utang belum lunas', data.hutang_piutang.utang_belum_lunas]);

  baris.push(kosong, ['HARIAN']);
  baris.push(['Tanggal', 'Omzet', 'Transaksi', 'Laba']);
  for (const h of data.harian) baris.push([h.tanggal, h.omzet, h.transaksi, h.laba]);

  baris.push(kosong, ['TERLARIS']);
  baris.push(['ID Produk', 'Nama', 'Qty', 'Omzet']);
  for (const r of data.terlaris) baris.push([r.product_id, r.nama, r.qty, r.omzet]);

  baris.push(kosong, ['STOK MENIPIS']);
  baris.push(['ID Produk', 'Nama', 'Stok', 'Izin Minus']);
  for (const r of data.stok_menipis) baris.push([r.product_id, r.nama, r.display, r.izin_minus ? 'Ya' : 'Tidak']);

  baris.push(kosong, ['PER KATEGORI']);
  baris.push(['Kategori', 'Omzet', 'Laba']);
  for (const r of data.per_kategori) baris.push([r.kategori, r.omzet, r.laba]);

  baris.push(kosong, ['PER KASIR']);
  baris.push(['Kasir', 'Transaksi', 'Omzet']);
  for (const r of data.per_kasir) baris.push([r.kasir, r.transaksi, r.omzet]);

  return `\uFEFF${baris.map((r) => r.map(selCsv).join(',')).join('\r\n')}\r\n`;
}

/** Hari pertama bulan berjalan — rentang awal yang paling sering dibuka pemilik. */
const awalBulan = (): string => `${tanggalLokal().slice(0, 7)}-01`;

const AKSEN: Record<string, string> = {
  teal: 'border-l-teal-700',
  accent: 'border-l-accent-500',
  ink: 'border-l-slate-400',
  red: 'border-l-red-600',
};

function Kpi({
  label,
  nilai,
  hint,
  tone = 'netral',
  aksen = 'teal',
}: {
  label: string;
  nilai: ReactNode;
  hint?: ReactNode;
  tone?: 'netral' | 'hijau' | 'merah' | 'kuning';
  aksen?: keyof typeof AKSEN;
}) {
  return (
    <Stat
      label={label}
      nilai={nilai}
      hint={hint}
      tone={tone}
      className={`border-l-[3px] ${AKSEN[aksen]}`}
    />
  );
}

interface Kolom<T> {
  judul: string;
  nilai: (r: T) => ReactNode;
  /** Kolom angka: rata kanan di tabel, supaya digit sejajar. */
  kanan?: boolean;
}

/**
 * Tabel + pencarian di memori + halaman. Empat tabel di halaman ini bisa panjang,
 * jadi semuanya diperlakukan sama: kartu di HP, tabel di layar lebar.
 */
function KartuTabel<T>({
  judul,
  kolom,
  rows,
  kunci,
  teks,
  kosong,
  kelasBaris,
  aksen,
}: {
  judul: string;
  kolom: Kolom<T>[];
  rows: T[];
  kunci: (r: T) => string | number;
  /** Bahan pencarian; dicari dari nilai yang benar-benar tampil, jadi hasilnya pasti ketemu. */
  teks: (r: T) => string;
  kosong: string;
  kelasBaris?: (r: T) => string;
  aksen?: string;
}) {
  const [kata, setKata] = useState('');
  const [halaman, setHalaman] = useState(1);
  const [perHalaman, setPerHalaman] = useState(20);

  const q = kata.trim().toLowerCase();
  const tersaring = q ? rows.filter((r) => teks(r).toLowerCase().includes(q)) : rows;
  const tampil = potongHalaman(tersaring, halaman, perHalaman);

  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <span className={`h-3.5 w-[3px] rounded-full ${aksen ?? 'bg-teal-700'}`} />
          {judul}
          <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600">
            {tersaring.length}
          </span>
        </span>
      }
    >
      {rows.length > 0 && (
        <div className="no-print mb-2.5 max-w-xs">
          <Input
            type="search"
            value={kata}
            onChange={(e) => {
              setKata(e.target.value);
              setHalaman(1);
            }}
            placeholder={`Cari di ${judul.toLowerCase()}…`}
            aria-label={`Cari di ${judul.toLowerCase()}`}
            className="py-1.5 text-xs"
          />
        </div>
      )}

      {!rows.length ? (
        <Kosong>{kosong}</Kosong>
      ) : !tampil.length ? (
        <Kosong>Tidak ada yang cocok dengan "{kata.trim()}".</Kosong>
      ) : (
        <>
          {/* HP: satu kartu per baris; tabel selebar ini hanya bisa dibaca sambil digeser. */}
          <div className="space-y-1.5 md:hidden">
            {tampil.map((r) => (
              <div
                key={kunci(r)}
                className={`min-w-0 rounded-md border border-slate-200 border-l-[3px] border-l-teal-700/70 bg-white p-2.5 ${
                  kelasBaris?.(r) ?? ''
                }`}
              >
                <p className="min-w-0 break-words text-sm font-medium text-slate-800">{kolom[0].nilai(r)}</p>
                <dl className="mt-1 space-y-0.5">
                  {kolom.slice(1).map((k) => (
                    <div key={k.judul} className="flex items-start justify-between gap-2">
                      <dt className="shrink-0 text-[11px] text-slate-600">{k.judul}</dt>
                      <dd className="min-w-0 text-right text-xs font-medium tabular-nums text-slate-800">
                        {k.nilai(r)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>

          <div className="tabel-scroll hidden md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500">
                  {kolom.map((k) => (
                    <th key={k.judul} className={`py-2 pr-3 font-semibold ${k.kanan ? 'text-right' : ''}`}>
                      {k.judul}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tampil.map((r) => (
                  <tr key={kunci(r)} className={`border-b border-slate-100 last:border-0 ${kelasBaris?.(r) ?? ''}`}>
                    {kolom.map((k, i) => (
                      <td
                        key={k.judul}
                        className={`py-2 pr-3 ${i === 0 ? 'font-medium text-slate-800' : 'text-slate-600'} ${
                          k.kanan ? 'text-right tabular-nums' : ''
                        }`}
                      >
                        {k.nilai(r)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="no-print">
            <Pagination
              total={tersaring.length}
              halaman={halaman}
              perHalaman={perHalaman}
              onHalaman={setHalaman}
              onPerHalaman={(n) => {
                setPerHalaman(n);
                setHalaman(1);
              }}
            />
          </div>
        </>
      )}
    </Card>
  );
}

/**
 * Batang CSS murni (tanpa dependency chart). Tiap batang dibaca pembaca layar sebagai
 * gambar berlabel tanggal + omzet, dan batang tertinggi selalu membawa label nilainya.
 */
function GrafikHarian({ harian }: { harian: BarisHarian[] }) {
  const maks = harian.reduce((m, h) => Math.max(m, h.omzet), 0);
  if (!maks) return <Kosong>Belum ada penjualan pada rentang ini.</Kosong>;

  return (
    <div>
      <div className="flex h-36 items-end gap-1 border-b border-slate-200">
        {harian.map((h) => {
          const persen = (h.omzet / maks) * 100;
          return (
            <div
              key={h.tanggal}
              role="img"
              aria-label={`${formatTanggal(h.tanggal)}: omzet ${rupiah(h.omzet)} dari ${h.transaksi} transaksi`}
              className="relative h-full min-w-0 flex-1"
            >
              {h.omzet === maks && (
                <span
                  className="absolute left-1/2 z-10 -translate-x-1/2 whitespace-nowrap text-[10px] font-semibold tabular-nums text-slate-700"
                  style={{ bottom: `calc(${persen}% + 4px)` }}
                >
                  {rupiah(h.omzet)}
                </span>
              )}
              <div
                className={`absolute bottom-0 w-full rounded-t-sm ${h.omzet ? 'bg-teal-700' : 'bg-slate-100'}`}
                style={{ height: `${h.omzet ? Math.max(persen, 2) : 2}%` }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex gap-1">
        {harian.map((h) => (
          <span
            key={h.tanggal}
            title={formatTanggal(h.tanggal)}
            className={`min-w-0 flex-1 truncate text-center text-[10px] tabular-nums text-slate-600 ${
              h.omzet ? '' : 'invisible md:visible'
            }`}
          >
            {h.tanggal.slice(8, 10)}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function Dashboard() {
  const [dari, setDari] = useState(awalBulan);
  const [sampai, setSampai] = useState(tanggalLokal);
  const [data, setData] = useState<DataDashboard | null>(null);
  const [memuat, setMemuat] = useState(false);
  const [error, setError] = useState('');
  const [pesan, setPesan] = useState('');
  const [galatEkspor, setGalatEkspor] = useState('');
  const setting = useLiveQuery(() => bacaSettings(), []);
  const toko = setting?.toko_nama?.trim() || 'Toko Hakim';

  const muat = useCallback(async () => {
    const q = new URLSearchParams({ from: dari, to: sampai });
    setError('');
    setPesan('');
    setGalatEkspor('');
    setMemuat(true);
    try {
      setData(await api.get<DataDashboard>(`/reports/dashboard?${q}`));
    } catch (e) {
      setData(null);
      setError(e instanceof Error ? e.message : 'Gagal memuat dashboard');
    } finally {
      setMemuat(false);
    }
  }, [dari, sampai]);

  useEffect(() => {
    void muat();
  }, [muat]);

  async function unduhCsv() {
    if (!data) return;
    setPesan('');
    setGalatEkspor('');
    const nama = `dashboard-${dari}-sd-${sampai}.csv`;
    try {
      const csv = buatCsvDashboard(data, dari, sampai, toko);
      if (await simpanTeks(nama, csv, 'text/csv;charset=utf-8')) {
        setPesan(`Berkas ${nama} disimpan/diunduh.`);
      } else {
        setGalatEkspor(`Gagal menyimpan berkas ${nama}.`);
      }
    } catch (e) {
      setGalatEkspor(e instanceof Error ? e.message : 'Gagal membuat berkas CSV dashboard.');
    }
  }

  return (
    <div className="space-y-3">
      <div className="no-print flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">Dashboard</h1>
          <p className="mt-0.5 text-xs text-slate-600">Ringkasan penjualan, stok, dan kas toko.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => void cetakHalaman()} disabled={!data || memuat}>
            Cetak / PDF
          </Button>
          <Button variant="secondary" onClick={() => void unduhCsv()} disabled={!data || memuat}>
            Unduh CSV
          </Button>
        </div>
      </div>

      <Card className="no-print">
        <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <div className="min-w-0">
            <Label>Dari tanggal</Label>
            <Input type="date" value={dari} onChange={(e) => setDari(e.target.value)} />
          </div>
          <div className="min-w-0">
            <Label>Sampai tanggal</Label>
            <Input type="date" value={sampai} onChange={(e) => setSampai(e.target.value)} />
          </div>
          <div className="col-span-2 sm:col-span-1">
            <Button className="w-full sm:w-auto" onClick={() => void muat()} disabled={memuat}>
              {memuat ? 'Memuat…' : 'Tampilkan'}
            </Button>
          </div>
        </div>
      </Card>

      {error && <Alert>{error}</Alert>}
      <div className="no-print space-y-2">
        {pesan && <Alert tone="sukses">{pesan}</Alert>}
        {galatEkspor && <Alert>{galatEkspor}</Alert>}
      </div>

      {memuat && !data && (
        <Card>
          <Kosong>Memuat ringkasan…</Kosong>
        </Card>
      )}

      {!memuat && !data && !error && (
        <Card>
          <Kosong>Pilih rentang tanggal lalu tekan Tampilkan.</Kosong>
        </Card>
      )}

      {data && (
        <div className="area-laporan space-y-3">
          <div className="hidden print:block">
            <p className="text-base font-bold">{toko}</p>
            <p className="mt-1 text-sm font-semibold">Ringkasan Dashboard</p>
            <p className="text-xs">
              Periode: {formatTanggal(dari)} s/d {formatTanggal(sampai)}
            </p>
            <p className="text-xs">Dicetak: {formatTanggalJam(new Date().toISOString())}</p>
          </div>

          <div className="grid grid-cols-2 gap-2 lg:grid-cols-3 xl:grid-cols-6">
            <Kpi label="Omzet" nilai={rupiah(data.ringkasan.omzet)} tone="hijau" aksen="teal" />
            <Kpi label="Transaksi" nilai={angka(data.ringkasan.transaksi)} aksen="ink" />
            <Kpi label="Laba kotor" nilai={rupiah(data.ringkasan.laba_kotor)} aksen="teal" />
            <Kpi
              label="Laba bersih"
              nilai={rupiah(data.ringkasan.laba_bersih)}
              tone={data.ringkasan.laba_bersih < 0 ? 'merah' : 'hijau'}
              aksen={data.ringkasan.laba_bersih < 0 ? 'red' : 'teal'}
            />
            <Kpi label="Jumlah item" nilai={angka(data.ringkasan.jumlah_item)} aksen="ink" />
            <Kpi label="Pengeluaran" nilai={rupiah(data.ringkasan.pengeluaran)} tone="kuning" aksen="accent" />
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <Card
              title={
                <span className="flex items-center gap-2">
                  <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
                  Penjualan Harian
                </span>
              }
              className="lg:col-span-2"
            >
              <GrafikHarian harian={data.harian} />
            </Card>
            <Card
              title={
                <span className="flex items-center gap-2">
                  <span className="h-3.5 w-[3px] rounded-full bg-accent-500" />
                  Hari Ini
                </span>
              }
            >
              <div className="grid grid-cols-1 gap-2">
                <Kpi label="Omzet" nilai={rupiah(data.hari_ini.omzet)} tone="hijau" aksen="teal" />
                <div className="grid grid-cols-2 gap-2">
                  <Kpi label="Transaksi" nilai={angka(data.hari_ini.transaksi)} aksen="ink" />
                  <Kpi label="Laba kotor" nilai={rupiah(data.hari_ini.laba_kotor)} aksen="teal" />
                </div>
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Card
              title={
                <span className="flex items-center gap-2">
                  <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
                  Nilai Stok
                </span>
              }
            >
              <div className="grid grid-cols-2 gap-2">
                <Kpi label="Modal" nilai={rupiah(data.nilai_stok.modal)} aksen="ink" />
                <Kpi label="Harga jual" nilai={rupiah(data.nilai_stok.jual)} tone="hijau" aksen="teal" />
              </div>
            </Card>
            <Card
              title={
                <span className="flex items-center gap-2">
                  <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
                  Kas
                </span>
              }
            >
              <div className="grid grid-cols-2 gap-2">
                <Kpi label="Masuk" nilai={rupiah(data.kas.masuk)} tone="hijau" aksen="teal" />
                <Kpi label="Keluar" nilai={rupiah(data.kas.keluar)} tone="kuning" aksen="accent" />
                <Kpi label="Saldo" nilai={rupiah(data.kas.saldo)} aksen="ink" />
              </div>
            </Card>
            <Card
              title={
                <span className="flex items-center gap-2">
                  <span className="h-3.5 w-[3px] rounded-full bg-accent-500" />
                  Hutang &amp; Piutang
                </span>
              }
            >
              <div className="grid grid-cols-2 gap-2">
                <Kpi
                  label="Piutang belum lunas"
                  nilai={rupiah(data.hutang_piutang.piutang_belum_lunas)}
                  tone="kuning"
                  aksen="accent"
                />
                <Kpi
                  label="Utang belum lunas"
                  nilai={rupiah(data.hutang_piutang.utang_belum_lunas)}
                  tone="kuning"
                  aksen="accent"
                />
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <KartuTabel
              judul="Produk Terlaris"
              rows={data.terlaris}
              kunci={(r) => r.product_id}
              teks={(r) => `${r.nama} ${r.qty} ${r.omzet}`}
              kosong="Belum ada barang terjual pada rentang ini."
              aksen="bg-accent-500"
              kolom={[
                { judul: 'Nama Barang', nilai: (r) => r.nama },
                { judul: 'Qty', nilai: (r) => angka(r.qty), kanan: true },
                { judul: 'Omzet', nilai: (r) => rupiah(r.omzet), kanan: true },
              ]}
            />

            <KartuTabel
              judul="Stok Menipis"
              rows={data.stok_menipis}
              kunci={(r) => r.product_id}
              teks={(r) => `${r.nama} ${r.display} ${r.stok_base} ${r.izin_minus ? 'boleh minus' : 'tidak boleh minus'}`}
              kosong="Tidak ada stok menipis."
              kelasBaris={(r) => (r.izin_minus ? 'bg-accent-50/60' : '')}
              aksen="bg-accent-500"
              kolom={[
                { judul: 'Nama Barang', nilai: (r) => r.nama },
                { judul: 'Stok', nilai: (r) => r.display, kanan: true },
                {
                  judul: 'Izin minus',
                  nilai: (r) =>
                    r.izin_minus ? (
                      <span className="rounded-full border border-accent-300 bg-accent-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-900">
                        Ya
                      </span>
                    ) : (
                      'Tidak'
                    ),
                },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <KartuTabel
              judul="Per Kategori"
              rows={data.per_kategori}
              kunci={(r) => r.kategori}
              teks={(r) => `${r.kategori} ${r.omzet} ${r.laba}`}
              kosong="Belum ada penjualan pada rentang ini."
              aksen="bg-teal-700"
              kolom={[
                { judul: 'Kategori', nilai: (r) => r.kategori },
                { judul: 'Omzet', nilai: (r) => rupiah(r.omzet), kanan: true },
                { judul: 'Laba', nilai: (r) => rupiah(r.laba), kanan: true },
              ]}
            />

            <KartuTabel
              judul="Per Kasir"
              rows={data.per_kasir}
              kunci={(r) => r.kasir}
              teks={(r) => `${r.kasir} ${r.transaksi} ${r.omzet}`}
              kosong="Belum ada transaksi pada rentang ini."
              aksen="bg-slate-800"
              kolom={[
                { judul: 'Kasir', nilai: (r) => r.kasir },
                { judul: 'Transaksi', nilai: (r) => angka(r.transaksi), kanan: true },
                { judul: 'Omzet', nilai: (r) => rupiah(r.omzet), kanan: true },
              ]}
            />
          </div>
        </div>
      )}
    </div>
  );
}
