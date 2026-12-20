import { Button, Card } from './ui';
import { formatTanggalJam, rupiah } from '../lib/format';
import { cetakHalaman } from '../lib/print';
import type { Shift } from '../types';

/**
 * Laporan satu tutup kas: modal awal, uang masuk tunai, uang seharusnya di laci,
 * uang fisik, dan selisihnya. Tidak menampilkan omzet, laba, atau pengeluaran.
 */
export default function LaporanTutupKas({ shift, onTutup }: { shift: Shift; onTutup?: () => void }) {
  const selisih = shift.selisih ?? 0;
  const buka = !shift.ditutup_pada;
  return (
    <div className="area-laporan space-y-3">
      <Card
        className="print:border-slate-300 print:shadow-none"
        title={`Laporan Tutup Kas — ${shift.user_name ?? `#${shift.user_id}`}`}
        actions={
          <div className="no-print flex flex-wrap justify-end gap-2">
            {onTutup && (
              <Button variant="ghost" onClick={onTutup}>
                Tutup
              </Button>
            )}
            <Button variant="secondary" onClick={() => void cetakHalaman()}>
              Cetak
            </Button>
          </div>
        }
      >
        <div className="space-y-2 text-sm">
          <Baris label="Kasir" nilai={shift.user_name ?? `#${shift.user_id}`} />
          <Baris label="Kas dibuka" nilai={formatTanggalJam(shift.dibuka_pada)} />
          <Baris label="Kas ditutup" nilai={buka ? 'Masih buka' : formatTanggalJam(shift.ditutup_pada)} />
          <div className="my-2 border-t border-slate-100" />
          <Baris label="Modal awal" nilai={rupiah(shift.modal_awal)} />
          <Baris label="Uang masuk (tunai)" nilai={`+ ${rupiah(shift.kas_masuk ?? 0)}`} />
          <Baris label="Uang seharusnya di laci" nilai={rupiah(shift.kas_seharusnya ?? 0)} />
          <Baris
            label="Uang fisik dihitung"
            nilai={shift.uang_fisik === null || shift.uang_fisik === undefined ? '—' : rupiah(shift.uang_fisik)}
          />
          <div
            className={`flex items-center justify-between rounded-md border px-3 py-2 print:border-0 print:bg-transparent ${
              selisih === 0 ? 'border-teal-200 bg-teal-50' : 'border-accent-300 bg-accent-50'
            }`}
          >
            <span className="font-semibold text-slate-900">Selisih</span>
            <span
              className={`text-xl font-bold tabular-nums print:text-black ${
                selisih === 0 ? 'text-teal-800' : 'text-slate-900'
              }`}
            >
              {rupiah(selisih)}
            </span>
          </div>
          <p className="text-xs text-slate-600">
            {selisih === 0
              ? 'Uang fisik sama dengan hitungan sistem.'
              : selisih < 0
                ? 'Uang fisik kurang dari hitungan sistem: periksa kembalian atau uang yang belum dicatat.'
                : 'Uang fisik lebih dari hitungan sistem: periksa uang masuk yang belum dicatat atau kelebihan kembalian.'}
          </p>
          <div className="my-2 border-t border-slate-100" />
          <Baris label="Jumlah transaksi" nilai={String(shift.transaksi ?? 0)} />
          <Baris label="Barang terjual (qty)" nilai={String(shift.items ?? 0)} />
          {shift.catatan && <Baris label="Catatan" nilai={shift.catatan} />}
        </div>
      </Card>
    </div>
  );
}

function Baris({ label, nilai }: { label: string; nilai: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="shrink-0 text-slate-600">{label}</span>
      <span className="min-w-0 break-words text-right font-semibold tabular-nums text-slate-900">{nilai}</span>
    </div>
  );
}
