import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { Alert, Button, Card, Input, Kosong, Label } from '../components/ui';
import { formatTanggalJam, tanggalLokal } from '../lib/format';

interface AuditRow {
  id: number;
  created_at: string;
  user_id: number | null;
  user_name: string | null;
  aksi: string;
  entitas: string;
  entitas_id: number | null;
  detail: unknown;
  ip: string | null;
}

/**
 * Jejak audit: siapa mengubah apa dan kapan. Read-only — tidak ada tombol hapus, karena
 * log yang bisa dirapikan oleh pelakunya tidak membuktikan apa pun.
 */
export default function Audit() {
  const [dari, setDari] = useState(tanggalLokal());
  const [sampai, setSampai] = useState(tanggalLokal());
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [memuat, setMemuat] = useState(false);
  const [error, setError] = useState('');
  const [terbuka, setTerbuka] = useState<number | null>(null);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (dari) p.set('from', dari);
    if (sampai) p.set('to', sampai);
    if (q.trim()) p.set('q', q.trim());
    p.set('limit', '300');
    return p.toString();
  }, [dari, sampai, q]);

  async function muat() {
    setError('');
    setMemuat(true);
    try {
      setRows(await api.get<AuditRow[]>(`/audit-logs?${query}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat jejak audit');
    } finally {
      setMemuat(false);
    }
  }

  useEffect(() => {
    void muat();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-3">
      <div className="min-w-0">
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-teal-700">Sistem</p>
        <h1 className="text-xl font-semibold leading-7 tracking-[-0.01em] text-slate-900 sm:text-2xl">Jejak Audit</h1>
        <p className="mt-1 max-w-2xl text-sm leading-5 text-slate-600">
          Catatan perubahan harga, pengguna, kas, dan transaksi. Tidak bisa diubah atau dihapus dari aplikasi.
        </p>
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
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_1.2fr_auto] sm:items-end">
          <div className="min-w-0">
            <Label>Dari tanggal</Label>
            <Input type="date" value={dari} onChange={(e) => setDari(e.target.value)} />
          </div>
          <div className="min-w-0">
            <Label>Sampai tanggal</Label>
            <Input type="date" value={sampai} onChange={(e) => setSampai(e.target.value)} />
          </div>
          <div className="col-span-2 min-w-0 sm:col-span-1">
            <Label>Cari aksi / pengguna / isi</Label>
            <Input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="products.update"
              className="text-xs"
            />
          </div>
          <Button className="col-span-2 w-full sm:col-span-1 sm:w-auto" onClick={() => void muat()} disabled={memuat}>
            {memuat ? 'Memuat…' : 'Tampilkan'}
          </Button>
        </div>
      </Card>

      <Card
        padat
        title={
          <span className="flex items-center gap-2">
            <span className="h-3.5 w-[3px] rounded-full bg-accent-500" />
            Catatan
            <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600">
              {rows.length}
            </span>
          </span>
        }
      >
        {/* HP: kartu per catatan; tabel lima kolom hanya dari md ke atas. */}
        <div className="space-y-1.5 p-2.5 md:hidden">
          {rows.map((r) => {
            const hapus = /delete|hapus|purge/i.test(r.aksi);
            return (
              <div
                key={r.id}
                className={`min-w-0 rounded-lg border border-slate-200 border-l-[3px] bg-white p-2.5 ${
                  hapus ? 'border-l-red-600' : 'border-l-teal-700/70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 break-all font-mono text-[11px] font-medium text-slate-700">{r.aksi}</span>
                  <span className="shrink-0 text-[10px] tabular-nums text-slate-600">
                    {formatTanggalJam(r.created_at)}
                  </span>
                </div>
                <p className="mt-1 break-words text-[11px] text-slate-600">
                  {r.user_name ?? '-'} · {r.entitas}
                  {r.entitas_id !== null ? ` #${r.entitas_id}` : ''}
                </p>
                {r.detail ? (
                  <>
                    <button
                      type="button"
                      className="mt-1 inline-flex min-h-sentuh items-center text-[11px] font-medium text-teal-700 underline decoration-teal-700/40"
                      onClick={() => setTerbuka(terbuka === r.id ? null : r.id)}
                    >
                      {terbuka === r.id ? 'Sembunyikan detail' : 'Lihat detail'}
                    </button>
                    {terbuka === r.id && (
                      <pre className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded border border-slate-200 bg-slate-50 p-2 text-[10px] leading-4 text-slate-600">
                        {JSON.stringify(r.detail, null, 2)}
                      </pre>
                    )}
                  </>
                ) : null}
              </div>
            );
          })}
          {!rows.length && <Kosong>Tidak ada catatan pada rentang ini.</Kosong>}
        </div>

        <div className="tabel-scroll hidden md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-600">
                <th className="px-3 py-2 font-semibold">Waktu</th>
                <th className="px-3 py-2 font-semibold">Pengguna</th>
                <th className="px-3 py-2 font-semibold">Aksi</th>
                <th className="px-3 py-2 font-semibold">Objek</th>
                <th className="px-3 py-2 font-semibold">Detail</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-slate-100 align-top last:border-0 hover:bg-slate-50/60">
                  <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums text-slate-600">
                    {formatTanggalJam(r.created_at)}
                  </td>
                  <td className="px-3 py-2 font-medium text-slate-800">{r.user_name ?? '-'}</td>
                  <td className="px-3 py-2 font-mono text-[11px] text-slate-700">{r.aksi}</td>
                  <td className="px-3 py-2 text-xs text-slate-600">
                    {r.entitas}
                    {r.entitas_id !== null ? ` #${r.entitas_id}` : ''}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {r.detail ? (
                      <>
                        <button
                          type="button"
                          className="font-medium text-teal-700 underline decoration-teal-700/40"
                          onClick={() => setTerbuka(terbuka === r.id ? null : r.id)}
                        >
                          {terbuka === r.id ? 'Sembunyikan' : 'Lihat'}
                        </button>
                        {terbuka === r.id && (
                          <pre className="mt-1 max-w-md overflow-x-auto whitespace-pre-wrap break-words rounded border border-slate-200 bg-slate-50 p-2 text-[10px] leading-4 text-slate-600">
                            {JSON.stringify(r.detail, null, 2)}
                          </pre>
                        )}
                      </>
                    ) : (
                      '-'
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-sm text-slate-600">
                    Tidak ada catatan pada rentang ini.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
