import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { Alert, Button, Card, Input, InputUang, Kosong, Label, Modal, Select, Stat } from '../components/ui';
import { formatTanggal, parseUang, rupiah, tanggalLokal } from '../lib/format';
import { useAuth } from '../store';
import type { PelangganSaldo } from '../types';

/** Catatan hutang/piutang seperti yang dikirim server: `pihak`, bukan `nama`. */
interface CatatanHutang {
  id: number;
  /** 'utang' (kita yang berhutang) atau 'piutang' (pelanggan berhutang). */
  tipe: string;
  pihak: string;
  jumlah: number;
  dibayar: number;
  sisa: number;
  jatuh_tempo: string | null;
  keterangan: string | null;
  status: string | null;
  created_at?: string;
  user_name?: string | null;
}

/** Daftar bisa datang sebagai array, {data: []}, atau {rows: []}. */
function daftarDari(data: unknown): CatatanHutang[] {
  if (Array.isArray(data)) return data as CatatanHutang[];
  if (data && typeof data === 'object') {
    const o = data as { data?: unknown; rows?: unknown };
    if (Array.isArray(o.data)) return o.data as CatatanHutang[];
    if (Array.isArray(o.rows)) return o.rows as CatatanHutang[];
  }
  return [];
}

const sisaDari = (d: CatatanHutang): number => {
  if (typeof d.sisa === 'number' && Number.isFinite(d.sisa)) return Math.max(0, d.sisa);
  return Math.max(0, (Number(d.jumlah) || 0) - (Number(d.dibayar) || 0));
};

const lunas = (d: CatatanHutang): boolean => d.status === 'lunas' || sisaDari(d) <= 0;

export default function HutangPiutang() {
  /**
   * Kasir mencatat hutang/piutang baru dan pelunasan (itu pekerjaan meja kasir).
   * Mengubah nominal atau menghapus catatan adalah koreksi pembukuan: hanya superadmin.
   * Server menegakkan hal yang sama (PUT/DELETE /debts butuh superadmin).
   */
  const superadmin = useAuth((st) => st.user?.role) === 'superadmin';

  const [rows, setRows] = useState<CatatanHutang[]>([]);
  /** Saldo tagihan per pelanggan: yang dilihat pemilik saat menagih. */
  const [saldo, setSaldo] = useState<PelangganSaldo[]>([]);
  const [memuat, setMemuat] = useState(false);
  const [error, setError] = useState('');
  const [tipe, setTipe] = useState('');
  const [status, setStatus] = useState('');
  const [cari, setCari] = useState('');

  const [buka, setBuka] = useState(false);
  const [edit, setEdit] = useState<CatatanHutang | null>(null);
  const [formTipe, setFormTipe] = useState('utang');
  const [pihak, setPihak] = useState('');
  const [jumlah, setJumlah] = useState('');
  const [jatuhTempo, setJatuhTempo] = useState('');
  const [keterangan, setKeterangan] = useState('');
  const [errorForm, setErrorForm] = useState('');
  const [simpan, setSimpan] = useState(false);

  const [bayar, setBayar] = useState<CatatanHutang | null>(null);
  const [jumlahBayar, setJumlahBayar] = useState('');
  const [errorBayar, setErrorBayar] = useState('');
  const [proses, setProses] = useState(false);

  const muat = useCallback(async () => {
    setError('');
    setMemuat(true);
    try {
      const [daftarBon, perPelanggan] = await Promise.all([
        api.get<unknown>('/debts?limit=200'),
        api.get<{ rows: PelangganSaldo[] }>('/debts/pelanggan?tipe=piutang'),
      ]);
      setRows(daftarDari(daftarBon));
      setSaldo(perPelanggan.rows ?? []);
    } catch (err) {
      setRows([]);
      setError(err instanceof Error ? err.message : 'Gagal memuat hutang & piutang');
    } finally {
      setMemuat(false);
    }
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  const daftar = rows.filter((d) => {
    if (tipe && d.tipe !== tipe) return false;
    if (status === 'belum' && lunas(d)) return false;
    if (status === 'lunas' && !lunas(d)) return false;
    return true;
  });

  // Pencarian di memori atas baris yang sudah dimuat (server sudah mengirim 200 terakhir).
  const kata = cari.trim().toLowerCase();
  const tampil = kata
    ? daftar.filter((d) =>
        [
          d.pihak,
          d.keterangan,
          d.user_name,
          d.tipe === 'piutang' ? 'piutang' : 'hutang',
          lunas(d) ? 'lunas' : 'belum lunas',
        ].some((t) => (t ?? '').toLowerCase().includes(kata)),
      )
    : daftar;

  const belumLunasUtang = rows
    .filter((d) => d.tipe === 'utang' && !lunas(d))
    .reduce((s, d) => s + sisaDari(d), 0);
  const belumLunasPiutang = rows
    .filter((d) => d.tipe === 'piutang' && !lunas(d))
    .reduce((s, d) => s + sisaDari(d), 0);

  function bukaTambah() {
    setEdit(null);
    setFormTipe('utang');
    setPihak('');
    setJumlah('');
    setJatuhTempo('');
    setKeterangan('');
    setErrorForm('');
    setBuka(true);
  }

  function bukaEdit(d: CatatanHutang) {
    setEdit(d);
    setFormTipe(d.tipe === 'piutang' ? 'piutang' : 'utang');
    setPihak(d.pihak);
    setJumlah(String(d.jumlah));
    setJatuhTempo(d.jatuh_tempo ?? '');
    setKeterangan(d.keterangan ?? '');
    setErrorForm('');
    setBuka(true);
  }

  async function simpanCatatan(e: React.FormEvent) {
    e.preventDefault();
    setErrorForm('');
    const nominal = parseUang(jumlah);
    if (!pihak.trim()) {
      setErrorForm('Nama pihak wajib diisi.');
      return;
    }
    if (nominal <= 0) {
      setErrorForm('Jumlah harus lebih dari 0.');
      return;
    }
    if (edit && nominal < (Number(edit.dibayar) || 0)) {
      setErrorForm(`Jumlah tidak boleh lebih kecil dari yang sudah dibayar (${rupiah(edit.dibayar)}).`);
      return;
    }
    setSimpan(true);
    try {
      const payload = {
        tipe: formTipe,
        pihak: pihak.trim(),
        jumlah: nominal,
        jatuh_tempo: jatuhTempo || null,
        keterangan: keterangan.trim() || null,
      };
      if (edit) await api.put(`/debts/${edit.id}`, payload);
      else await api.post('/debts', payload);
      setBuka(false);
      await muat();
    } catch (err) {
      setErrorForm(err instanceof Error ? err.message : 'Gagal menyimpan catatan');
    } finally {
      setSimpan(false);
    }
  }

  async function simpanBayar(e: React.FormEvent) {
    e.preventDefault();
    if (!bayar) return;
    setErrorBayar('');
    const nominal = parseUang(jumlahBayar);
    const sisaKini = sisaDari(bayar);
    if (nominal <= 0) {
      setErrorBayar('Jumlah bayar harus lebih dari 0.');
      return;
    }
    if (nominal > sisaKini) {
      setErrorBayar(`Jumlah bayar melebihi sisa ${rupiah(sisaKini)}.`);
      return;
    }
    setProses(true);
    try {
      // Endpoint ini mencatat cicilan (tambahan), menulis riwayat, dan memasukkan
      // pelunasan piutang ke buku kas — bukan sekadar menimpa kolom `dibayar`.
      await api.post(`/debts/${bayar.id}/bayar`, { jumlah: nominal });
      setBayar(null);
      await muat();
    } catch (err) {
      setErrorBayar(err instanceof Error ? err.message : 'Gagal menyimpan pembayaran');
    } finally {
      setProses(false);
    }
  }

  async function hapus(d: CatatanHutang) {
    if (!window.confirm(`Hapus ${d.tipe === 'piutang' ? 'piutang' : 'hutang'} "${d.pihak}" senilai ${rupiah(d.jumlah)}?`))
      return;
    setError('');
    try {
      await api.del(`/debts/${d.id}`);
      await muat();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus catatan');
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">Hutang &amp; Piutang</h1>
          <p className="mt-0.5 text-xs text-slate-600">Catat hutang ke supplier, piutang pelanggan, dan cicilannya.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => void muat()} disabled={memuat}>
            {memuat ? 'Memuat…' : 'Muat ulang'}
          </Button>
          <Button onClick={bukaTambah}>+ Catat</Button>
        </div>
      </div>

      {error && <Alert>{error}</Alert>}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Stat
          label="Belum lunas (hutang)"
          nilai={rupiah(belumLunasUtang)}
          tone="kuning"
          hint="kita yang berhutang"
          className="border-l-[3px] border-l-accent-500"
        />
        <Stat
          label="Belum lunas (piutang)"
          nilai={rupiah(belumLunasPiutang)}
          tone="kuning"
          hint="pelanggan berhutang"
          className="border-l-[3px] border-l-accent-500"
        />
        <Stat
          label="Total belum lunas"
          nilai={rupiah(belumLunasUtang + belumLunasPiutang)}
          className="col-span-2 border-l-[3px] border-l-slate-400 sm:col-span-1"
        />
      </div>

      <Card
        title={
          <span className="flex items-center gap-2">
            <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
            Filter
          </span>
        }
      >
        <div className="grid grid-cols-2 gap-2">
          <div className="min-w-0">
            <Label>Tipe</Label>
            <Select value={tipe} onChange={(e) => setTipe(e.target.value)}>
              <option value="">Semua</option>
              <option value="utang">Hutang</option>
              <option value="piutang">Piutang</option>
            </Select>
          </div>
          <div className="min-w-0">
            <Label>Status</Label>
            <Select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Semua</option>
              <option value="belum">Belum lunas</option>
              <option value="lunas">Lunas</option>
            </Select>
          </div>
        </div>
      </Card>

      <Card
        padat
        title={
          <span className="flex items-center gap-2">
            <span className="h-3.5 w-[3px] rounded-full bg-accent-500" />
            Piutang per Pelanggan
            <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600">
              {saldo.length}
            </span>
          </span>
        }
        actions={
          <span className="text-[11px] font-medium tabular-nums text-slate-600">
            Total {rupiah(saldo.reduce((a, r) => a + Number(r.sisa), 0))}
          </span>
        }
      >
        {!saldo.length ? (
          <Kosong>Belum ada pelanggan yang berutang.</Kosong>
        ) : (
          <>
            {/* HP: kartu per pelanggan, tabel lebar hanya dari md ke atas. */}
            <div className="space-y-1.5 p-2.5 md:hidden">
              {saldo.map((r) => (
                <div
                  key={`${r.customer_id ?? 'x'}-${r.nama}`}
                  className="min-w-0 rounded-md border border-slate-200 border-l-[3px] border-l-accent-500 bg-white p-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-medium">{r.nama}</p>
                      {r.telepon && <p className="text-xs text-slate-500">{r.telepon}</p>}
                    </div>
                    <p className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{rupiah(Number(r.sisa))}</p>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-slate-600">
                      {r.jumlah_bon} bon · tertua {formatTanggal(r.bon_tertua)}
                    </p>
                    <Button
                      variant="secondary"
                      ukuran="sm"
                      onClick={() => {
                        setTipe('piutang');
                        setStatus('belum');
                        setCari(r.nama);
                      }}
                    >
                      Lihat bon
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <div className="tabel-scroll hidden md:block">
              <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/60 text-left text-[11px] uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2 font-semibold">Pelanggan</th>
                  <th className="px-3 py-2 text-right font-semibold">Bon</th>
                  <th className="px-3 py-2 text-right font-semibold">Sisa</th>
                  <th className="px-3 py-2 font-semibold">Bon tertua</th>
                  <th className="px-3 py-2 text-right font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {saldo.map((r) => (
                  <tr key={`${r.customer_id ?? 'x'}-${r.nama}`} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                    <td className="px-3 py-2">
                      <p className="font-medium text-slate-800">{r.nama}</p>
                      {r.telepon && <p className="text-[11px] tabular-nums text-slate-500">{r.telepon}</p>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.jumlah_bon}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">{rupiah(Number(r.sisa))}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums text-slate-600">{formatTanggal(r.bon_tertua)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <Button
                        variant="secondary"
                        ukuran="sm"
                        onClick={() => {
                          setTipe('piutang');
                          setStatus('belum');
                          setCari(r.nama);
                        }}
                      >
                        Lihat bon
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <Card
        padat
        title={
          <span className="flex items-center gap-2">
            <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
            Daftar Catatan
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
            placeholder="Cari nama, keterangan, kasir…"
            aria-label="Cari hutang piutang"
            className="min-h-sentuh max-w-sm py-1.5 text-xs sm:text-sm"
          />
        </div>

        {/* HP: kartu per catatan. */}
        <div className="space-y-1.5 p-2.5 md:hidden">
          {tampil.map((d) => (
            <div
              key={d.id}
              className={`min-w-0 rounded-md border border-slate-200 border-l-[3px] bg-white p-2.5 ${
                lunas(d) ? 'border-l-teal-700/60' : 'border-l-accent-500'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{d.pihak}</p>
                  <p className="text-xs text-slate-500">
                    {d.tipe === 'piutang' ? 'Piutang' : 'Hutang'} · {formatTanggal(d.created_at)}
                  </p>
                  {d.jatuh_tempo && (
                    <p
                      className={`text-xs ${
                        !lunas(d) && d.jatuh_tempo < tanggalLokal() ? 'font-semibold text-slate-900' : 'text-slate-500'
                      }`}
                    >
                      Jatuh tempo {formatTanggal(d.jatuh_tempo)}
                      {!lunas(d) && d.jatuh_tempo < tanggalLokal() ? ' (terlewat)' : ''}
                    </p>
                  )}
                  {d.keterangan && <p className="mt-0.5 text-xs text-slate-500">{d.keterangan}</p>}
                </div>
                <div className="shrink-0 text-right">
                  <p className={`text-sm font-semibold tabular-nums ${lunas(d) ? 'text-slate-500' : 'text-slate-900'}`}>
                    {rupiah(sisaDari(d))}
                  </p>
                  <p className="text-xs text-slate-500">dari {rupiah(d.jumlah)}</p>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`rounded-full border px-2 py-0.5 text-xs font-medium ${
                    lunas(d)
                      ? 'border-teal-200 bg-teal-50 text-teal-800'
                      : 'border-accent-300 bg-accent-50 text-slate-900'
                  }`}
                >
                  {lunas(d) ? 'Lunas' : `Dibayar ${rupiah(d.dibayar ?? 0)}`}
                </span>
                <div className="flex gap-1">
                  {!lunas(d) && (
                    <Button
                      variant="secondary"
                      ukuran="sm"
                      onClick={() => {
                        setBayar(d);
                        setJumlahBayar('');
                        setErrorBayar('');
                      }}
                    >
                      Bayar
                    </Button>
                  )}
                  {superadmin && (
                    <>
                      <Button variant="ghost" ukuran="sm" onClick={() => bukaEdit(d)}>
                        Ubah
                      </Button>
                      <Button
                        variant="ghost"
                        ukuran="sm"
                        className="!text-red-600 hover:!bg-red-50 hover:!text-red-700"
                        onClick={() => void hapus(d)}
                      >
                        Hapus
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Tablet & desktop: tabel penuh. */}
        <div className="tabel-scroll hidden md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/60 text-left text-[11px] uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 font-semibold">Tipe</th>
                <th className="px-3 py-2 font-semibold">Pihak</th>
                <th className="px-3 py-2 text-right font-semibold">Jumlah</th>
                <th className="px-3 py-2 text-right font-semibold">Dibayar</th>
                <th className="px-3 py-2 text-right font-semibold">Sisa</th>
                <th className="px-3 py-2 font-semibold">Jatuh tempo</th>
                <th className="px-3 py-2 font-semibold">Status</th>
                <th className="px-3 py-2 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {tampil.map((d) => (
                <tr key={d.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                  <td className="px-3 py-2">
                    <span
                      className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
                        d.tipe === 'piutang'
                          ? 'border-teal-200 bg-teal-50 text-teal-800'
                          : 'border-accent-300 bg-accent-50 text-slate-900'
                      }`}
                    >
                      {d.tipe === 'piutang' ? 'Piutang' : 'Hutang'}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <p className="font-medium text-slate-800">{d.pihak}</p>
                    {d.keterangan && <p className="text-[11px] text-slate-500">{d.keterangan}</p>}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{rupiah(d.jumlah)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{rupiah(d.dibayar ?? 0)}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">{rupiah(sisaDari(d))}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums">
                    {d.jatuh_tempo ? (
                      <span className={!lunas(d) && d.jatuh_tempo < tanggalLokal() ? 'font-semibold text-slate-900' : 'text-slate-600'}>
                        {formatTanggal(d.jatuh_tempo)}
                      </span>
                    ) : (
                      <span className="text-slate-400">-</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
                        lunas(d)
                          ? 'border-teal-200 bg-teal-50 text-teal-800'
                          : 'border-accent-300 bg-accent-50 text-slate-900'
                      }`}
                    >
                      {lunas(d) ? 'Lunas' : 'Belum lunas'}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    {!lunas(d) && (
                      <Button
                        variant="secondary"
                        ukuran="sm"
                        onClick={() => {
                          setBayar(d);
                          setJumlahBayar('');
                          setErrorBayar('');
                        }}
                      >
                        Bayar
                      </Button>
                    )}
                    {superadmin && (
                      <>
                        <Button variant="ghost" ukuran="sm" onClick={() => bukaEdit(d)}>
                          Ubah
                        </Button>
                        <Button
                          variant="ghost"
                          ukuran="sm"
                          className="!text-red-600 hover:!bg-red-50 hover:!text-red-700"
                          onClick={() => void hapus(d)}
                        >
                          Hapus
                        </Button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {!daftar.length && <Kosong>Belum ada catatan hutang atau piutang.</Kosong>}
        {!!daftar.length && !tampil.length && (
          <Kosong>Tidak ada catatan yang cocok dengan pencarian "{cari.trim()}".</Kosong>
        )}
      </Card>

      <Modal
        open={buka}
        title={edit ? `Ubah ${formTipe === 'piutang' ? 'Piutang' : 'Hutang'}` : 'Catat Hutang / Piutang'}
        onClose={() => setBuka(false)}
        width="max-w-xl"
      >
        <form onSubmit={simpanCatatan} className="space-y-3">
          <div>
            <Label>Tipe</Label>
            <Select value={formTipe} onChange={(e) => setFormTipe(e.target.value)}>
              <option value="utang">Hutang (kita yang berhutang)</option>
              <option value="piutang">Piutang (pelanggan berhutang)</option>
            </Select>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>Nama pihak</Label>
              <Input
                value={pihak}
                onChange={(e) => setPihak(e.target.value)}
                placeholder="mis. Toko Grosir Jaya / Bu Ani"
                required
              />
            </div>
            <div>
              <Label>Jumlah (Rp)</Label>
              <InputUang nilai={jumlah} onNilai={setJumlah} required />
            </div>
            <div>
              <Label>Jatuh tempo (opsional)</Label>
              <Input type="date" value={jatuhTempo} onChange={(e) => setJatuhTempo(e.target.value)} />
            </div>
            <div>
              <Label>Catatan (opsional)</Label>
              <Input value={keterangan} onChange={(e) => setKeterangan(e.target.value)} />
            </div>
          </div>

          {edit && (
            <p className="text-xs text-slate-500">
              Sudah dibayar {rupiah(edit.dibayar ?? 0)} · sisa {rupiah(sisaDari(edit))}. Pembayaran dicatat lewat tombol
              "Bayar".
            </p>
          )}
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

      <Modal open={!!bayar} title="Catat Pembayaran" onClose={() => setBayar(null)} width="max-w-md">
        {bayar && (
          <form onSubmit={simpanBayar} className="space-y-3">
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
              <p className="font-medium text-slate-800">{bayar.pihak}</p>
              <p className="text-[11px] text-slate-500">
                {bayar.tipe === 'piutang' ? 'Piutang' : 'Hutang'} · jumlah {rupiah(bayar.jumlah)}
              </p>
              <p className="text-[11px] text-slate-500">
                Sudah dibayar {rupiah(bayar.dibayar ?? 0)} · sisa {rupiah(sisaDari(bayar))}
              </p>
            </div>
            <div>
              <Label>Jumlah bayar (Rp)</Label>
              <InputUang nilai={jumlahBayar} onNilai={setJumlahBayar} autoFocus required />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                ukuran="sm"
                onClick={() => setJumlahBayar(String(sisaDari(bayar)))}
              >
                Lunasi ({rupiah(sisaDari(bayar))})
              </Button>
              <Button
                type="button"
                variant="secondary"
                ukuran="sm"
                onClick={() => setJumlahBayar(String(Math.floor(sisaDari(bayar) / 2)))}
              >
                Setengah
              </Button>
            </div>

            {errorBayar && <Alert>{errorBayar}</Alert>}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setBayar(null)}>
                Batal
              </Button>
              <Button type="submit" disabled={proses}>
                {proses ? 'Menyimpan…' : 'Simpan Pembayaran'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
