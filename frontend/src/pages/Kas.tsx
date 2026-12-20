import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import LaporanTutupKas from '../components/LaporanTutupKas';
import { Alert, Button, Card, Kosong, Stat } from '../components/ui';
import { formatTanggalJam, rupiah } from '../lib/format';
import type { Shift } from '../types';

/**
 * Riwayat kas: satu baris = satu buka-tutup kas satu kasir.
 *
 * Halaman ini khusus superadmin (menu dan rutenya pun dikunci begitu), karena isinya
 * pemeriksaan uang semua kasir. Kasir tidak memakainya: dia melihat hasil tutup kasnya
 * sendiri sekali di layar kasir, tepat setelah menekan "Tutup Kas".
 */
export default function Kas() {
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState<Shift[] | null>(null);
  const [error, setError] = useState('');

  const dipilihId = Number(params.get('shift')) || null;

  useEffect(() => {
    let batal = false;
    api
      .get<Shift[]>('/shifts?limit=100')
      .then((data) => {
        if (!batal) setRows(data);
      })
      .catch((e) => {
        if (batal) return;
        setRows([]);
        setError(e instanceof Error ? e.message : 'Gagal memuat riwayat kas');
      });
    return () => {
      batal = true;
    };
  }, []);

  /**
   * Baris yang sedang dibuka diambil ulang satu per satu (`GET /shifts/:id`) karena
   * rincian uang yang dipakai hanya dikirim di detail, bukan di daftar. Daftar sengaja
   * tetap ringan: satu baris per shift, tanpa puluhan baris kas di dalamnya.
   */
  const dipilih = useMemo(
    () => (rows ?? []).find((r) => r.id === dipilihId) ?? null,
    [rows, dipilihId],
  );
  const [detail, setDetail] = useState<Shift | null>(null);

  useEffect(() => {
    if (!dipilihId) {
      setDetail(null);
      return;
    }
    let batal = false;
    api
      .get<Shift>(`/shifts/${dipilihId}`)
      .then((d) => {
        if (!batal) setDetail(d);
      })
      .catch((e) => {
        if (batal) return;
        setDetail(null);
        setError(e instanceof Error ? e.message : 'Gagal memuat rincian kas');
      });
    return () => {
      batal = true;
    };
  }, [dipilihId]);

  /**
   * Ringkasan hanya menghitung shift yang SUDAH ditutup. Shift yang masih berjalan
   * sengaja dilewati: selisihnya belum ada (uang fisik belum dihitung), jadi
   * memasukkannya membuat angka selisih terlihat bertentangan dengan tabel.
   */
  const tertutup = (rows ?? []).filter((r) => r.ditutup_pada);
  const total = tertutup.reduce(
    (a, r) => ({
      omzet: a.omzet + (r.omzet ?? 0),
      transaksi: a.transaksi + (r.transaksi ?? 0),
      items: a.items + (r.items ?? 0),
      selisih: a.selisih + (r.selisih ?? 0),
    }),
    { omzet: 0, transaksi: 0, items: 0, selisih: 0 },
  );

  function pilih(id: number) {
    setParams({ shift: String(id) }, { replace: true });
  }

  return (
    <div className="mx-auto max-w-5xl space-y-3">
      <div className="no-print flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">Riwayat Kas</h1>
          <p className="mt-0.5 text-xs text-slate-600">
            Modal, uang seharusnya, uang fisik, dan selisih tiap tutup kas.
          </p>
        </div>
        <Link
          to="/kasir"
          className="inline-flex min-h-sentuh shrink-0 items-center rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          ← Kasir
        </Link>
      </div>

      {error && <Alert>{error}</Alert>}

      {rows === null ? (
        <Card>
          <Kosong>Memuat riwayat kas…</Kosong>
        </Card>
      ) : !rows.length ? (
        <Card>
          <Kosong>Belum ada kas yang ditutup.</Kosong>
        </Card>
      ) : (
        <>
          <div className="no-print grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat
              label={`Omzet ${tertutup.length} kas tertutup`}
              nilai={rupiah(total.omzet)}
              hint={rows.length > tertutup.length ? `${rows.length - tertutup.length} kas masih buka` : undefined}
              tone="hijau"
              className="border-l-[3px] border-l-teal-700"
            />
            <Stat label="Transaksi" nilai={total.transaksi} className="border-l-[3px] border-l-slate-400" />
            <Stat label="Barang terjual" nilai={total.items} className="border-l-[3px] border-l-slate-400" />
            <Stat
              label="Total selisih"
              nilai={rupiah(total.selisih)}
              tone={total.selisih === 0 ? 'netral' : 'kuning'}
              className={`border-l-[3px] ${total.selisih === 0 ? 'border-l-slate-400' : 'border-l-accent-500'}`}
            />
          </div>

          <Card className={dipilih ? 'no-print' : ''} padat>
            {/* HP: kartu ringkas per shift; tabel 11 kolom hanya dari md ke atas. */}
            <div className="space-y-1.5 p-2.5 md:hidden">
              {rows.map((r) => {
                const buka = !r.ditutup_pada;
                const selisih = r.selisih ?? null;
                return (
                  <div
                    key={r.id}
                    className={`min-w-0 rounded-md border border-slate-200 border-l-[3px] bg-white p-2.5 ${
                      r.id === dipilihId
                        ? 'border-teal-500 border-l-teal-700 bg-teal-50/50'
                        : buka
                          ? 'border-l-accent-500'
                          : 'border-l-teal-700/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold text-slate-800">
                          {r.user_name ?? `#${r.user_id}`}
                        </p>
                        <p className="text-[11px] text-slate-600">
                          {formatTanggalJam(r.dibuka_pada)}
                          {buka ? ' · masih buka' : ` → ${formatTanggalJam(r.ditutup_pada)}`}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
                          buka
                            ? 'border-accent-300 bg-accent-50 text-slate-900'
                            : 'border-teal-200 bg-teal-50 text-teal-800'
                        }`}
                      >
                        {buka ? 'Buka' : 'Tutup'}
                      </span>
                    </div>
                    <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px]">
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-600">Omzet</dt>
                        <dd className="font-medium tabular-nums">{rupiah(r.omzet ?? 0)}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-600">Selisih</dt>
                        <dd
                          className={`font-semibold tabular-nums ${
                            selisih === null ? 'text-slate-500' : selisih === 0 ? 'text-teal-800' : 'text-slate-900'
                          }`}
                        >
                          {selisih === null ? '—' : rupiah(selisih)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-600">Modal</dt>
                        <dd className="tabular-nums">{rupiah(r.modal_awal)}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-600">Seharusnya</dt>
                        <dd className="tabular-nums">{rupiah(r.kas_seharusnya ?? 0)}</dd>
                      </div>
                    </dl>
                    <div className="mt-1 flex justify-end">
                      <Button variant="secondary" ukuran="sm" onClick={() => pilih(r.id)}>
                        Lihat rincian
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="tabel-scroll hidden md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/60 text-left text-[11px] uppercase tracking-wide text-slate-500">
                    <th className="px-3 py-2 font-semibold">Kasir</th>
                    <th className="px-3 py-2 font-semibold">Buka</th>
                    <th className="px-3 py-2 font-semibold">Tutup</th>
                    <th className="px-3 py-2 text-right font-semibold">Modal</th>
                    <th className="px-3 py-2 text-right font-semibold">Masuk</th>
                    <th className="px-3 py-2 text-right font-semibold">Keluar</th>
                    <th className="px-3 py-2 text-right font-semibold">Seharusnya</th>
                    <th className="px-3 py-2 text-right font-semibold">Fisik</th>
                    <th className="px-3 py-2 text-right font-semibold">Selisih</th>
                    <th className="px-3 py-2 text-right font-semibold">Omzet</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const buka = !r.ditutup_pada;
                    return (
                      <tr
                        key={r.id}
                        className={`border-b border-slate-100 last:border-0 hover:bg-slate-50/60 ${
                          r.id === dipilihId ? 'bg-teal-50/70' : ''
                        }`}
                      >
                        <td className="px-3 py-2 font-medium text-slate-800">{r.user_name ?? `#${r.user_id}`}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums text-slate-600">
                          {formatTanggalJam(r.dibuka_pada)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums text-slate-600">
                          {buka ? (
                            <span className="rounded-full border border-accent-300 bg-accent-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-900">
                              masih buka
                            </span>
                          ) : (
                            formatTanggalJam(r.ditutup_pada)
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{rupiah(r.modal_awal)}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                          {rupiah(r.kas_masuk ?? 0)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-800">
                          {rupiah(r.kas_keluar ?? 0)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                          {rupiah(r.kas_seharusnya ?? 0)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                          {r.uang_fisik === null || r.uang_fisik === undefined ? '—' : rupiah(r.uang_fisik)}
                        </td>
                        <td
                          className={`whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums ${
                            r.selisih === null || r.selisih === undefined
                              ? 'text-slate-500'
                              : r.selisih === 0
                                ? 'text-teal-800'
                                : 'text-slate-900'
                          }`}
                        >
                          {r.selisih === null || r.selisih === undefined ? '—' : rupiah(r.selisih)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                          {rupiah(r.omzet ?? 0)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right">
                          <Button variant="ghost" ukuran="sm" onClick={() => pilih(r.id)}>
                            Lihat
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          {dipilih && (
            <LaporanTutupKas
              shift={detail ?? dipilih}
              onTutup={() => setParams({}, { replace: true })}
            />
          )}
        </>
      )}
    </div>
  );
}
