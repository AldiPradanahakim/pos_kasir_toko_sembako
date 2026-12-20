import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { Alert, Button, Card, Input, Kosong, Label, Stat, Tabs } from '../components/ui';
import { bacaSettings } from '../db';
import { formatTanggal, formatTanggalJam, rupiah, tanggalLokal } from '../lib/format';
import { cetakHalaman } from '../lib/print';
import { useOmzet } from '../lib/useOmzet';
import { useAuth } from '../store';
import { entriDari, ENTRI, type EntriLaporan } from './laporan/daftar';
import StokOpname from './laporan/StokOpname';
import { normalisasi, Ringkasan, TabelLaporan, type HasilLaporan } from './laporan/tabel';

const ITEM_TAB = ENTRI.map((e) => ({ id: e.slug, label: e.judul }));

const AKSEN_JENIS: Record<string, string> = {
  rentang: 'border-l-teal-700',
  harian: 'border-l-accent-500',
  khusus: 'border-l-slate-400',
  unduh: 'border-l-slate-300',
};

const LATAR_JENIS: Record<string, string> = {
  rentang: 'bg-teal-50 text-teal-800',
  harian: 'bg-accent-50 text-slate-900',
  khusus: 'bg-slate-100 text-slate-700',
  unduh: 'bg-slate-100 text-slate-700',
};

/** Dua huruf awal judul laporan, mis. "Laporan Umum" → "UM". */
function inisial(judul: string): string {
  const kata = judul
    .split(/\s+/)
    .filter((k) => !/^(laporan|data|export)$/i.test(k));
  const dasar = kata.length ? kata : judul.split(/\s+/);
  if (dasar.length === 1) return dasar[0].slice(0, 2).toUpperCase();
  return dasar
    .slice(0, 2)
    .map((k) => k[0])
    .join('')
    .toUpperCase();
}

/**
 * Omset hari/bulan/tahun: hanya untuk superadmin (`/reports/omzet` menolak kasir).
 * Halaman ini sendiri sudah superadmin-saja, pengecekan peran di sini hanya jaring
 * pengaman supaya kasir tidak pernah memicu permintaan yang ditolak.
 */
function KartuOmset() {
  const omzet = useOmzet();
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Stat
          label="Omset Hari Ini"
          nilai={rupiah(omzet.data?.hari_ini?.total ?? 0)}
          hint={`${omzet.data?.hari_ini?.transaksi ?? 0} transaksi`}
          tone="hijau"
          className="border-l-[3px] border-l-teal-700"
        />
        <Stat
          label="Omset Bulan Ini"
          nilai={rupiah(omzet.data?.bulan_ini?.total ?? 0)}
          hint={`${omzet.data?.bulan_ini?.transaksi ?? 0} transaksi`}
          className="border-l-[3px] border-l-slate-800"
        />
        <Stat
          label="Omset Tahun Ini"
          nilai={rupiah(omzet.data?.tahun_ini?.total ?? 0)}
          hint={`${omzet.data?.tahun_ini?.transaksi ?? 0} transaksi`}
          className="border-l-[3px] border-l-accent-600"
        />
      </div>
      {omzet.error && !omzet.data && <Alert tone="info">Omset belum tersedia: {omzet.error}</Alert>}
      {omzet.dariCache && omzet.data && (
        <p className="text-[11px] font-medium text-slate-600">Menampilkan angka omset tersimpan terakhir.</p>
      )}
    </div>
  );
}

/** Daftar seluruh laporan: kartu beraksen per laporan supaya mudah dipindai di HP. */
function DaftarLaporan() {
  const superadmin = useAuth((s) => s.user?.role) === 'superadmin';
  const laporan = ENTRI.filter((e) => e.jenis !== 'unduh');
  const unduhan = ENTRI.filter((e) => e.jenis === 'unduh');

  const kartu = (e: EntriLaporan) => (
    <Link
      key={e.slug}
      to={`/laporan/${e.slug}`}
      className={`group flex min-h-sentuh items-center gap-2.5 rounded-lg border border-slate-200 border-l-[3px] bg-white px-2.5 py-2.5 shadow-kartu transition hover:border-slate-300 hover:bg-teal-50/30 active:bg-teal-50/60 ${
        AKSEN_JENIS[e.jenis] ?? 'border-l-teal-700'
      }`}
    >
      <span
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[11px] font-bold tracking-tight ${
          LATAR_JENIS[e.jenis] ?? 'bg-teal-50 text-teal-800'
        }`}
        aria-hidden
      >
        {e.jenis === 'unduh' ? 'CSV' : inisial(e.judul)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-slate-800 group-hover:text-teal-900">
          {e.judul}
        </span>
        <span className="mt-0.5 block text-[11px] leading-4 text-slate-500">{e.ket}</span>
      </span>
      <span aria-hidden className="shrink-0 text-base text-slate-300 group-hover:text-teal-600">
        ›
      </span>
    </Link>
  );

  return (
    <div className="space-y-3">
      <div className="min-w-0">
        <h1 className="text-lg font-semibold tracking-tight text-slate-900">Laporan</h1>
        <p className="mt-0.5 text-xs text-slate-600">Pilih laporan penjualan, keuangan, stok, atau berkas CSV.</p>
      </div>

      {superadmin && <KartuOmset />}

      <section className="space-y-2">
        <div className="flex items-center gap-2">
          <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
          <h2 className="text-sm font-semibold text-slate-800">Laporan Toko</h2>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">{laporan.map(kartu)}</div>
      </section>

      <section className="space-y-2">
        <div className="flex items-center gap-2">
          <span className="h-3.5 w-[3px] rounded-full bg-slate-400" />
          <h2 className="text-sm font-semibold text-slate-800">Unduhan CSV</h2>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{unduhan.map(kartu)}</div>
      </section>
    </div>
  );
}

/** Kop laporan saat dicetak: hanya tampil di media cetak (bukan di layar). */
function KepalaCetak({
  entri,
  periode,
  toko,
  alamat,
}: {
  entri: EntriLaporan;
  periode: string;
  toko: string;
  alamat: string;
}) {
  return (
    <div className="mb-3 hidden print:block">
      <p className="text-base font-bold">{toko}</p>
      {alamat && <p className="text-xs">{alamat}</p>}
      <p className="mt-1 text-sm font-semibold">{entri.judul}</p>
      <p className="text-xs">Periode: {periode}</p>
      <p className="text-xs">Dicetak: {formatTanggalJam(new Date().toISOString())}</p>
    </div>
  );
}

function DetailLaporan({ entri }: { entri: EntriLaporan }) {
  const navigate = useNavigate();
  const superadmin = useAuth((s) => s.user?.role) === 'superadmin';
  const setting = useLiveQuery(() => bacaSettings(), []);
  const [dari, setDari] = useState(tanggalLokal());
  const [sampai, setSampai] = useState(tanggalLokal());
  const [tanggal, setTanggal] = useState(tanggalLokal());
  const [hasil, setHasil] = useState<HasilLaporan | null>(null);
  const [memuat, setMemuat] = useState(false);
  const [error, setError] = useState('');
  const [pesan, setPesan] = useState('');

  const { slug, jenis } = entri;
  const sembunyi = entri.kolomSembunyi ?? [];
  // Rentang tanggal yang dicetak di kop laporan (harian cuma satu tanggal).
  const periode = jenis === 'harian' ? formatTanggal(tanggal) : `${formatTanggal(dari)} s/d ${formatTanggal(sampai)}`;
  // Entri unduhan CSV bukan laporan bertabel: tidak ada isi untuk dicetak.
  const bisaCetak = superadmin && jenis !== 'unduh';
  // Objek ringkasan yang punya field daftar (walau kosong) berarti laporannya berbasis daftar,
  // jadi baris kosong tetap perlu pesan "tidak ada data", beda dengan laporan angka murni.
  const ringkasPunyaDaftar = !!hasil?.ringkas && Object.values(hasil.ringkas).some(Array.isArray);
  const tampilTabel = !error && (!hasil || hasil.ringkas === null || hasil.rows.length > 0 || ringkasPunyaDaftar);

  const muat = useCallback(async () => {
    if (!entri.path) return;
    setError('');
    setPesan('');
    setMemuat(true);
    try {
      setHasil(normalisasi(await api.get<unknown>(entri.path({ dari, sampai, tanggal }))));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat laporan');
      setHasil(null);
    } finally {
      setMemuat(false);
    }
  }, [entri, dari, sampai, tanggal]);

  // Ganti laporan = buang hasil lama, lalu tarik otomatis. Ubah tanggal tetap lewat tombol Tampilkan.
  useEffect(() => {
    setHasil(null);
    setError('');
    setPesan('');
    if (entri.path && entri.jenis !== 'unduh') void muat();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  async function unduh() {
    if (!entri.path || !entri.berkas) return;
    setError('');
    setPesan('');
    setMemuat(true);
    try {
      await api.unduh(entri.path({ dari, sampai, tanggal }), entri.berkas);
      setPesan(`Berkas ${entri.berkas} disimpan/diunduh.`);
    } catch (e) {
      // api.unduh melempar isi respons mentah, ambil pesan error JSON-nya kalau ada.
      const teks = e instanceof Error ? e.message : '';
      let teksPesan = teks || 'Gagal mengunduh berkas';
      try {
        const json = JSON.parse(teks) as { error?: unknown };
        if (json?.error) teksPesan = String(json.error);
      } catch {
        /* bukan JSON: pakai teks apa adanya */
      }
      setError(teksPesan);
    } finally {
      setMemuat(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <Link
          to="/laporan"
          className="inline-flex min-h-sentuh items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <span aria-hidden>←</span> Daftar laporan
        </Link>
        {bisaCetak && (
          <Button variant="secondary" ukuran="md" onClick={() => void cetakHalaman()}>
            Cetak / PDF
          </Button>
        )}
      </div>

      <div className="no-print">
        <Tabs items={ITEM_TAB} nilai={slug} onChange={(id) => navigate(`/laporan/${id}`)} />
      </div>

      <div className="no-print min-w-0">
        <h1 className="text-lg font-semibold tracking-tight text-slate-900">{entri.judul}</h1>
        <p className="mt-0.5 text-xs text-slate-600">{entri.ket}</p>
      </div>

      {error && <Alert>{error}</Alert>}
      {pesan && <Alert tone="sukses">{pesan}</Alert>}

      {jenis !== 'khusus' && (
        <div className="no-print">
          <Card
            title={
              <span className="flex items-center gap-2">
                <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
                Rentang Tanggal
              </span>
            }
          >
            <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
              {jenis === 'harian' ? (
                <div className="col-span-2 min-w-0 sm:col-span-1">
                  <Label>Tanggal</Label>
                  <Input type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} />
                </div>
              ) : (
                <>
                  <div className="min-w-0">
                    <Label>Dari tanggal</Label>
                    <Input type="date" value={dari} onChange={(e) => setDari(e.target.value)} />
                  </div>
                  <div className="min-w-0">
                    <Label>Sampai tanggal</Label>
                    <Input type="date" value={sampai} onChange={(e) => setSampai(e.target.value)} />
                  </div>
                </>
              )}
              {jenis !== 'unduh' && (
                <div className="col-span-2 sm:col-span-1">
                  <Button className="w-full sm:w-auto" onClick={() => void muat()} disabled={memuat}>
                    {memuat ? 'Memuat…' : 'Tampilkan'}
                  </Button>
                </div>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* Semua isi laporan dibungkus `area-laporan`: hanya bagian inilah yang ikut
          tercetak/di-PDF-kan, lengkap dengan kop dan baris totalnya. */}
      {jenis === 'khusus' ? (
        <div className="area-laporan">
          <KepalaCetak
            entri={entri}
            periode={periode}
            toko={setting?.toko_nama || 'Toko Hakim'}
            alamat={setting?.alamat ?? ''}
          />
          <StokOpname />
        </div>
      ) : jenis === 'unduh' ? (
        <Card
          title={
            <span className="flex items-center gap-2">
              <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
              Unduh Berkas CSV
            </span>
          }
        >
          <div className="space-y-2.5">
            <p className="text-xs text-slate-600">
              Data pada rentang tanggal di atas disiapkan sebagai berkas CSV.
            </p>
            <Button ukuran="lg" className="w-full sm:w-auto" onClick={() => void unduh()} disabled={memuat}>
              {memuat ? 'Menyiapkan…' : `Unduh ${entri.berkas}`}
            </Button>
          </div>
        </Card>
      ) : (
        <div className="area-laporan space-y-3">
          <KepalaCetak
            entri={entri}
            periode={periode}
            toko={setting?.toko_nama || 'Toko Hakim'}
            alamat={setting?.alamat ?? ''}
          />
          {hasil?.ringkas && <Ringkasan ringkas={hasil.ringkas} sembunyi={sembunyi} />}
          {/* Laporan yang isinya cuma angka ringkasan tidak perlu tabel kosong di bawahnya. */}
          {tampilTabel && (
            <Card
              className="print:border-slate-300 print:shadow-none"
              title={
                <span className="flex items-center gap-2">
                  <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
                  {entri.judul}
                </span>
              }
            >
              {memuat ? (
                <Kosong>Memuat…</Kosong>
              ) : hasil ? (
                <TabelLaporan rows={hasil.rows} sembunyi={sembunyi} cari="Cari di laporan…" />
              ) : (
                <Kosong>Tekan Tampilkan untuk memuat laporan.</Kosong>
              )}
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

export default function Laporan() {
  const { slug } = useParams();
  const entri = entriDari(slug);
  // Tanpa remount: rentang tanggal yang sudah dipilih tetap terpakai saat pindah laporan.
  return entri ? <DetailLaporan entri={entri} /> : <DaftarLaporan />;
}
