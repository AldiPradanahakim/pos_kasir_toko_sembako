import type { DbReceipt } from '../db';
import type { SettingsMap } from '../types';
import { strukEscPos, ujiCetakEscPos } from './escpos';

/**
 * Transport + konfigurasi printer thermal 58mm.
 *
 * Di APK Android, `window.AndroidEscPos` disuntikkan native dan menyediakan koneksi
 * Bluetooth SPP serta WiFi (TCP 9100) untuk mengirim byte ESC/POS. Di browser biasa
 * bridge ini tidak ada, jadi `thermalDidukung()` bernilai `false` dan aplikasi jatuh
 * ke dialog cetak bawaan.
 */

declare global {
  interface Window {
    AndroidEscPos?: {
      status?: () => string;
      mintaIzinBluetooth?: () => string;
      daftarBluetooth?: () => string;
      cetakBluetooth?: (alamat: string, base64: string) => string;
      cetakWifi?: (host: string, port: number, base64: string) => string;
      cariWifi?: () => string;
    };
  }
}

export type ModePrinter = 'bluetooth' | 'wifi';

export interface KonfigurasiPrinter {
  mode: ModePrinter;
  nama?: string;
  alamat?: string;
  host?: string;
  port?: number;
}

export interface PerangkatBluetooth {
  nama: string;
  alamat: string;
}

export interface HasilCetak {
  ok: boolean;
  error?: string;
}

const KEY_PRINTER = 'th_printer';

export function thermalDidukung(): boolean {
  return typeof window !== 'undefined' && !!window.AndroidEscPos;
}

export function bacaKonfigurasiPrinter(): KonfigurasiPrinter | null {
  if (typeof window === 'undefined') return null;
  try {
    const mentah = localStorage.getItem(KEY_PRINTER);
    if (!mentah) return null;
    const k = JSON.parse(mentah) as KonfigurasiPrinter;
    if (!k || (k.mode !== 'bluetooth' && k.mode !== 'wifi')) return null;
    return k;
  } catch {
    return null;
  }
}

export function simpanKonfigurasiPrinter(k: KonfigurasiPrinter): void {
  try {
    localStorage.setItem(KEY_PRINTER, JSON.stringify(k));
  } catch {
    /* penyimpanan diblokir: abaikan */
  }
}

export function hapusKonfigurasiPrinter(): void {
  try {
    localStorage.removeItem(KEY_PRINTER);
  } catch {
    /* abaikan */
  }
}

/**
 * Minta izin Bluetooth runtime (Android 12+). Memunculkan dialog sistem bila belum diberikan.
 * Mengembalikan `true` bila izin sudah diberikan, `false` bila dialog baru saja diminta —
 * pemanggil harus meminta pengguna mengetuk "Pindai" lagi setelah mengizinkan.
 */
export function mintaIzinBluetooth(): boolean {
  const jembatan = window.AndroidEscPos;
  if (!jembatan?.mintaIzinBluetooth) return false;
  const hasil = JSON.parse(jembatan.mintaIzinBluetooth()) as { ok?: boolean };
  return hasil.ok === true;
}

export async function daftarPerangkatBluetooth(): Promise<PerangkatBluetooth[]> {
  const jembatan = window.AndroidEscPos;
  if (!jembatan?.daftarBluetooth) {
    throw new Error('Printer thermal tidak tersedia di perangkat ini.');
  }
  const hasil = JSON.parse(jembatan.daftarBluetooth()) as {
    ok?: boolean;
    error?: string;
    perangkat?: PerangkatBluetooth[];
  };
  if (!hasil.ok) throw new Error(hasil.error || 'Gagal memindai perangkat Bluetooth.');
  return hasil.perangkat ?? [];
}

/** Pindai jaringan WiFi untuk printer ESC/POS (port 9100). Melempar Error bila tidak ketemu. */
export async function cariPrinterWifi(): Promise<string> {
  const jembatan = window.AndroidEscPos;
  if (!jembatan?.cariWifi) {
    throw new Error('Printer thermal tidak tersedia di perangkat ini.');
  }
  const hasil = JSON.parse(jembatan.cariWifi()) as { ok?: boolean; host?: string; error?: string };
  if (!hasil.ok) throw new Error(hasil.error || 'Gagal mencari printer WiFi.');
  return hasil.host ?? '';
}

function uint8KeBase64(bytes: Uint8Array): string {
  let biner = '';
  for (let i = 0; i < bytes.length; i++) biner += String.fromCharCode(bytes[i]);
  return btoa(biner);
}

export async function cetakBase64(base64: string, k: KonfigurasiPrinter): Promise<HasilCetak> {
  const jembatan = window.AndroidEscPos;
  if (!jembatan) return { ok: false, error: 'Printer thermal tidak tersedia.' };
  const mentah = k.mode === 'bluetooth' ? jembatan.cetakBluetooth : jembatan.cetakWifi;
  if (typeof mentah !== 'function') return { ok: false, error: 'Printer thermal tidak tersedia.' };
  if (k.mode === 'bluetooth' && !k.alamat) return { ok: false, error: 'Konfigurasi printer belum lengkap.' };
  if (k.mode === 'wifi' && !k.host) return { ok: false, error: 'Konfigurasi printer belum lengkap.' };
  const hasil = JSON.parse(
    k.mode === 'bluetooth' ? jembatan.cetakBluetooth!(k.alamat!, base64) : jembatan.cetakWifi!(k.host!, k.port ?? 9100, base64),
  ) as { ok?: boolean; error?: string };
  if (!hasil.ok) return { ok: false, error: hasil.error || 'Gagal mencetak.' };
  return { ok: true };
}

export async function cetakStruk(
  data: DbReceipt,
  setting: SettingsMap | null | undefined,
  opts: { tanpaBayar?: boolean } = {},
): Promise<HasilCetak> {
  const k = bacaKonfigurasiPrinter();
  if (!k) return { ok: false, error: 'Printer belum dikonfigurasi.' };
  return cetakBase64(uint8KeBase64(strukEscPos(data, setting, opts)), k);
}

export async function ujiCetak(k: KonfigurasiPrinter): Promise<HasilCetak> {
  return cetakBase64(uint8KeBase64(ujiCetakEscPos()), k);
}
