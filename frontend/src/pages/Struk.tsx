import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card, Input } from '../components/ui';
import { bacaSettings, db } from '../db';
import { bagikanGambar, bagikanTeks, simpanBerkas } from '../lib/berkas';
import {
  barisPelangganStruk,
  formatTanggalJam,
  labelMetode,
  normalisasiSapaan,
  qtySatuanStruk,
  rupiah,
} from '../lib/format';
import { cetakHalaman } from '../lib/print';
import { bacaKonfigurasiPrinter, cetakStruk, thermalDidukung } from '../lib/printer';
import { buatGambarStruk } from '../lib/strukGambar';
import { useUi } from '../store';
import type { Sapaan } from '../types';

/** Pilihan sapaan yang boleh dipilih di struk; boleh kosong (tidak ada yang dipilih). */
const PILIHAN_SAPAAN: { nilai: Sapaan; label: string }[] = [
  { nilai: 'tuan', label: 'Tuan' },
  { nilai: 'nyonya', label: 'Nyonya' },
  { nilai: 'toko', label: 'Toko' },
];

export default function Struk() {
  const { uuid = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const aturDraft = useUi((s) => s.aturDraftKasir);
  const data = useLiveQuery(() => db.receipts.get(uuid), [uuid]);
  const setting = useLiveQuery(() => bacaSettings(), []);
  const [berbagi, setBerbagi] = useState(false);
  const [galatBagikan, setGalatBagikan] = useState('');
  const [sedangCetak, setSedangCetak] = useState(false);
  const [galatCetak, setGalatCetak] = useState('');
  const [namaPelanggan, setNamaPelanggan] = useState('');
  const [sapaan, setSapaan] = useState<Sapaan | null>(null);
  const [galatNama, setGalatNama] = useState('');
  const [menyimpanNama, setMenyimpanNama] = useState(false);

  useEffect(() => {
    setNamaPelanggan(data?.nama_pelanggan ?? '');
    setSapaan(normalisasiSapaan(data?.sapaan));
  }, [data?.uuid, data?.nama_pelanggan, data?.sapaan]);

  /**
   * Sapaan (pilihan Tuan/Nyonya/Toko, boleh kosong) dan nama pelanggan (boleh kosong)
   * disimpan ke struk & transaksi. Tidak pernah memblokir tombol cetak.
   */
  async function simpanNamaPelanggan(): Promise<boolean> {
    if (!data) return false;
    const nama = namaPelanggan.trim();
    const sapaanBaru = normalisasiSapaan(sapaan);
    if ((data.nama_pelanggan ?? '') === nama && (data.sapaan ?? null) === sapaanBaru) return true;
    setGalatNama('');
    setMenyimpanNama(true);
    try {
      await db.transaction('rw', [db.receipts, db.sales, db.customers], async () => {
        await db.receipts.update(uuid, { nama_pelanggan: nama || null, sapaan: sapaanBaru });
        if (data.sale_id !== null) {
          await db.sales.update(data.sale_id, {
            nama_pelanggan: nama || null,
            sapaan: sapaanBaru,
            customer_nama: nama || null,
          });
        }
        if (nama) {
          const kecil = nama.toLowerCase();
          const ada = (await db.customers.toArray()).find((c) => c.nama.trim().toLowerCase() === kecil);
          if (!ada) {
            await db.customers.add({
              nama,
              telepon: null,
              catatan: null,
              is_active: true,
              created_at: new Date().toISOString(),
            });
          }
        }
      });
      return true;
    } catch (e) {
      setGalatNama(e instanceof Error ? e.message : 'Gagal menyimpan nama pelanggan.');
      return false;
    } finally {
      setMenyimpanNama(false);
    }
  }

  /** Kembali ke kasir dengan membawa keranjang lama sebagai draf (tidak dikosongkan). */
  async function kembaliKeKasir() {
    if (data) {
      const items = await Promise.all(
        data.items.map(async (it) => {
          const product = await db.products.get(it.product_id);
          const unit = product?.units.find((u) => u.unit_name === it.unit_name);
          return {
            product_id: it.product_id,
            name: it.name,
            unit_id: unit?.unit_id ?? -1,
            unit_name: it.unit_name,
            isi: unit?.isi ?? 1,
            qty: it.qty,
            harga: it.harga,
            harga_asli: it.harga,
            alasan_ubah_harga: it.alasan_ubah_harga ?? '',
          };
        }),
      );
      aturDraft({
        items,
        dibayar: String(data.dibayar),
        nama_pelanggan: namaPelanggan,
        sapaan,
        dariSaleId: data.sale_id,
        dariUuid: data.uuid,
      });
    }
    navigate('/kasir');
  }

  const pakaiThermal = thermalDidukung() && bacaKonfigurasiPrinter() !== null;

  async function cetakKertas() {
    await simpanNamaPelanggan();
    await cetakHalaman();
    navigate('/kasir');
  }

  async function cetakThermal() {
    if (!data || sedangCetak) return;
    setGalatCetak('');
    setSedangCetak(true);
    try {
      await simpanNamaPelanggan();
      const terbaru = (await db.receipts.get(uuid)) ?? data;
      const hasil = await cetakStruk(terbaru, setting, { tanpaBayar });
      if (!hasil.ok) setGalatCetak(hasil.error || 'Gagal mencetak.');
      else navigate('/kasir');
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
      await simpanNamaPelanggan();
      const terbaru = (await db.receipts.get(uuid)) ?? data;
      const { base64Png, nama, teks } = await buatGambarStruk(terbaru, setting, { tanpaBayar });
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
          <Button variant="secondary" ukuran="lg" onClick={() => void kembaliKeKasir()}>
            Kasir
          </Button>
          {pakaiThermal ? (
            <Button ukuran="lg" disabled={sedangCetak} onClick={() => void cetakThermal()}>
              {sedangCetak ? 'Mencetak…' : 'Cetak'}
            </Button>
          ) : (
            <Button ukuran="lg" onClick={() => void cetakKertas()}>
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
        <div className="space-y-2">
          <div>
            <p id="label-sapaan" className="mb-1 block text-xs font-semibold text-slate-600">
              Sapaan pelanggan <span className="font-normal text-slate-500">(opsional)</span>
            </p>
            <div role="group" aria-labelledby="label-sapaan" className="grid grid-cols-3 gap-2">
              {PILIHAN_SAPAAN.map((pilihan) => {
                const aktif = sapaan === pilihan.nilai;
                return (
                  <button
                    key={pilihan.nilai}
                    type="button"
                    aria-pressed={aktif}
                    onClick={() => setSapaan(aktif ? null : pilihan.nilai)}
                    className={`min-h-[44px] rounded-lg border px-2.5 py-1.5 text-sm font-semibold transition-colors ${
                      aktif
                        ? 'border-teal-700 bg-teal-700 text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50'
                    }`}
                  >
                    {pilihan.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-1 text-[11px] leading-4 text-slate-500">
              Hanya sapaan yang dipilih yang tercetak. Boleh kosong.
            </p>
          </div>
          <div>
            <label htmlFor="nama-pelanggan" className="mb-1 block text-xs font-semibold text-slate-600">
              Nama pelanggan <span className="font-normal text-slate-500">(opsional)</span>
            </label>
            <div className="flex gap-2">
              <Input
                id="nama-pelanggan"
                value={namaPelanggan}
                onChange={(e) => setNamaPelanggan(e.target.value.replace(/[^\p{L}\s.'-]/gu, ''))}
                onBlur={() => void simpanNamaPelanggan()}
                placeholder="Kosongkan bila tidak perlu"
                maxLength={100}
                className="min-w-0 flex-1 text-sm"
              />
              <Button variant="secondary" disabled={menyimpanNama} onClick={() => void simpanNamaPelanggan()}>
                {menyimpanNama ? 'Menyimpan…' : 'Simpan'}
              </Button>
            </div>
            {galatNama && <Alert>{galatNama}</Alert>}
          </div>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-slate-600">
              {jumlahBarang} barang · {jumlahQty} qty
            </span>
            <span className="text-xs text-slate-500">Kertas 58mm, margin "None"</span>
          </div>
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
          {(() => {
            const pelanggan = barisPelangganStruk(namaPelanggan, sapaan);
            if (!pelanggan) return null;
            return (
              <div className="flex justify-between">
                <span>{pelanggan.label}</span>
                <span>{pelanggan.nilai}</span>
              </div>
            );
          })()}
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
