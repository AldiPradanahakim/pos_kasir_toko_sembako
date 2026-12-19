import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card } from '../components/ui';
import { bacaSettings, db } from '../db';
import { bagikanGambar, bagikanTeks, simpanBerkas } from '../lib/berkas';
import { formatTanggalJam, labelMetode, rupiah } from '../lib/format';
import { cetakHalaman } from '../lib/print';
import { buatGambarStruk } from '../lib/strukGambar';

export default function Struk() {
  const { uuid = '' } = useParams();
  const [params] = useSearchParams();
  const data = useLiveQuery(() => db.receipts.get(uuid), [uuid]);
  const setting = useLiveQuery(() => bacaSettings(), []);
  const [berbagi, setBerbagi] = useState(false);
  const [galatBagikan, setGalatBagikan] = useState('');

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
          <Button ukuran="lg" onClick={() => void cetakHalaman()}>
            Cetak / PDF
          </Button>
          <Button variant="secondary" ukuran="lg" className="col-span-2" disabled={berbagi} onClick={() => void bagikan()}>
            {berbagi ? 'Menyiapkan struk…' : 'Bagikan ke WhatsApp / Aplikasi'}
          </Button>
        </div>
        {galatBagikan && <Alert>{galatBagikan}</Alert>}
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
            <img
              src="/logo-toko-hakim-hitam.svg"
              alt=""
              aria-hidden="true"
              className="mx-auto mb-1 block w-[150px]"
            />
            <p className="text-[13px] font-bold uppercase">{setting?.toko_nama || 'Toko Hakim'}</p>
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
            <div key={`${it.product_id}-${i}`} className="mb-1">
              <p>{it.name}</p>
              <div className="flex justify-between">
                <span>
                  {it.qty} {it.unit_name} x {rupiah(it.harga)}
                </span>
                <span>{rupiah(it.subtotal)}</span>
              </div>
              {it.alasan_ubah_harga && <p className="pl-2">* harga diubah: {it.alasan_ubah_harga}</p>}
            </div>
          ))}

          <div className="garis" />
          <div className="flex justify-between">
            <span>Jumlah</span>
            <span>
              {jumlahBarang} barang · {jumlahQty} qty
            </span>
          </div>
          <div className="flex justify-between font-bold">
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
              {!data.bon && (
                <div className="flex justify-between">
                  <span>Kembalian</span>
                  <span>{rupiah(data.kembalian)}</span>
                </div>
              )}
              {data.bon && data.total - data.dibayar > 0 && (
                <>
                  <div className="garis" />
                  <div className="flex justify-between font-bold">
                    <span>SISA (BON)</span>
                    <span>{rupiah(data.total - data.dibayar)}</span>
                  </div>
                </>
              )}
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
