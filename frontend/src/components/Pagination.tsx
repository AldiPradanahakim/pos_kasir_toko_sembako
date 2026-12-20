import { Button, Select } from './ui';

/** Potongan satu halaman. Dipakai bersama `Pagination` supaya daftar dan penghitungnya tidak pernah beda. */
export function potongHalaman<T>(items: T[], halaman: number, perHalaman: number): T[] {
  const mulai = (Math.max(1, halaman) - 1) * perHalaman;
  return items.slice(mulai, mulai + perHalaman);
}

/**
 * Pengendali halaman daftar panjang. Kembalikan `null` kalau isinya masih muat dalam satu
 * halaman terkecil — kontrol halaman yang tidak berguna hanya menambah tinggi layar.
 */
export default function Pagination({
  total,
  halaman,
  perHalaman,
  onHalaman,
  onPerHalaman,
  pilihanPerHalaman = [10, 20, 50],
}: {
  total: number;
  /** 1-based. Nilai di luar rentang dijepit, bukan ditolak. */
  halaman: number;
  perHalaman: number;
  onHalaman: (h: number) => void;
  onPerHalaman?: (n: number) => void;
  pilihanPerHalaman?: number[];
}): JSX.Element | null {
  if (total <= pilihanPerHalaman[0]) return null;

  const jumlahHalaman = Math.max(1, Math.ceil(total / perHalaman));
  const hal = Math.min(Math.max(1, halaman), jumlahHalaman);
  const mulai = (hal - 1) * perHalaman;
  const akhir = Math.min(mulai + perHalaman, total);

  return (
    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
      <p className="text-[11px] tabular-nums text-slate-600">
        {mulai + 1}–{akhir} dari {total}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        {onPerHalaman && (
          <label className="flex items-center gap-1.5 text-[11px] text-slate-600">
            Per hal.
            <Select
              className="!w-auto text-xs"
              aria-label="Jumlah baris per halaman"
              value={String(perHalaman)}
              onChange={(e) => onPerHalaman(Number(e.target.value))}
            >
              {pilihanPerHalaman.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </label>
        )}
        <Button
          variant="secondary"
          ukuran="sm"
          className="min-w-sentuh px-2.5"
          aria-label="Halaman sebelumnya"
          onClick={() => onHalaman(hal - 1)}
          disabled={hal <= 1}
        >
          ‹
        </Button>
        <span className="px-1 text-[11px] font-medium tabular-nums text-slate-700">
          {hal} / {jumlahHalaman}
        </span>
        <Button
          variant="secondary"
          ukuran="sm"
          className="min-w-sentuh px-2.5"
          aria-label="Halaman berikutnya"
          onClick={() => onHalaman(hal + 1)}
          disabled={hal >= jumlahHalaman}
        >
          ›
        </Button>
      </div>
    </div>
  );
}
