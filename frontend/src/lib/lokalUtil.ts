import { db, type DbShift } from '../db';
import type { AuthUser } from '../types';

export class LocalError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
  }
}

export const gagal = (status: number, message: string): never => {
  throw new LocalError(status, message);
};

export const bulat = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isInteger(v) ? v : null;
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) return parseInt(v.trim(), 10);
  return null;
};

export const teks = (v: unknown): string | null => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
};

export const boole = (v: unknown, dflt = true): boolean => {
  if (v === undefined || v === null || v === '') return dflt;
  if (typeof v === 'boolean') return v;
  if (v === 'true' || v === '1' || v === 1) return true;
  if (v === 'false' || v === '0' || v === 0) return false;
  return dflt;
};

export const uuidV4 = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

const pad = (n: number, len = 2) => String(n).padStart(len, '0');

/** Tanggal 'YYYY-MM-DD' menurut jam perangkat (dipakai seluruh aplikasi sebagai tanggal lokal). */
export const tanggalDariDate = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const todayLokal = (): string => tanggalDariDate(new Date());

export const monthStartLokal = (): string => `${todayLokal().slice(0, 7)}-01`;

/** Ubah ISO timestamp (atau tanggal) menjadi 'YYYY-MM-DD' lokal. */
export function tanggalLokalDari(v: string | Date | null | undefined): string | null {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return null;
  return tanggalDariDate(d);
}

/** Jam 'HH:MM' lokal dari ISO timestamp. */
export function jamLokalDari(iso: string | null | undefined): string {
  if (!iso) return '00:00';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '00:00';
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function dateOrNull(v: unknown): string | null {
  const s = teks(v);
  if (!s) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null;
}

export function limitOf(v: unknown, dflt = 200, max = 1000): number {
  const n = bulat(v);
  if (n === null || n <= 0) return dflt;
  return Math.min(n, max);
}

/** Pengguna sesi aktif (dipakai jejak audit & mutasi stok). */
export function sesiPengguna(): { id: number; name: string; role: 'kasir' | 'superadmin' } {
  try {
    const raw = sessionStorage.getItem('th_user');
    const u = raw ? (JSON.parse(raw) as AuthUser) : null;
    if (u) return { id: u.id, name: u.name, role: u.role === 'superadmin' ? 'superadmin' : 'kasir' };
  } catch {
    /* abaikan */
  }
  return { id: 1, name: 'Admin', role: 'superadmin' };
}

export async function shiftTerbukaLokal(): Promise<DbShift | undefined> {
  return db.shifts.where('status').equals('buka').first();
}

/** Catat audit tanpa pernah menggagalkan aksi utama. */
export async function catatAudit(
  aksi: string,
  entitas: string,
  entitasId: number | null = null,
  detail: unknown = null,
): Promise<void> {
  try {
    const u = sesiPengguna();
    await db.auditLogs.add({
      created_at: new Date().toISOString(),
      user_id: u.id,
      user_name: u.name,
      aksi,
      entitas,
      entitas_id: entitasId,
      detail: detail ?? null,
      ip: null,
    });
  } catch {
    /* audit tidak boleh menggagalkan pekerjaan kasir */
  }
}

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  const berbahaya = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s);
  const isi = berbahaya ? `'${s}` : s;
  return /[",\r\n]/.test(isi) ? `"${isi.replaceAll('"', '""')}"` : isi;
}

/** CSV UTF-8 BOM + CRLF, sama seperti server lama. */
export function buildCsv(header: unknown[], rows: unknown[][]): string {
  return `\uFEFF${[header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
