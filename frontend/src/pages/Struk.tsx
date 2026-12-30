import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card } from '../components/ui';
import { bacaSettings, db } from '../db';
import { bagikanGambar, bagikanTeks, simpanBerkas } from '../lib/berkas';
import { formatTanggalJam, labelMetode, qtySatuanStruk, rupiah } from '../lib/format';
import { cetakHalaman } from '../lib/print';
import { bacaKonfigurasiPrinter, cetakStruk, thermalDidukung } from '../lib/printer';
import { buatGambarStruk } from '../lib/strukGambar';

export default function Struk() {
  const { uuid = '' } = useParams();
  const [params] = useSearchParams();
  const data = useLiveQuery(() => db.receipts.get(uuid), [uuid]);
  const setting = useLiveQuery(() => bacaSettings(), []);
  const [berbagi, setBerbagi] = useState(false);
  const [galatBagikan, setGalatBagikan] = useState('');
  const [sedangCetak, setSedangCetak] = useState(false);
  const [galatCetak, setGalatCetak] = useState('');

  const pakaiThermal = thermalDidukung() && bacaKonfigurasiPrinter() !== null;

  async function cetakThermal() {
    if (!data || sedangCetak) return;
    setGalatCetak('');
    setSedangCetak(true);
    try {
      const hasil = await cetakStruk(data, setting, { tanpaBayar });
      if (!hasil.ok) setGalatCetak(hasil.error || 'Gagal mencetak.');
    } finally {
      setSedangCetak(false);
    }
  }

  const jumlahBarang = data?.items.length ?? 0;
  const jumlahQty = data?.items.reduce((s, it) => s + it.qty, 0) ?? 0;
  const tanpaBayar = params.get('tanpaBayar') === '1';

  /**
   * Bagikan struk sebagai gambar PNG (visual sama dengan halaman ini) ke WhatsApp/aplikasi
   * lain lewat lembar berbagi Android. Bila gambar tidak bisa dibagikan, coba teks struk,
   * lalu simpan PNG sebagai berkas; pesan galat tampil bila semuanya gagal.
   */
  async function bagikan() {
    if (!data || berbagi) return;
    setGalatBagikan('');
    setBerbagi(true);
    try {
      const { base64Png, nama, teks } = await buatGambarStruk(data, setting, { tanpaBayar });
      if (await bagikanGambar(base64Png, nama, 'Bagikan struk')) return;
      if (await bagikanTeks(teks, 'Bagikan struk')) return;
      if (await simpanBerkas(base64Png, nama, 'image/png')) return;
      setGalatBagikan('Gagal membagikan struk: tidak ada aplikasi berbagi atau penyimpanan yang tersedia.');
    } catch (e) {
      setGalatBagikan(e instanceof Error ? e.message : 'Gagal membagikan struk.');
    } finally {
      setBerbagi(false);
    }
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-md space-y-3">
        <Alert>Struk tidak ditemukan di perangkat ini.</Alert>
        <Link to="/kasir" className="text-sm text-teal-700 underline">
          Kembali ke kasir
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md space-y-4">
      <div className="no-print space-y-2">
        <h1 className="text-lg font-semibold">Struk</h1>
        <div className="grid grid-cols-2 gap-2">
          <Link to="/kasir" className="contents">
            <Button variant="secondary" ukuran="lg">
              Kasir
            </Button>
          </Link>
          {pakaiThermal ? (
            <Button ukuran="lg" disabled={sedangCetak} onClick={() => void cetakThermal()}>
              {sedangCetak ? 'Mencetak…' : 'Cetak'}
            </Button>
          ) : (
            <Button ukuran="lg" onClick={() => void cetakHalaman()}>
              Cetak / PDF
            </Button>
          )}
          <Button variant="secondary" ukuran="lg" className="col-span-2" disabled={berbagi} onClick={() => void bagikan()}>
            {berbagi ? 'Menyiapkan struk…' : 'Bagikan ke WhatsApp / Aplikasi'}
          </Button>
        </div>
        {galatBagikan && <Alert>{galatBagikan}</Alert>}
        {galatCetak && <Alert>{galatCetak}</Alert>}
      </div>

      <Card className="no-print">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="text-slate-600">
            {jumlahBarang} barang · {jumlahQty} qty
          </span>
          <span className="text-xs text-slate-500">Kertas 58mm, margin "None"</span>
        </div>
      </Card>

      <div className="area-cetak flex justify-center">
        <div className="struk rounded-md border border-slate-300 bg-white p-3">
          <div className="text-center">
            <p className="uppercase">{setting?.toko_nama || 'Toko Hakim'}</p>
            {setting?.alamat && <p>{setting?.alamat}</p>}
            {setting?.telepon && <p>Telp {setting?.telepon}</p>}
          </div>

          <div className="garis" />
          <div className="flex justify-between">
            <span>No</span>
            <span>{data.no_struk}</span>
          </div>
          <div className="flex justify-between">
            <span>Tanggal</span>
            <span>{formatTanggalJam(data.created_at)}</span>
          </div>
          <div className="flex justify-between">
            <span>Kasir</span>
            <span>{data.kasir_name}</span>
          </div>
          {data.nama_pelanggan && (
            <div className="flex justify-between">
              <span>Tuan/Nyonya</span>
              <span>{data.nama_pelanggan}</span>
            </div>
          )}
          <div className="garis" />

          {data.items.map((it, i) => (
            <div key={`${it.product_id}-${i}`} className="flex items-baseline justify-between gap-2">
              <span className="min-w-0 flex-1 break-words">{it.name}</span>
              <span className="shrink-0 text-right tabular-nums">{qtySatuanStruk(it.qty, it.unit_name, it.unit_inisial)}</span>
              <span className="shrink-0 text-right tabular-nums">{rupiah(it.subtotal)}</span>
            </div>
          ))}

          <div className="garis" />
          <div className="flex justify-between">
            <span>Jumlah</span>
            <span>
              {jumlahBarang} barang · {jumlahQty} qty
            </span>
          </div>
          <div className="flex justify-between">
            <span>TOTAL</span>
            <span>{rupiah(data.total)}</span>
          </div>
          {!tanpaBayar && (
            <>
              <div className="flex justify-between">
                <span>Metode</span>
                <span>{labelMetode(data.metode_bayar)}</span>
              </div>
              <div className="flex justify-between">
                <span>Dibayar</span>
                <span>{rupiah(data.dibayar)}</span>
              </div>
              <div className="flex justify-between">
                <span>Kembalian</span>
                <span>{rupiah(data.kembalian)}</span>
              </div>
            </>
          )}
          <div className="garis" />
          <p className="text-center">Terima kasih telah berbelanja</p>
          <p className="text-center">Barang yang sudah dibeli tidak dapat ditukar</p>
        </div>
      </div>
    </div>
  );
}
