import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import CariSelect from '../components/CariSelect';
import Pagination, { potongHalaman } from '../components/Pagination';
import { Alert, Button, Card, Input, Kosong, Label, Modal, Select, Stat } from '../components/ui';
import { db } from '../db';
import { parseUang } from '../lib/format';
import { useAuth } from '../store';
import { pullSync } from '../sync';
import type { Product, StockRow } from '../types';

export default function Stok() {
  const superadmin = useAuth((s) => s.user?.role === 'superadmin');
  const stok = useLiveQuery(() => db.cachedStock.toArray(), [], [] as StockRow[]);
  const products = useLiveQuery(() => db.products.toArray(), [], [] as Product[]);

  const [cari, setCari] = useState('');
  const [hanyaMinus, setHanyaMinus] = useState(false);
  const [halaman, setHalaman] = useState(1);
  const [perHalaman, setPerHalaman] = useState(20);
  const [bukaTambah, setBukaTambah] = useState(false);
  const [izinProses, setIzinProses] = useState<number | null>(null);
  const [errorIzin, setErrorIzin] = useState('');

  const [productId, setProductId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [qty, setQty] = useState('1');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const daftar = stok.filter((s) => {
    if (hanyaMinus && !s.minus) return false;
    const q = cari.trim().toLowerCase();
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) ||
      s.base_unit.toLowerCase().includes(q) ||
      (s.satuan_hitung ?? '').toLowerCase().includes(q)
    );
  });

  const jumlahHalaman = Math.max(1, Math.ceil(daftar.length / perHalaman));
  const hal = Math.min(halaman, jumlahHalaman);
  const halamanIni = potongHalaman(daftar, hal, perHalaman);
  const jumlahMinus = stok.filter((s) => s.minus).length;

  /**
   * Nyalakan/matikan izin jual stok kosong lewat endpoint sempit: PUT /products/:id mengganti
   * seluruh produk, jadi memakainya di sini akan mereset nama, satuan, dan harga.
   */
  async function ubahIzin(s: StockRow, nilai: boolean) {
    setErrorIzin('');
    setIzinProses(s.product_id);
    try {
      await api.patch(`/products/${s.product_id}/pengaturan`, { izin_minus: nilai });
      await pullSync();
    } catch (e) {
      setErrorIzin(e instanceof Error ? e.message : 'Gagal mengubah izin jual stok kosong');
    } finally {
      setIzinProses(null);
    }
  }

  /** Lencana + (untuk superadmin) tombol pengubah izin. Dipakai kartu HP maupun tabel. */
  function kontrolIzin(s: StockRow) {
    const izin = s.izin_minus === true;
    const lencana = (
      <span
        className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
          izin
            ? 'border-accent-300 bg-accent-50 text-slate-900'
            : 'border-slate-200 bg-slate-100 text-slate-600'
        }`}
      >
        {izin ? 'Boleh minus' : 'Tidak boleh minus'}
      </span>
    );
    if (!superadmin) return lencana;
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {lencana}
        <Button
          variant="ghost"
          ukuran="sm"
          className="px-2 text-[11px]"
          aria-label={
            izin
              ? `Larang penjualan saat stok "${s.name}" kosong`
              : `Izinkan penjualan saat stok "${s.name}" kosong`
          }
          disabled={izinProses === s.product_id}
          onClick={() => void ubahIzin(s, !izin)}
        >
          {izinProses === s.product_id ? 'Menyimpan…' : izin ? 'Larang minus' : 'Izinkan minus'}
        </Button>
      </div>
    );
  }

  const produkTerpilih = products.find((p) => p.id === Number(productId));
  const satuanTerpilih = produkTerpilih?.units.find((u) => u.unit_id === Number(unitId));
  const konversi = satuanTerpilih ? parseUang(qty) * satuanTerpilih.isi : 0;

  function buka() {
    setProductId('');
    setUnitId('');
    setQty('1');
    setError('');
    setBukaTambah(true);
  }

  async function simpanMasuk(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const q = parseUang(qty);
    if (!productId || !unitId) {
      setError('Pilih produk dan satuan.');
      return;
    }
    if (!Number.isInteger(q) || q <= 0) {
      setError('Qty harus bilangan bulat lebih dari 0.');
      return;
    }
    setLoading(true);
    try {
      await api.post('/stock/in', {
        product_id: Number(productId),
        unit_id: Number(unitId),
        qty: q,
        // Catatan tidak pernah ditampilkan di layar, jadi tidak diminta ke pengguna.
        // Kolom "Catatan" di riwayat pergerakan tetap ada: isinya diisi aplikasi.
        note: null,
      });
      await pullSync();
      setBukaTambah(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah stok');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">Stok</h1>
          <p className="mt-0.5 text-xs text-slate-600">Pantau stok per produk dan catat barang masuk.</p>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Link
            to="/stok/scan"
            className="inline-flex min-h-sentuh flex-1 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:border-slate-400 hover:bg-slate-50 sm:flex-none"
          >
            Scan Struk
          </Link>
          <Button ukuran="md" onClick={buka} className="flex-1 sm:flex-none">
            + Tambah Stok
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Stat
          label="Jenis produk"
          nilai={stok.length.toLocaleString('id-ID')}
          className="border-l-[3px] border-l-teal-700"
        />
        <Stat
          label="Stok minus"
          nilai={jumlahMinus.toLocaleString('id-ID')}
          tone={jumlahMinus ? 'merah' : 'netral'}
          className={`border-l-[3px] ${jumlahMinus ? 'border-l-red-600' : 'border-l-slate-400'}`}
        />
      </div>

      <Card
        padat
        title={
          <span className="flex items-center gap-2">
            <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
            Stok per Produk
            <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600">
              {daftar.length}
            </span>
          </span>
        }
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2.5">
          <Input
            value={cari}
            onChange={(e) => {
              setCari(e.target.value);
              setHalaman(1);
            }}
            placeholder="Cari produk / satuan…"
            aria-label="Cari produk"
            className="w-full max-w-xs py-1.5 text-xs sm:text-sm"
          />
          {/* `.centang` memberi area sentuh 44×44px sambil menjaga kotak yang terlihat
              tetap 20px; lihat catatannya di index.css. */}
          <label className="flex min-h-sentuh cursor-pointer items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              className="centang"
              checked={hanyaMinus}
              onChange={(e) => setHanyaMinus(e.target.checked)}
            />
            Hanya minus
          </label>
        </div>

        {errorIzin && (
          <div className="px-3 pt-2.5">
            <Alert>{errorIzin}</Alert>
          </div>
        )}

        {/* HP: daftar kartu supaya tidak perlu menggeser tabel ke samping. */}
        <div className="space-y-1.5 p-2.5 md:hidden">
          {halamanIni.map((s) => (
            <div
              key={s.product_id}
              className={`min-w-0 rounded-md border border-slate-200 border-l-[3px] bg-white p-2.5 ${
                s.minus ? 'border-l-red-600 bg-red-50/60' : 'border-l-teal-700/70'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 break-words text-sm font-medium text-slate-800">{s.name}</p>
                {s.minus ? (
                  <span className="shrink-0 rounded-full border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-medium text-red-800">
                    minus
                  </span>
                ) : (
                  <span className="shrink-0 rounded-full border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-800">
                    normal
                  </span>
                )}
              </div>
              {/* Angka utama dalam satuan hitung (dus/karton/bal); base jadi keterangan sekunder. */}
              <p className="mt-1 flex items-baseline gap-1.5 text-sm text-slate-700">
                <span className="font-semibold tabular-nums">{s.display_hitung ?? s.display}</span>
                <span className="text-[11px] text-slate-500">{s.satuan_hitung ?? s.base_unit}</span>
              </p>
              <p className="text-[11px] tabular-nums text-slate-500">{s.display}</p>
              <div className="mt-1.5">{kontrolIzin(s)}</div>
            </div>
          ))}
        </div>

        <div className="tabel-scroll hidden md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/60 text-left text-[11px] uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 font-semibold">Produk</th>
                <th className="px-3 py-2 font-semibold">Satuan hitung</th>
                <th className="px-3 py-2 text-right font-semibold">Stok</th>
                <th className="px-3 py-2 font-semibold">Base</th>
                <th className="px-3 py-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {halamanIni.map((s) => (
                <tr
                  key={s.product_id}
                  className={`border-b border-slate-100 last:border-0 hover:bg-slate-50/60 ${
                    s.minus ? 'bg-red-50/50' : ''
                  }`}
                >
                  <td className="px-3 py-2 font-medium text-slate-800">{s.name}</td>
                  <td className="px-3 py-2 text-xs text-slate-600">{s.satuan_hitung ?? s.base_unit}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">
                    {s.display_hitung ?? s.display}
                  </td>
                  <td className="px-3 py-2 text-[11px] tabular-nums text-slate-500">{s.display}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {s.minus ? (
                        <span className="rounded-full border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-medium text-red-800">
                          minus, perlu dicek
                        </span>
                      ) : (
                        <span className="rounded-full border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-800">
                          normal
                        </span>
                      )}
                      {kontrolIzin(s)}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!daftar.length && (
          <Kosong>{stok.length ? 'Tidak ada stok yang cocok.' : 'Belum ada data stok.'}</Kosong>
        )}
        <div className="px-3 pb-2">
          <Pagination
            total={daftar.length}
            halaman={hal}
            perHalaman={perHalaman}
            onHalaman={setHalaman}
            onPerHalaman={(n) => {
              setPerHalaman(n);
              setHalaman(1);
            }}
          />
        </div>
      </Card>

      <Modal open={bukaTambah} title="Tambah Stok" onClose={() => setBukaTambah(false)}>
        <form onSubmit={simpanMasuk} className="space-y-3">
          <Link
            to="/stok/scan"
            onClick={() => setBukaTambah(false)}
            className="flex items-center justify-between gap-2 rounded-md border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-medium text-teal-900"
          >
            <span>Punya nota supplier? Pakai Scan Struk.</span>
            <span aria-hidden>›</span>
          </Link>
          <div>
            <Label>Produk</Label>
            {/* Produk bisa 1000 baris: <select> sepanjang itu tidak terpakai di HP. */}
            <CariSelect
              value={productId}
              onChange={(v) => {
                setProductId(v);
                setUnitId('');
              }}
              ariaLabel="Pilih produk untuk tambah stok"
              autoFocus
              required
              options={products.map((p) => ({
                value: p.id,
                label: p.name,
                hint: p.category_name ?? undefined,
              }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Satuan</Label>
              <Select value={unitId} onChange={(e) => setUnitId(e.target.value)} required disabled={!produkTerpilih}>
                <option value="">Pilih satuan…</option>
                {(produkTerpilih?.units ?? []).map((u) => (
                  <option key={u.unit_id} value={u.unit_id}>
                    {u.unit_name} (isi {u.isi})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Qty</Label>
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                required
                className="text-center font-semibold tabular-nums"
              />
            </div>
          </div>
          {satuanTerpilih && (
            <p className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-600">
              {parseUang(qty)} {satuanTerpilih.unit_name} × isi {satuanTerpilih.isi} ={' '}
              <b className="text-slate-800">
                {konversi.toLocaleString('id-ID')} {produkTerpilih?.base_unit}
              </b>
            </p>
          )}
          {error && <Alert>{error}</Alert>}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setBukaTambah(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? 'Menyimpan…' : 'Simpan'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
