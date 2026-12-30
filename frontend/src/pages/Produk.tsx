import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { api } from '../api';
import Pagination, { potongHalaman } from '../components/Pagination';
import { Alert, Button, Card, Input, InputUang, Kosong, Label, Modal, Select } from '../components/ui';
import { db } from '../db';
import { parseUang, rupiah } from '../lib/format';
import { pullSync } from '../sync';
import type { Product } from '../types';

interface BarisUnit {
  unit_id: number;
  isi: string;
  harga_jual: string;
  harga_jual_ketengan: string;
  harga_modal: string;
  barcode: string;
}

const barisKosong = (unit_id: number): BarisUnit => ({
  unit_id,
  isi: '1',
  harga_jual: '',
  harga_jual_ketengan: '',
  harga_modal: '',
  barcode: '',
});

/**
 * Satuan hitung yang berlaku, mengikuti aturan server: pilihan superadmin, kalau kosong
 * satuan isi terbesar (isi 1 hanya mengulang base_unit), kalau tidak ada sama sekali base_unit.
 */
function satuanHitung(p: Product): string {
  const dipilih = p.units.find((u) => u.unit_id === p.base_unit_id);
  if (dipilih) return dipilih.unit_name;
  const terbesar = [...p.units].filter((u) => u.isi > 1).sort((a, b) => b.isi - a.isi)[0];
  return terbesar ? terbesar.unit_name : p.base_unit;
}

export default function Produk() {
  const products = useLiveQuery(() => db.products.toArray(), [], [] as Product[]);
  const categories = useLiveQuery(() => db.categories.toArray(), [], []);
  const units = useLiveQuery(() => db.units.toArray(), [], []);

  const [cari, setCari] = useState('');
  const [halaman, setHalaman] = useState(1);
  const [perHalaman, setPerHalaman] = useState(20);
  const [buka, setBuka] = useState(false);
  const [edit, setEdit] = useState<Product | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [baseUnit, setBaseUnit] = useState('pcs');
  const [barcode, setBarcode] = useState('');
  const [aktif, setAktif] = useState(true);
  const [baseUnitId, setBaseUnitId] = useState('');
  const [izinMinus, setIzinMinus] = useState(false);
  const [baris, setBaris] = useState<BarisUnit[]>([]);

  const daftar = products.filter((p) => {
    const q = cari.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      (p.category_name ?? '').toLowerCase().includes(q) ||
      (p.barcode ?? '').toLowerCase().includes(q) ||
      p.units.some((u) => u.unit_name.toLowerCase().includes(q))
    );
  });

  // Halaman dijepit: menghapus/menyaring baris bisa menyisakan nomor halaman yang sudah lewat.
  const jumlahHalaman = Math.max(1, Math.ceil(daftar.length / perHalaman));
  const hal = Math.min(halaman, jumlahHalaman);
  const halamanIni = potongHalaman(daftar, hal, perHalaman);

  /**
   * Satuan hitung hanya boleh dari satuan produk ini. Kalau barisnya sudah dihapus, pilihannya
   * dianggap "Otomatis" (dikirim null) supaya server tidak menolak 422.
   */
  const satuanHitungDipilih = baris.some((b) => b.unit_id === Number(baseUnitId)) ? baseUnitId : '';
  const opsiSatuanHitung = baris
    .map((b) => units.find((u) => u.id === b.unit_id))
    .filter((u): u is NonNullable<typeof u> => Boolean(u));

  function bukaTambah() {
    setEdit(null);
    setName('');
    setCategoryId(categories[0] ? String(categories[0].id) : '');
    setBaseUnit('pcs');
    setBarcode('');
    setAktif(true);
    setBaseUnitId('');
    setIzinMinus(false);
    setBaris([barisKosong(units[0]?.id ?? 0)]);
    setError('');
    setBuka(true);
  }

  function bukaEdit(p: Product) {
    setEdit(p);
    setName(p.name);
    setCategoryId(p.category_id ? String(p.category_id) : '');
    setBaseUnit(p.base_unit);
    setBarcode(p.barcode ?? '');
    setAktif(p.is_active);
    setBaseUnitId(p.base_unit_id ? String(p.base_unit_id) : '');
    setIzinMinus(p.izin_minus ?? false);
    setBaris(
      p.units.map((u) => ({
        unit_id: u.unit_id,
        isi: String(u.isi),
        harga_jual: String(u.harga_jual),
        harga_jual_ketengan: String(u.harga_jual_ketengan ?? ''),
        harga_modal: String(u.harga_modal ?? ''),
        barcode: u.barcode ?? '',
      })),
    );
    setError('');
    setBuka(true);
  }

  function ubahBaris(idx: number, patch: Partial<BarisUnit>) {
    setBaris((prev) => prev.map((b, i) => (i === idx ? { ...b, ...patch } : b)));
  }

  async function simpan(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('Nama produk wajib diisi.');
      return;
    }
    if (!baris.length) {
      setError('Minimal satu satuan harus diisi.');
      return;
    }
    const dipakai = new Set<number>();
    for (const [i, b] of baris.entries()) {
      const isi = parseInt(b.isi, 10);
      if (!b.unit_id) {
        setError(`Baris ${i + 1}: satuan belum dipilih.`);
        return;
      }
      if (dipakai.has(b.unit_id)) {
        setError(`Baris ${i + 1}: satuan yang sama dipakai dua kali.`);
        return;
      }
      dipakai.add(b.unit_id);
      if (!Number.isInteger(isi) || isi <= 0) {
        setError(`Baris ${i + 1}: isi harus bilangan bulat lebih dari 0.`);
        return;
      }
      const jual = parseUang(b.harga_jual);
      const ketengan = parseUang(b.harga_jual_ketengan);
      const modal = parseUang(b.harga_modal);
      if (!Number.isInteger(jual) || jual < 0 || !Number.isInteger(ketengan) || ketengan < 0 || !Number.isInteger(modal) || modal < 0) {
        setError(`Baris ${i + 1}: harga jual/ketengan/modal harus bilangan bulat tidak negatif.`);
        return;
      }
    }

    const payload = {
      name: name.trim(),
      category_id: categoryId ? Number(categoryId) : null,
      base_unit: baseUnit,
      barcode: barcode.trim() || null,
      is_active: aktif,
      // PUT mengganti SELURUH produk: kalau dua field ini tidak ikut, pengaturan yang sudah
      // dipilih superadmin tereset diam-diam tiap kali produk disunting.
      base_unit_id: satuanHitungDipilih ? Number(satuanHitungDipilih) : null,
      izin_minus: izinMinus,
      units: baris.map((b) => ({
        unit_id: b.unit_id,
        isi: parseInt(b.isi, 10),
        harga_jual: parseUang(b.harga_jual),
        harga_jual_ketengan: parseUang(b.harga_jual_ketengan),
        harga_modal: parseUang(b.harga_modal),
        barcode: b.barcode.trim() || null,
      })),
    };

    setLoading(true);
    try {
      if (edit) await api.put(`/products/${edit.id}`, payload);
      else await api.post('/products', payload);
      await pullSync();
      setBuka(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan produk');
    } finally {
      setLoading(false);
    }
  }

  async function hapus(p: Product) {
    if (!window.confirm(`Hapus produk "${p.name}"? Produk yang pernah dijual hanya akan dinonaktifkan.`)) return;
    setError('');
    try {
      await api.del(`/products/${p.id}`);
      await pullSync();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus produk');
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">Produk</h1>
          <p className="mt-0.5 text-xs text-slate-600">Master produk, satuan, harga jual, dan harga modal.</p>
        </div>
        <Button onClick={bukaTambah}>+ Tambah Produk</Button>
      </div>

      {error && <Alert>{error}</Alert>}

      <Card
        padat
        title={
          <span className="flex items-center gap-2">
            <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
            Daftar Produk
            <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600">
              {daftar.length}
            </span>
          </span>
        }
      >
        <div className="border-b border-slate-100 px-3 py-2.5">
          <Input
            value={cari}
            onChange={(e) => {
              setCari(e.target.value);
              setHalaman(1);
            }}
            placeholder="Cari nama / barcode / satuan…"
            aria-label="Cari produk"
            className="max-w-sm py-1.5 text-xs sm:text-sm"
          />
        </div>
        {/* Di HP daftar dibaca sebagai kartu supaya 7 kolom tabel tidak melebarkan halaman. */}
        <ul className="space-y-1.5 p-2.5 md:hidden">
          {halamanIni.map((p) => (
            <li
              key={p.id}
              className={`min-w-0 rounded-md border border-slate-200 border-l-[3px] bg-white p-2.5 ${
                p.is_active ? 'border-l-teal-700/70' : 'border-l-slate-300'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words font-medium">{p.name}</span>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${
                    p.is_active ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {p.is_active ? 'Aktif' : 'Nonaktif'}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {p.category_name ?? 'Tanpa kategori'} · satuan dasar {p.base_unit}
                {p.barcode ? ` · ${p.barcode}` : ''}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-slate-500">
                  Satuan hitung: <b className="text-slate-700">{satuanHitung(p)}</b>
                </span>
                {p.izin_minus && (
                  <span className="rounded-full border border-accent-300 bg-accent-50 px-2 py-0.5 text-xs font-medium text-slate-900">
                    Boleh minus
                  </span>
                )}
              </p>
              <ul className="mt-2 space-y-0.5">
                {p.units.map((u) => (
                  <li key={u.unit_id} className="text-xs text-slate-600">
                    <span className="font-medium text-slate-800">{u.unit_name}</span> · isi {u.isi} · jual{' '}
                    <b className="font-bold tabular-nums text-slate-900">{rupiah(u.harga_jual)}</b>
                    {u.harga_jual_ketengan ? ` · ketengan ${rupiah(u.harga_jual_ketengan)}` : ''} · modal{' '}
                    <span className="tabular-nums">{rupiah(u.harga_modal)}</span>
                    {u.barcode ? ` · ${u.barcode}` : ''}
                  </li>
                ))}
                {!p.units.length && (
                  <li className="text-xs">
                    <span className="rounded bg-accent-50 px-1.5 py-0.5 font-medium text-slate-900">Belum ada satuan</span>
                  </li>
                )}
              </ul>
              <div className="mt-1.5 flex flex-wrap justify-end gap-1">
                <Button variant="ghost" ukuran="sm" onClick={() => bukaEdit(p)}>
                  Ubah
                </Button>
                <Button
                  variant="ghost"
                  ukuran="sm"
                  className="!text-red-600 hover:!bg-red-50 hover:!text-red-700"
                  onClick={() => hapus(p)}
                >
                  Hapus
                </Button>
              </div>
            </li>
          ))}
        </ul>

        <div className="tabel-scroll hidden md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/60 text-left text-[11px] uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 font-semibold">Nama</th>
                <th className="px-3 py-2 font-semibold">Kategori</th>
                <th className="px-3 py-2 font-semibold">Base</th>
                <th className="px-3 py-2 font-semibold">Satuan hitung</th>
                <th className="px-3 py-2 font-semibold">Barcode</th>
                <th className="px-3 py-2 font-semibold">Satuan</th>
                <th className="px-3 py-2 font-semibold">Status</th>
                <th className="px-3 py-2 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {halamanIni.map((p) => (
                <tr key={p.id} className="border-b border-slate-100 align-top last:border-0 hover:bg-slate-50/60">
                  <td className="min-w-0 break-words px-3 py-2 font-medium text-slate-800">{p.name}</td>
                  <td className="px-3 py-2 text-xs text-slate-600">{p.category_name ?? '-'}</td>
                  <td className="px-3 py-2 text-xs text-slate-600">{p.base_unit}</td>
                  <td className="px-3 py-2 text-xs text-slate-600">{satuanHitung(p)}</td>
                  <td className="px-3 py-2 font-mono text-[11px] text-slate-600">{p.barcode ?? '-'}</td>
                  <td className="px-3 py-2">
                    <ul className="space-y-0.5">
                      {p.units.map((u) => (
                        <li key={u.unit_id} className="text-xs text-slate-600">
                          <span className="font-medium text-slate-800">{u.unit_name}</span> · isi {u.isi} · jual{' '}
                          <b className="font-bold tabular-nums text-slate-900">{rupiah(u.harga_jual)}</b>
                          {u.harga_jual_ketengan ? ` · ketengan ${rupiah(u.harga_jual_ketengan)}` : ''} · modal{' '}
                          <span className="tabular-nums">{rupiah(u.harga_modal)}</span>
                          {u.barcode ? ` · ${u.barcode}` : ''}
                        </li>
                      ))}
                      {!p.units.length && (
                        <li className="text-xs">
                          <span className="rounded bg-accent-50 px-1.5 py-0.5 font-medium text-slate-900">
                            Belum ada satuan
                          </span>
                        </li>
                      )}
                    </ul>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs ${
                          p.is_active ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {p.is_active ? 'Aktif' : 'Nonaktif'}
                      </span>
                      {p.izin_minus && (
                        <span className="rounded-full border border-accent-300 bg-accent-50 px-2 py-0.5 text-xs font-medium text-slate-900">
                          Boleh minus
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <Button variant="ghost" ukuran="sm" onClick={() => bukaEdit(p)}>
                      Ubah
                    </Button>
                    <Button
                      variant="ghost"
                      ukuran="sm"
                      className="!text-red-600 hover:!bg-red-50 hover:!text-red-700"
                      onClick={() => hapus(p)}
                    >
                      Hapus
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!daftar.length && <Kosong>Belum ada produk.</Kosong>}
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
      </Card>

      <Modal
        open={buka}
        title={edit ? `Ubah Produk: ${edit.name}` : 'Tambah Produk'}
        onClose={() => setBuka(false)}
        width="max-w-3xl"
      >
        <form onSubmit={simpan} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <Label>Nama produk</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
            </div>
            <div>
              <Label>Kategori</Label>
              <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Tanpa kategori</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Satuan dasar (base_unit)</Label>
              <Select value={baseUnit} onChange={(e) => setBaseUnit(e.target.value)}>
                <option value="pcs">pcs</option>
                <option value="gram">gram</option>
              </Select>
            </div>
            <div>
              <Label>Satuan hitung</Label>
              {/* Pilihannya hanya satuan produk ini; kalau barisnya dihapus, pilihan ini jatuh
                  ke "Otomatis" dan dikirim null supaya server tidak menolak 422. */}
              <Select value={satuanHitungDipilih} onChange={(e) => setBaseUnitId(e.target.value)}>
                <option value="">Otomatis (satuan terbesar)</option>
                {opsiSatuanHitung.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Barcode produk (opsional)</Label>
              <Input value={barcode} onChange={(e) => setBarcode(e.target.value)} />
            </div>
          </div>

          {/* Baris checkbox setinggi 44px supaya nyaman dipencet di HP. */}
          <label className="flex min-h-sentuh cursor-pointer items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0"
              checked={aktif}
              onChange={(e) => setAktif(e.target.checked)}
            />
            Aktif
          </label>

          <label className="flex min-h-sentuh cursor-pointer items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0"
              checked={izinMinus}
              onChange={(e) => setIzinMinus(e.target.checked)}
            />
            Izinkan jual saat stok kosong
          </label>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-700">Satuan & harga</span>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setBaris((prev) => [...prev, barisKosong(units[0]?.id ?? 0)])}
              >
                + Baris
              </Button>
            </div>

            <div className="space-y-2">
              {baris.map((b, i) => (
                <div
                  key={i}
                  className="grid min-w-0 grid-cols-1 gap-2 rounded-md border border-slate-200 p-2 sm:grid-cols-2 lg:grid-cols-7"
                >
                  <div className="min-w-0">
                    <Label>Satuan</Label>
                    <Select value={b.unit_id || ''} onChange={(e) => ubahBaris(i, { unit_id: Number(e.target.value) })}>
                      <option value="">Pilih…</option>
                      {units.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="min-w-0">
                    <Label>Isi (per {baseUnit})</Label>
                    <Input
                      type="text"
                      inputMode="numeric"
                      value={b.isi}
                      onChange={(e) => ubahBaris(i, { isi: e.target.value.replace(/[^\d]/g, '') })}
                    />
                  </div>
                  <div className="min-w-0">
                    <Label>Harga jual (grosir)</Label>
                    <InputUang nilai={b.harga_jual} onNilai={(harga_jual) => ubahBaris(i, { harga_jual })} />
                  </div>
                  <div className="min-w-0">
                    <Label>Harga jual ketengan</Label>
                    <InputUang nilai={b.harga_jual_ketengan} onNilai={(harga_jual_ketengan) => ubahBaris(i, { harga_jual_ketengan })} />
                  </div>
                  <div className="min-w-0">
                    <Label>Harga modal</Label>
                    <InputUang nilai={b.harga_modal} onNilai={(harga_modal) => ubahBaris(i, { harga_modal })} />
                  </div>
                  <div className="min-w-0">
                    <Label>Barcode satuan</Label>
                    <Input value={b.barcode} onChange={(e) => ubahBaris(i, { barcode: e.target.value })} />
                  </div>
                  <div className="flex min-w-0 items-end">
                    <Button
                      type="button"
                      variant="ghost"
                      className="!text-red-600 hover:!bg-red-50 hover:!text-red-700"
                      onClick={() => setBaris((prev) => prev.filter((_, x) => x !== i))}
                      disabled={baris.length <= 1}
                    >
                      Hapus baris
                    </Button>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              Isi = jumlah satuan dasar per satuan ini (mis. dus isi 40 pcs → isi 40).
            </p>
          </div>

          {error && <Alert>{error}</Alert>}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setBuka(false)}>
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
