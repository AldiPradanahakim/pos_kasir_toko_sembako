import { useLiveQuery } from 'dexie-react-hooks';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api';
import Pagination, { potongHalaman } from '../../components/Pagination';
import { ActionBar, Alert, Button, Card, Input, Kosong } from '../../components/ui';
import { db } from '../../db';
import { parseUang } from '../../lib/format';
import { pullSync } from '../../sync';
import type { Product, StockRow } from '../../types';
import { normalisasi, TabelLaporan } from './tabel';

type BarisHitung = {
  id: number;
  nama: string;
  sistem: number;
  display: string;
};

/** Baris di-memo supaya mengetik di satu baris tidak me-render ulang ratusan produk. */
const BarisOpname = memo(function BarisOpname({
  baris,
  nilai,
  onUbah,
}: {
  baris: BarisHitung;
  nilai: string;
  onUbah: (id: number, nilai: string) => void;
}) {
  const selisih = nilai === '' ? null : parseUang(nilai) - baris.sistem;
  const geser = (delta: number) => {
    const dasar = nilai === '' ? baris.sistem : parseUang(nilai);
    onUbah(baris.id, String(Math.max(0, dasar + delta)));
  };

  return (
    <div className="flex flex-col gap-1.5 border-b border-slate-100 py-2.5 last:border-0 sm:flex-row sm:items-center sm:gap-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-slate-800">{baris.nama}</p>
        <p className="text-[11px] text-slate-500">
          Sistem: <b className="tabular-nums text-slate-700">{baris.display}</b>
        </p>
      </div>
      <div className="flex items-center gap-1.5">
        <Button
          variant="secondary"
          ukuran="sm"
          className="w-11 shrink-0 px-0 text-lg"
          aria-label={`Kurangi ${baris.nama}`}
          onClick={() => geser(-1)}
        >
          −
        </Button>
        <Input
          type="text"
          inputMode="numeric"
          className="!w-20 shrink-0 text-center font-semibold tabular-nums"
          placeholder={String(baris.sistem)}
          aria-label={`Stok fisik ${baris.nama}`}
          value={nilai}
          onChange={(e) => onUbah(baris.id, e.target.value)}
        />
        <Button
          variant="secondary"
          ukuran="sm"
          className="w-11 shrink-0 px-0 text-lg"
          aria-label={`Tambah ${baris.nama}`}
          onClick={() => geser(1)}
        >
          +
        </Button>
        <div className="ml-1 w-[88px] shrink-0 text-right">
          {selisih === null ? (
            <span className="text-[10px] text-slate-400">belum diisi</span>
          ) : (
            <span
              className={`inline-block rounded-full border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                selisih === 0
                  ? 'border-slate-200 bg-slate-100 text-slate-600'
                  : selisih > 0
                    ? 'border-teal-200 bg-teal-50 text-teal-800'
                    : 'border-accent-300 bg-accent-50 text-slate-900'
              }`}
            >
              {selisih > 0 ? `+${selisih}` : selisih} {selisih === 0 ? 'sesuai' : selisih > 0 ? 'lebih' : 'kurang'}
            </span>
          )}
        </div>
      </div>
    </div>
  );
});

export default function StokOpname() {
  const produk = useLiveQuery(() => db.products.toArray(), [], [] as Product[]);
  const stok = useLiveQuery(() => db.cachedStock.toArray(), [], [] as StockRow[]);

  const [cari, setCari] = useState('');
  const [halaman, setHalaman] = useState(1);
  const [perHalaman, setPerHalaman] = useState(20);
  const [fisik, setFisik] = useState<Record<number, string>>({});
  const [memuat, setMemuat] = useState(false);
  const [error, setError] = useState('');
  const [pesan, setPesan] = useState('');
  const [riwayat, setRiwayat] = useState<Record<string, unknown>[]>([]);
  const [errorRiwayat, setErrorRiwayat] = useState('');

  const semua = useMemo<BarisHitung[]>(() => {
    const peta = new Map(stok.map((s) => [s.product_id, s]));
    return produk
      .map((p) => {
        const s = peta.get(p.id);
        return {
          id: p.id,
          nama: p.name,
          sistem: s?.stok_base ?? 0,
          display: s?.display ?? '0',
        };
      })
      .sort((a, b) => Number(b.sistem !== 0) - Number(a.sistem !== 0) || a.nama.localeCompare(b.nama, 'id'));
  }, [produk, stok]);

  const terlihat = useMemo(() => {
    const q = cari.trim().toLowerCase();
    return q ? semua.filter((b) => b.nama.toLowerCase().includes(q)) : semua;
  }, [semua, cari]);

  /**
   * Halaman dijepit ke jumlah halaman yang ada: menyaring daftar bisa menyusutkan
   * hasil, dan nomor halaman yang tersimpan tidak boleh melewati ujungnya.
   */
  const jumlahHalaman = Math.max(1, Math.ceil(terlihat.length / perHalaman));
  const halamanAman = Math.min(halaman, jumlahHalaman);
  const halamanIni = potongHalaman(terlihat, halamanAman, perHalaman);

  const onUbah = useCallback((id: number, nilai: string) => {
    setFisik((lama) => {
      const baru = { ...lama };
      if (nilai.trim() === '') delete baru[id];
      else baru[id] = nilai;
      return baru;
    });
  }, []);

  const terisi = semua.filter((b) => fisik[b.id] !== undefined);
  const jumlahSelisih = terisi.filter((b) => parseUang(fisik[b.id]) !== b.sistem).length;

  const muatRiwayat = useCallback(async () => {
    setErrorRiwayat('');
    try {
      const { rows } = normalisasi(await api.get<unknown>('/stock-opnames'));
      // Opname terakhir dikirim sebagai objek bersarang; ratakan dan simpan hanya produk
      // yang memang sudah pernah diopname.
      setRiwayat(
        rows.flatMap(({ last_opname, ...r }) =>
          last_opname && typeof last_opname === 'object'
            ? [{ ...r, ...(last_opname as Record<string, unknown>) }]
            : [],
        ),
      );
    } catch (e) {
      setErrorRiwayat(e instanceof Error ? e.message : 'Gagal memuat riwayat stok opname');
      setRiwayat([]);
    }
  }, []);

  useEffect(() => {
    void muatRiwayat();
  }, [muatRiwayat]);

  async function simpan() {
    setError('');
    setPesan('');
    if (!terisi.length) {
      setError('Isi dulu stok fisik minimal satu produk.');
      return;
    }
    setMemuat(true);
    try {
      const hasil = await api.post<Record<string, unknown>>('/stock-opnames', {
        items: terisi.map((b) => ({ product_id: b.id, stok_fisik: parseUang(fisik[b.id]) })),
      });
      const jumlah = typeof hasil?.applied === 'number' ? hasil.applied : terisi.length;
      setPesan(`${jumlah} baris stok opname tersimpan.`);
      setFisik({});
      try {
        // Stok sistem berubah setelah penyesuaian; tarik ulang supaya angka di layar ikut benar.
        await pullSync();
      } catch {
        /* gagal sync bukan kegagalan simpan, salinan lokal menyusul */
      }
      await muatRiwayat();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menyimpan stok opname');
    } finally {
      setMemuat(false);
    }
  }

  return (
    <div className="space-y-3">
      {error && <Alert>{error}</Alert>}
      {pesan && <Alert tone="sukses">{pesan}</Alert>}

      <Card
        className="no-print"
        title={
          <span className="flex items-center gap-2">
            <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
            Hitung Stok Fisik
            <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600">
              {semua.length} produk
            </span>
          </span>
        }
      >
        <div className="space-y-2.5">
          <Input
            type="search"
            placeholder="Cari produk…"
            aria-label="Cari produk untuk dihitung"
            value={cari}
            onChange={(e) => {
              setCari(e.target.value);
              // Kata kunci baru = daftar baru; kembali ke halaman pertama.
              setHalaman(1);
            }}
            className="max-w-xs text-xs sm:text-sm"
          />
          {semua.length === 0 ? (
            <Kosong>Data produk lokal masih kosong.</Kosong>
          ) : terlihat.length === 0 ? (
            <Kosong>Tidak ada produk yang cocok dengan "{cari.trim()}".</Kosong>
          ) : (
            <div>
              {halamanIni.map((b) => (
                <BarisOpname key={b.id} baris={b} nilai={fisik[b.id] ?? ''} onUbah={onUbah} />
              ))}
              <Pagination
                total={terlihat.length}
                halaman={halamanAman}
                perHalaman={perHalaman}
                onHalaman={setHalaman}
                onPerHalaman={(n) => {
                  setPerHalaman(n);
                  setHalaman(1);
                }}
              />
            </div>
          )}
        </div>
      </Card>

      <Card
        title={
          <span className="flex items-center gap-2">
            <span className="h-3.5 w-[3px] rounded-full bg-accent-500" />
            Riwayat Stok Opname
          </span>
        }
        actions={
          <Button variant="secondary" ukuran="sm" onClick={() => void muatRiwayat()}>
            Muat ulang
          </Button>
        }
      >
        {errorRiwayat ? (
          <Alert>{errorRiwayat}</Alert>
        ) : (
          <TabelLaporan rows={riwayat} kosong="Belum ada opname tersimpan." />
        )}
      </Card>

      <ActionBar className="no-print">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            className="w-full sm:w-auto"
            ukuran="lg"
            onClick={() => void simpan()}
            disabled={memuat || terisi.length === 0}
          >
            {memuat ? 'Menyimpan…' : `Simpan Stok Opname (${terisi.length})`}
          </Button>
          <p className="text-[11px] text-slate-500">
            {terisi.length === 0
              ? 'Hanya baris yang diisi yang disimpan.'
              : `${terisi.length} baris terisi, ${jumlahSelisih} berselisih.`}
          </p>
        </div>
      </ActionBar>
    </div>
  );
}
