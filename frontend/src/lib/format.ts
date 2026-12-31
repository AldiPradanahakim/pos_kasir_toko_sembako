import type { Sapaan } from '../types';

export const rupiah = (n: number | null | undefined): string =>
  'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID');

/** Label pilihan sapaan pelanggan; hanya sapaan yang dipilih yang dicetak di struk. */
const LABEL_SAPAAN: Record<Sapaan, string> = { tuan: 'Tuan', nyonya: 'Nyonya', toko: 'Toko' };

/** Terima nilai sapaan dari form/backup lama; nilai tak dikenal dianggap kosong. */
export const normalisasiSapaan = (nilai: unknown): Sapaan | null => {
  const s = String(nilai ?? '').trim().toLowerCase();
  return s === 'tuan' || s === 'nyonya' || s === 'toko' ? s : null;
};

export const labelSapaan = (nilai?: string | null): string | null => {
  const s = normalisasiSapaan(nilai);
  return s ? LABEL_SAPAAN[s] : null;
};

/**
 * Baris pelanggan di struk: hanya sapaan yang dipilih yang menjadi label (Tuan/Nyonya/Toko),
 * bukan ketiganya. Sapaan boleh kosong (label netral "Pelanggan"); nama boleh kosong dan
 * struk tetap dicetak tanpa baris pelanggan.
 */
export const barisPelangganStruk = (
  nama?: string | null,
  sapaan?: string | null,
): { label: string; nilai: string } | null => {
  const nilai = (nama ?? '').trim();
  if (!nilai) return null;
  return { label: labelSapaan(sapaan) ?? 'Pelanggan', nilai };
};

const pad = (n: number, len = 2) => String(n).padStart(len, '0');

/** 'YYYY-MM-DD' di zona waktu perangkat (Asia/Jakarta). */
export const tanggalLokal = (d: Date = new Date()): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Nomor struk sementara sebelum tersinkron: OFF-<yyyymmddhhmmss> */
export const nomorOffline = (d: Date = new Date()): string =>
  `OFF-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(
    d.getSeconds(),
  )}`;

export const formatTanggalJam = (iso: string | null | undefined): string => {
  if (!iso) return '-';
  const d = new Date(iso.includes('T') || iso.includes('Z') ? iso : iso.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const formatTanggal = (iso: string | null | undefined): string => {
  if (!iso) return '-';
  const d = new Date(iso.includes('T') || iso.includes('Z') ? iso : iso.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

/**
 * Tampilan stok enak dibaca, mis. "3 dus 12 pcs" atau "4 dus 1 renceng".
 * Pakai satuan terbesar yang muat; sisa ditampilkan dalam satuan terkecil.
 * Produk yang tidak punya satuan isi 1 (mis. hanya renceng & dus) memakai satuan
 * terkecilnya sebagai satuan sisa, bukan kata "base".
 */
export const displayStok = (
  stokBase: number,
  units: { unit_name: string; isi: number }[],
  baseUnitName?: string,
): string => {
  const neg = stokBase < 0 ? '-' : '';
  const abs = Math.abs(Math.round(stokBase));
  const valid = units.filter((u) => u.isi > 0);
  if (!valid.length) return `${neg}${abs} ${baseUnitName ?? ''}`.trim();
  const terkecil = [...valid].sort((a, b) => a.isi - b.isi)[0];
  const base = valid.find((u) => u.isi === 1) ?? terkecil;
  const baseName = base.unit_name;
  const baseIsi = base.isi;
  const pecahan = (sisa: number) =>
    sisa % baseIsi === 0 ? `${sisa / baseIsi} ${baseName}` : `${sisa} ${baseUnitName ?? baseName}`;
  const big = valid.filter((u) => u.isi > base.isi && u.isi <= abs).sort((a, b) => b.isi - a.isi)[0];
  if (!big) {
    if (base.isi > 1 && abs >= base.isi) {
      const whole = Math.floor(abs / base.isi);
      const rest = abs % base.isi;
      return rest ? `${neg}${whole} ${base.unit_name} ${rest} ${baseName}` : `${neg}${whole} ${base.unit_name}`;
    }
    return `${neg}${abs} ${baseName}`;
  }
  const whole = Math.floor(abs / big.isi);
  const rest = abs % big.isi;
  if (!rest) return `${neg}${whole} ${big.unit_name}`;
  const restTeks = pecahan(rest);
  return `${neg}${whole} ${big.unit_name} ${restTeks}`;
};

export const labelMetode = (m: string): string => ({ tunai: 'Tunai' })[m] ?? m;

/** Qty kolom struk: hilangkan nol di belakang koma supaya rata kanan (1 → "1", 0.5 → "0.5"). */
export const qtyStruk = (n: number): string => {
  const v = Number.isFinite(n) ? n : 0;
  return (Math.round(v * 100) / 100).toFixed(2).replace(/\.?0+$/, '');
};

/** Singkatan satuan untuk struk: inisial master (mis. "d" untuk dus); jatuh ke nama lengkap. */
export const singkatSatuan = (unitName: string, inisial?: string | null): string =>
  (inisial ?? '').trim() || unitName;

/**
 * Qty + satuan singkat untuk kolom qty struk, mis. "1 d", "2 r", "0.5 1/2 kg".
 * Satuan yang namanya sudah memuat takaran (mis. "1/4 kg", "1/2 kg") tidak diberi
 * angka qty di depannya saat qty = 1: dicetak "1/4 kg", bukan "1 1/4 kg".
 */
export const qtySatuanStruk = (qty: number, unitName: string, inisial?: string | null): string => {
  const satuan = singkatSatuan(unitName, inisial);
  if (Math.abs(qty - 1) < 1e-9 && /^1[\s/]/.test(satuan)) return satuan;
  return `${qtyStruk(qty)} ${satuan}`;
};

/** Ubah "1.500" / "1500" jadi integer rupiah; kosong = 0. */
export const parseUang = (v: string): number => {
  const digits = v.replace(/[^\d]/g, '');
  return digits ? parseInt(digits, 10) : 0;
};
