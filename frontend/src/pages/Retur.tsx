import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import CariSelect from '../components/CariSelect';
import { Alert, Button, Card, Input, InputUang, Kosong, Label, Modal, Select, Stat } from '../components/ui';
import { db } from '../db';
import { formatTanggal, formatTanggalJam, parseUang, rupiah, tanggalLokal } from '../lib/format';
import { useAuth } from '../store';
import type { Product, Purchase, Sale } from '../types';

/** Satu retur = satu barang (server menyimpan per baris, bukan per dokumen). */
interface BarisRetur {
  id: number;
  tipe: string;
  ref_id: number | null;
  product_id: number;
  product_name?: string | null;
  unit_id: number | null;
  unit_name?: string | null;
  qty: number;
  /** Uang yang keluar (retur penjualan) atau masuk (retur pembelian). */
  jumlah: number;
  alasan: string | null;
  created_at?: string;
  user_name?: string | null;
}

interface ItemDokumen {
  product_id: number;
  unit_id: number;
  qty: number;
  harga: number;
  label: string;
}

/** Daftar bisa datang sebagai array, {data: []}, atau {rows: []}. */
function daftarDari<T>(data: unknown): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === 'object') {
    const o = data as { data?: unknown; rows?: unknown };
    if (Array.isArray(o.data)) return o.data as T[];
    if (Array.isArray(o.rows)) return o.rows as T[];
  }
  return [];
}

const labelTipe = (t: string): string => (t === 'pembelian' ? 'Retur pembelian' : 'Retur penjualan');

export default function Retur() {
  /** Hapus retur membalik stok dan kas: koreksi pembukuan, jadi hanya superadmin. */
  const superadmin = useAuth((st) => st.user?.role) === 'superadmin';
  const products = useLiveQuery(() => db.products.toArray(), [], [] as Product[]);

  const [dari, setDari] = useState(tanggalLokal());
  const [sampai, setSampai] = useState(tanggalLokal());
  const [filterTipe, setFilterTipe] = useState('');
  const [cari, setCari] = useState('');
  const [rows, setRows] = useState<BarisRetur[]>([]);
  const [memuat, setMemuat] = useState(false);
  const [error, setError] = useState('');

  const [buka, setBuka] = useState(false);
  const [tipe, setTipe] = useState('penjualan');
  const [dokumen, setDokumen] = useState<{ id: number; label: string }[]>([]);
  const [itemDok, setItemDok] = useState<ItemDokumen[]>([]);
  const [memuatDok, setMemuatDok] = useState(false);
  const [refId, setRefId] = useState('');
  const [productId, setProductId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [qty, setQty] = useState('1');
  const [jumlah, setJumlah] = useState('');
  const [alasan, setAlasan] = useState('');
  const [errorForm, setErrorForm] = useState('');
  const [simpan, setSimpan] = useState(false);

  const muat = useCallback(async () => {
    const q = new URLSearchParams();
    if (dari) q.set('from', dari);
    if (sampai) q.set('to', sampai);
    if (filterTipe) q.set('tipe', filterTipe);
    setError('');
    setMemuat(true);
    try {
      setRows(daftarDari<BarisRetur>(await api.get<unknown>(`/returns?${q}`)));
    } catch (err) {
      setRows([]);
      setError(err instanceof Error ? err.message : 'Gagal memuat retur');
    } finally {
      setMemuat(false);
    }
  }, [dari, sampai, filterTipe]);

  useEffect(() => {
    void muat();
  }, [muat]);

  // Daftar dokumen sumber ikut berubah saat tipe retur diganti.
  useEffect(() => {
    if (!buka) return;
    let batal = false;
    setDokumen([]);
    setItemDok([]);
    setMemuatDok(true);
    setErrorForm('');
    void (async () => {
      try {
        if (tipe === 'penjualan') {
          const data = await api.get<unknown>('/sales?limit=200');
          if (batal) return;
          setDokumen(
            daftarDari<Sale>(data).map((s) => ({
              id: s.id,
              label: `${s.no_struk ?? `#${s.id}`} · ${formatTanggalJam(s.created_at)} · ${rupiah(s.total)}`,
            })),
          );
        } else {
          const data = await api.get<unknown>('/purchases?limit=200');
          if (batal) return;
          setDokumen(
            daftarDari<Purchase>(data).map((p) => ({
              id: p.id,
              // Pembelian tanpa harga: yang bisa ditampilkan hanya supplier, tanggal, jumlah item.
              label: `${p.supplier ?? 'Tanpa supplier'} · ${formatTanggal(p.tanggal)} · ${p.items_count ?? 0} item`,
            })),
          );
        }
      } catch (err) {
        if (!batal) setErrorForm(err instanceof Error ? err.message : 'Gagal memuat daftar dokumen');
      } finally {
        if (!batal) setMemuatDok(false);
      }
    })();
    return () => {
      batal = true;
    };
  }, [buka, tipe]);

  const totalDaftar = rows.reduce((s, r) => s + (Number(r.jumlah) || 0), 0);
  const jumlahPenjualan = rows.filter((r) => r.tipe !== 'pembelian').length;
  const produkTerpilih = products.find((p) => p.id === Number(productId));

  // Pencarian di memori: daftar retur sudah dimuat utuh dari server, jadi mengetik
  // tidak perlu memanggil ulang API.
  const tampil = useMemo(() => {
    const q = cari.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      [r.product_name, r.alasan, r.unit_name, r.user_name, labelTipe(r.tipe), `#${r.ref_id ?? ''}`].some((t) =>
        (t ?? '').toLowerCase().includes(q),
      ),
    );
  }, [rows, cari]);

  const opsiProduk = useMemo(
    () =>
      products.map((p) => ({
        value: p.id,
        label: p.name,
        hint: p.category_name ?? p.barcode ?? undefined,
      })),
    [products],
  );

  const opsiDokumen = useMemo(() => dokumen.map((d) => ({ value: d.id, label: d.label })), [dokumen]);

  // Total di kaki tabel mengikuti baris yang terlihat, bukan seluruh rentang: kalau
  // pengguna menyaring, angka TOTAL harus cocok dengan yang ada di layar.
  const totalTampil = tampil.reduce((s, r) => s + (Number(r.jumlah) || 0), 0);

  function bukaTambah() {
    setTipe('penjualan');
    setRefId('');
    setItemDok([]);
    setProductId('');
    setUnitId('');
    setQty('1');
    setJumlah('');
    setAlasan('');
    setErrorForm('');
    setBuka(true);
  }

  /** Rincian item dokumen sumber, supaya tidak perlu mengetik ulang. */
  async function pilihDokumen(id: string) {
    setRefId(id);
    setItemDok([]);
    if (!id) return;
    setErrorForm('');
    setMemuatDok(true);
    try {
      const items: ItemDokumen[] =
        tipe === 'penjualan'
          ? ((await api.get<Sale>(`/sales/${id}`)).items ?? []).map((it) => ({
              product_id: it.product_id,
              unit_id: it.unit_id,
              qty: it.qty,
              harga: it.harga_snapshot,
              label: `${it.product_name ?? `#${it.product_id}`} · ${it.unit_name} · ${it.qty} × ${rupiah(it.harga_snapshot)}`,
            }))
          : ((await api.get<Purchase>(`/purchases/${id}`)).items ?? []).map((it) => ({
              product_id: it.product_id,
              unit_id: it.unit_id,
              qty: it.qty,
              // Pembelian tidak punya harga, jadi nilainya 0 dan jumlah uang retur diisi manual.
              harga: 0,
              label: `${it.product_name ?? `#${it.product_id}`} · ${it.unit_name ?? ''} · ${it.qty}`,
            }));
      setItemDok(items);
      if (items.length === 1) pilihItem(items[0]);
    } catch (err) {
      setErrorForm(
        err instanceof Error
          ? `${err.message}. Isi barang secara manual di bawah.`
          : 'Gagal memuat rincian dokumen. Isi barang secara manual di bawah.',
      );
    } finally {
      setMemuatDok(false);
    }
  }

  function pilihItem(it: ItemDokumen) {
    setProductId(String(it.product_id));
    setUnitId(String(it.unit_id));
    setQty(String(it.qty));
    // Pembelian tanpa harga (0) → kolom uang dibiarkan kosong supaya kasir mengisinya sendiri.
    setJumlah(it.harga > 0 ? String(it.qty * it.harga) : '');
  }

  async function simpanRetur(e: React.FormEvent) {
    e.preventDefault();
    setErrorForm('');
    if (!productId) {
      setErrorForm('Barang yang diretur belum dipilih.');
      return;
    }
    if (!unitId) {
      setErrorForm('Satuan belum dipilih.');
      return;
    }
    const qtyAngka = parseUang(qty);
    if (!Number.isInteger(qtyAngka) || qtyAngka <= 0) {
      setErrorForm('Qty harus bilangan bulat lebih dari 0.');
      return;
    }
    if (!alasan.trim()) {
      setErrorForm('Alasan retur wajib diisi.');
      return;
    }

    setSimpan(true);
    try {
      await api.post('/returns', {
        tipe,
        ref_id: refId ? Number(refId) : null,
        product_id: Number(productId),
        unit_id: Number(unitId),
        qty: qtyAngka,
        jumlah: parseUang(jumlah),
        alasan: alasan.trim(),
      });
      setBuka(false);
      await muat();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'Gagal menyimpan retur');
    } finally {
      setSimpan(false);
    }
  }

  async function hapus(r: BarisRetur) {
    if (
      !window.confirm(
        `Hapus ${labelTipe(r.tipe).toLowerCase()} "${r.product_name ?? `#${r.product_id}`}" ${r.qty} unit? Stok dan kas dikembalikan otomatis.`,
      )
    )
      return;
    setError('');
    try {
      await api.del(`/returns/${r.id}`);
      await muat();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus retur');
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">Retur</h1>
          <p className="mt-0.5 text-xs text-slate-600">Retur penjualan ke pelanggan atau retur barang ke supplier.</p>
        </div>
        <Button onClick={bukaTambah}>+ Retur Baru</Button>
      </div>

      {error && <Alert>{error}</Alert>}

      <Card
        title={
          <span className="flex items-center gap-2">
            <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
            Filter
          </span>
        }
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-2 xl:grid-cols-4 xl:items-end">
          <div className="min-w-0">
            <Label>Dari tanggal</Label>
            <Input type="date" value={dari} onChange={(e) => setDari(e.target.value)} />
          </div>
          <div className="min-w-0">
            <Label>Sampai tanggal</Label>
            <Input type="date" value={sampai} onChange={(e) => setSampai(e.target.value)} />
          </div>
          <div className="min-w-0">
            <Label>Tipe</Label>
            <Select value={filterTipe} onChange={(e) => setFilterTipe(e.target.value)}>
              <option value="">Semua</option>
              <option value="penjualan">Retur penjualan</option>
              <option value="pembelian">Retur pembelian</option>
            </Select>
          </div>
          <div className="flex items-end">
            <Button className="w-full" onClick={() => void muat()} disabled={memuat}>
              {memuat ? 'Memuat…' : 'Tampilkan'}
            </Button>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-2">
        <Stat
          label="Jumlah retur"
          nilai={rows.length.toLocaleString('id-ID')}
          hint={`${rows.length - jumlahPenjualan} pembelian · ${jumlahPenjualan} penjualan`}
          className="border-l-[3px] border-l-teal-700"
        />
        <Stat
          label="Total nilai retur"
          nilai={rupiah(totalDaftar)}
          tone="kuning"
          className="border-l-[3px] border-l-accent-500"
        />
      </div>

      <Card
        padat
        title={
          <span className="flex items-center gap-2">
            <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
            Daftar Retur
            <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600">
              {tampil.length}
            </span>
          </span>
        }
      >
        <div className="border-b border-slate-100 px-3 py-2.5">
          <Input
            type="search"
            value={cari}
            onChange={(e) => setCari(e.target.value)}
            placeholder="Nama barang, alasan, kasir…"
            aria-label="Cari retur"
            className="min-h-sentuh max-w-sm py-1.5 text-xs sm:text-sm"
          />
          {cari.trim() !== '' && (
            <p className="mt-1 text-[11px] text-slate-600">
              {tampil.length} dari {rows.length} retur cocok.
            </p>
          )}
        </div>

        {/* HP: kartu per retur. */}
        <div className="space-y-1.5 p-2.5 md:hidden">
          {tampil.map((r) => (
            <div
              key={r.id}
              className={`min-w-0 rounded-md border border-slate-200 border-l-[3px] bg-white p-2.5 ${
                r.tipe === 'pembelian' ? 'border-l-accent-500' : 'border-l-teal-700/70'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{r.product_name ?? `#${r.product_id}`}</p>
                  <p className="text-xs text-slate-500">
                    {labelTipe(r.tipe)} · {formatTanggalJam(r.created_at)}
                  </p>
                  <p className="text-xs text-slate-500">
                    {r.qty} unit{r.unit_name ? ` ${r.unit_name}` : ''}
                    {r.ref_id ? ` · dokumen #${r.ref_id}` : ''}
                  </p>
                  {r.alasan && <p className="mt-0.5 text-xs text-slate-500">{r.alasan}</p>}
                </div>
                <p className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{rupiah(r.jumlah)}</p>
              </div>
              {superadmin && (
                <div className="mt-2 flex justify-end">
                  <Button
                    variant="ghost"
                    ukuran="sm"
                    className="!text-red-600 hover:!bg-red-50 hover:!text-red-700"
                    onClick={() => void hapus(r)}
                  >
                    Hapus
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Tablet & desktop: tabel penuh. */}
        <div className="tabel-scroll hidden md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/60 text-left text-[11px] uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 font-semibold">Tipe</th>
                <th className="px-3 py-2 font-semibold">Waktu</th>
                <th className="px-3 py-2 font-semibold">Barang</th>
                <th className="px-3 py-2 text-right font-semibold">Qty</th>
                <th className="px-3 py-2 text-right font-semibold">Jumlah</th>
                <th className="px-3 py-2 font-semibold">Alasan</th>
                <th className="px-3 py-2 font-semibold">Oleh</th>
                <th className="px-3 py-2 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {tampil.map((r) => (
                <tr key={r.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                  <td className="px-3 py-2">
                    <span
                      className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
                        r.tipe === 'pembelian'
                          ? 'border-accent-300 bg-accent-50 text-slate-900'
                          : 'border-teal-200 bg-teal-50 text-teal-800'
                      }`}
                    >
                      {r.tipe === 'pembelian' ? 'Pembelian' : 'Penjualan'}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums text-slate-600">
                    {formatTanggalJam(r.created_at)}
                  </td>
                  <td className="px-3 py-2 font-medium text-slate-800">
                    {r.product_name ?? `#${r.product_id}`}
                    {r.ref_id ? <span className="ml-1 text-[11px] text-slate-500">(dok. #{r.ref_id})</span> : null}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {r.qty.toLocaleString('id-ID')}
                    {r.unit_name ? ` ${r.unit_name}` : ''}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">{rupiah(r.jumlah)}</td>
                  <td className="px-3 py-2 text-xs text-slate-600">{r.alasan ?? '-'}</td>
                  <td className="px-3 py-2 text-xs text-slate-600">{r.user_name ?? '-'}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    {superadmin ? (
                      <Button
                        variant="ghost"
                        ukuran="sm"
                        className="!text-red-600 hover:!bg-red-50 hover:!text-red-700"
                        onClick={() => void hapus(r)}
                      >
                        Hapus
                      </Button>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            {tampil.length > 0 && (
              <tfoot>
                <tr className="border-t border-slate-200 bg-slate-50 font-bold text-slate-900 print:bg-transparent">
                  <td className="px-3 py-2" colSpan={4}>
                    TOTAL
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{rupiah(totalTampil)}</td>
                  <td colSpan={3} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {!rows.length && <Kosong>Belum ada retur pada rentang ini.</Kosong>}
        {!!rows.length && !tampil.length && (
          <Kosong>Tidak ada retur yang cocok dengan pencarian "{cari.trim()}".</Kosong>
        )}
      </Card>

      <Modal open={buka} title="Retur Baru" onClose={() => setBuka(false)} width="max-w-2xl" tinggiPenuh>
        <form onSubmit={simpanRetur} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>Tipe retur</Label>
              <Select
                value={tipe}
                onChange={(e) => {
                  setTipe(e.target.value);
                  setRefId('');
                  setItemDok([]);
                  setProductId('');
                  setUnitId('');
                  setQty('1');
                  setJumlah('');
                }}
              >
                <option value="penjualan">Retur penjualan (barang dari pelanggan)</option>
                <option value="pembelian">Retur pembelian (barang ke supplier)</option>
              </Select>
            </div>
            <div>
              <Label>{tipe === 'penjualan' ? 'Struk penjualan' : 'Nota pembelian'} (opsional)</Label>
              <CariSelect
                value={refId}
                onChange={(v) => void pilihDokumen(v)}
                options={opsiDokumen}
                ariaLabel={tipe === 'penjualan' ? 'Struk penjualan' : 'Nota pembelian'}
                placeholder={memuatDok ? 'Memuat daftar…' : 'Tanpa referensi dokumen'}
                kosong="Tidak ada dokumen yang cocok."
                disabled={memuatDok || !dokumen.length}
              />
            </div>
          </div>

          {itemDok.length > 1 && (
            <div>
              <Label>Barang dari dokumen</Label>
              <Select value="" onChange={(e) => e.target.value && pilihItem(itemDok[Number(e.target.value)])}>
                <option value="">Pilih barang yang diretur…</option>
                {itemDok.map((it, i) => (
                  <option key={i} value={i}>
                    {it.label}
                  </option>
                ))}
              </Select>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>Barang</Label>
              <CariSelect
                value={productId}
                onChange={(v) => {
                  setProductId(v);
                  setUnitId('');
                }}
                options={opsiProduk}
                ariaLabel="Barang"
                placeholder="Ketik nama atau barcode barang…"
                kosong="Tidak ada barang yang cocok."
                required
              />
            </div>
            <div>
              <Label>Satuan</Label>
              <Select
                value={unitId}
                onChange={(e) => setUnitId(e.target.value)}
                disabled={!produkTerpilih}
                required
              >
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
                inputMode="numeric"
                value={qty}
                onChange={(e) => setQty(e.target.value.replace(/[^\d]/g, ''))}
                required
              />
            </div>
            <div>
              <Label>{tipe === 'penjualan' ? 'Uang kembali ke pembeli (Rp)' : 'Uang diterima dari supplier (Rp)'}</Label>
              <InputUang nilai={jumlah} onNilai={setJumlah} placeholder="0" />
            </div>
          </div>

          <div>
            <Label>Alasan retur</Label>
            <Input
              value={alasan}
              onChange={(e) => setAlasan(e.target.value)}
              placeholder="mis. barang rusak / kadaluarsa / salah kirim"
              required
            />
          </div>

          {errorForm && <Alert>{errorForm}</Alert>}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setBuka(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={simpan}>
              {simpan ? 'Menyimpan…' : 'Simpan Retur'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
