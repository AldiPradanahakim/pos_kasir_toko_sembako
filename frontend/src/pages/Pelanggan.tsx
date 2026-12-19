import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { Alert, Button, Card, Input, Kosong, Label, Modal, Stat } from '../components/ui';
import { rupiah } from '../lib/format';

interface Pelanggan {
  id: number;
  nama: string;
  telepon: string | null;
  catatan: string | null;
  is_active: boolean;
  jumlah_transaksi: number;
  sisa_piutang: number;
}

/**
 * Master pelanggan. Barisnya sudah terbuat sendiri saat kasir mengisi nama di bon;
 * halaman ini untuk merapikan (nama/telepon) dan menonaktifkan yang sudah tidak datang.
 */
export default function PelangganPage() {
  const [rows, setRows] = useState<Pelanggan[]>([]);
  const [memuat, setMemuat] = useState(false);
  const [error, setError] = useState('');
  const [cari, setCari] = useState('');
  const [hanyaAktif, setHanyaAktif] = useState(true);

  const [buka, setBuka] = useState(false);
  const [edit, setEdit] = useState<Pelanggan | null>(null);
  const [nama, setNama] = useState('');
  const [telepon, setTelepon] = useState('');
  const [catatan, setCatatan] = useState('');
  const [errorForm, setErrorForm] = useState('');
  const [simpan, setSimpan] = useState(false);

  const muat = useCallback(async () => {
    setError('');
    setMemuat(true);
    try {
      const q = new URLSearchParams({ limit: '500' });
      if (cari.trim()) q.set('q', cari.trim());
      if (hanyaAktif) q.set('aktif', 'true');
      setRows(await api.get<Pelanggan[]>(`/customers?${q}`));
    } catch (err) {
      setRows([]);
      setError(err instanceof Error ? err.message : 'Gagal memuat pelanggan');
    } finally {
      setMemuat(false);
    }
  }, [cari, hanyaAktif]);

  useEffect(() => {
    void muat();
  }, [muat]);

  function bukaTambah() {
    setEdit(null);
    setNama('');
    setTelepon('');
    setCatatan('');
    setErrorForm('');
    setBuka(true);
  }

  function bukaEdit(p: Pelanggan) {
    setEdit(p);
    setNama(p.nama);
    setTelepon(p.telepon ?? '');
    setCatatan(p.catatan ?? '');
    setErrorForm('');
    setBuka(true);
  }

  async function simpanForm(e: React.FormEvent) {
    e.preventDefault();
    setErrorForm('');
    if (!nama.trim()) {
      setErrorForm('Nama wajib diisi.');
      return;
    }
    setSimpan(true);
    try {
      const payload = {
        nama: nama.trim(),
        telepon: telepon.trim() || null,
        catatan: catatan.trim() || null,
        is_active: edit ? edit.is_active : true,
      };
      if (edit) await api.put(`/customers/${edit.id}`, payload);
      else await api.post('/customers', payload);
      setBuka(false);
      await muat();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'Gagal menyimpan pelanggan');
    } finally {
      setSimpan(false);
    }
  }

  async function nonaktifkan(p: Pelanggan) {
    if (!window.confirm(`Nonaktifkan pelanggan "${p.nama}"? Riwayat bon dan transaksinya tetap tersimpan.`)) return;
    setError('');
    try {
      await api.del(`/customers/${p.id}`);
      await muat();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menonaktifkan pelanggan');
    }
  }

  const totalPiutang = rows.reduce((a, r) => a + Number(r.sisa_piutang ?? 0), 0);
  const denganPiutang = rows.filter((r) => Number(r.sisa_piutang) > 0).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">Pelanggan</h1>
          <p className="mt-0.5 text-xs text-slate-600">Rapikan data pelanggan dan pantau sisa piutangnya.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => void muat()} disabled={memuat}>
            {memuat ? 'Memuat…' : 'Muat ulang'}
          </Button>
          <Button onClick={bukaTambah}>+ Pelanggan</Button>
        </div>
      </div>

      {error && <Alert>{error}</Alert>}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Stat
          label={hanyaAktif ? 'Pelanggan aktif' : 'Pelanggan tampil'}
          nilai={rows.length.toLocaleString('id-ID')}
          className="border-l-[3px] border-l-teal-700"
        />
        <Stat
          label="Berpiutang"
          nilai={denganPiutang.toLocaleString('id-ID')}
          tone="kuning"
          className="border-l-[3px] border-l-accent-500"
        />
        <Stat
          label="Total piutang"
          nilai={rupiah(totalPiutang)}
          tone={totalPiutang > 0 ? 'kuning' : 'netral'}
          className="col-span-2 border-l-[3px] border-l-accent-500 sm:col-span-1"
        />
      </div>

      <Card
        padat
        title={
          <span className="flex items-center gap-2">
            <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
            Daftar Pelanggan
            <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600">
              {rows.length}
            </span>
          </span>
        }
      >
        <div className="grid grid-cols-1 gap-2 border-b border-slate-100 px-3 py-2.5 sm:grid-cols-[1fr_auto]">
          <Input
            type="search"
            value={cari}
            onChange={(e) => setCari(e.target.value)}
            placeholder="Cari nama atau telepon…"
            aria-label="Cari pelanggan"
            className="min-h-sentuh py-1.5 text-xs sm:text-sm"
          />
          <Button variant={hanyaAktif ? 'secondary' : 'ghost'} ukuran="sm" onClick={() => setHanyaAktif(!hanyaAktif)}>
            {hanyaAktif ? 'Aktif saja' : 'Semua'}
          </Button>
        </div>

        {!rows.length ? (
          <Kosong>Belum ada pelanggan.</Kosong>
        ) : (
          <>
            {/* HP: kartu per pelanggan supaya nama dan angka tidak terpotong. */}
            <div className="space-y-1.5 p-2.5 md:hidden">
              {rows.map((p) => {
                const piutang = Number(p.sisa_piutang) > 0;
                return (
                  <div
                    key={p.id}
                    className={`min-w-0 rounded-md border border-slate-200 border-l-[3px] bg-white p-2.5 ${
                      p.is_active ? 'border-l-teal-700/70' : 'border-l-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-medium text-slate-800">{p.nama}</p>
                        {p.telepon && <p className="text-[11px] tabular-nums text-slate-500">{p.telepon}</p>}
                        {p.catatan && <p className="mt-0.5 break-words text-[11px] text-slate-500">{p.catatan}</p>}
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
                          p.is_active
                            ? 'border-teal-200 bg-teal-50 text-teal-800'
                            : 'border-slate-200 bg-slate-100 text-slate-600'
                        }`}
                      >
                        {p.is_active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-slate-600">
                      <span>{p.jumlah_transaksi} transaksi</span>
                      <span className={piutang ? 'font-semibold tabular-nums text-slate-900' : 'tabular-nums'}>
                        Piutang {rupiah(Number(p.sisa_piutang))}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap justify-end gap-1">
                      <Button variant="ghost" ukuran="sm" onClick={() => bukaEdit(p)}>
                        Ubah
                      </Button>
                      {p.is_active && (
                        <Button
                          variant="ghost"
                          ukuran="sm"
                          className="!text-red-600 hover:!bg-red-50 hover:!text-red-700"
                          onClick={() => void nonaktifkan(p)}
                        >
                          Nonaktifkan
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="tabel-scroll hidden md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/60 text-left text-[11px] uppercase tracking-wide text-slate-500">
                    <th className="px-3 py-2 font-semibold">Nama</th>
                    <th className="px-3 py-2 font-semibold">Telepon</th>
                    <th className="px-3 py-2 text-right font-semibold">Transaksi</th>
                    <th className="px-3 py-2 text-right font-semibold">Sisa Piutang</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                    <th className="px-3 py-2 text-right font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                      <td className="px-3 py-2">
                        <p className="font-medium text-slate-800">{p.nama}</p>
                        {p.catatan && <p className="text-[11px] text-slate-500">{p.catatan}</p>}
                      </td>
                      <td className="px-3 py-2 text-xs tabular-nums text-slate-600">{p.telepon || '-'}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{p.jumlah_transaksi}</td>
                      <td
                        className={`px-3 py-2 text-right font-medium tabular-nums ${
                          Number(p.sisa_piutang) > 0 ? 'text-slate-900' : 'text-slate-600'
                        }`}
                      >
                        {rupiah(Number(p.sisa_piutang))}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
                            p.is_active
                              ? 'border-teal-200 bg-teal-50 text-teal-800'
                              : 'border-slate-200 bg-slate-100 text-slate-600'
                          }`}
                        >
                          {p.is_active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        <Button variant="ghost" ukuran="sm" onClick={() => bukaEdit(p)}>
                          Ubah
                        </Button>
                        {p.is_active && (
                          <Button
                            variant="ghost"
                            ukuran="sm"
                            className="!text-red-600 hover:!bg-red-50 hover:!text-red-700"
                            onClick={() => void nonaktifkan(p)}
                          >
                            Nonaktifkan
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <Modal open={buka} title={edit ? 'Ubah Pelanggan' : 'Pelanggan Baru'} onClose={() => setBuka(false)} width="max-w-md">
        <form onSubmit={simpanForm} className="space-y-3">
          <div>
            <Label>Nama</Label>
            <Input value={nama} onChange={(e) => setNama(e.target.value)} required autoFocus />
          </div>
          <div>
            <Label>Telepon (opsional)</Label>
            <Input inputMode="tel" value={telepon} onChange={(e) => setTelepon(e.target.value)} />
          </div>
          <div>
            <Label>Catatan (opsional)</Label>
            <Input
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="mis. langganan, bayar tiap awal bulan"
            />
          </div>
          {errorForm && <Alert>{errorForm}</Alert>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setBuka(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={simpan}>
              {simpan ? 'Menyimpan…' : 'Simpan'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
