import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { db, type DbShift } from '../db';
import type { KasShift, Shift } from '../types';

/**
 * Shift kas lokal: disimpan di Dexie, penanda "kas sedang terbuka" di localStorage
 * supaya header/drawer di semua halaman langsung tahu statusnya.
 */
const KEY = 'th_shift';

export interface ShiftLokal {
  id: number | null;
  dibuka_pada: string;
  modal_awal: number;
  kas_seharusnya?: number;
  kas_masuk?: number;
  kas_keluar?: number;
  transaksi?: number;
  omzet?: number;
  items?: number;
  ditutup_pada?: string | null;
  uang_fisik?: number | null;
  selisih?: number | null;
  catatan?: string | null;
  user_id?: number;
  user_name?: string;
  rincian?: KasShift[];
}

const baca = (): ShiftLokal | null => {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as ShiftLokal) : null;
  } catch {
    return null;
  }
};

let adaShiftLokal = baca() !== null;
const pendengarShift = new Set<() => void>();

const tulis = (s: ShiftLokal | null) => {
  const sebelumnyaAda = adaShiftLokal;
  if (s) localStorage.setItem(KEY, JSON.stringify(s));
  else localStorage.removeItem(KEY);
  adaShiftLokal = s !== null;
  if (adaShiftLokal !== sebelumnyaAda) {
    for (const f of pendengarShift) f();
    window.dispatchEvent(new Event('th-shift-berubah'));
  }
};

async function lengkapkan(row: DbShift): Promise<Shift> {
  const id = Number(row.id);
  const sales = (await db.sales.where('shift_id').equals(id).toArray()).filter((s) => s.status === 'selesai');
  const saleIds = new Set(sales.map((s) => Number(s.id)));
  const items = (await db.saleItems.toArray())
    .filter((it) => saleIds.has(it.sale_id))
    .reduce((total, it) => total + it.qty, 0);
  const kasMasuk = sales.reduce((total, s) => total + s.total, 0);
  const kasKeluar = 0;
  return {
    id,
    user_id: row.user_id,
    user_name: row.user_name,
    dibuka_pada: row.dibuka_pada,
    modal_awal: row.modal_awal,
    ditutup_pada: row.ditutup_pada,
    uang_fisik: row.uang_fisik,
    selisih: row.selisih,
    catatan: row.catatan,
    kas_masuk: kasMasuk,
    kas_keluar: kasKeluar,
    kas_seharusnya: row.modal_awal + kasMasuk - kasKeluar,
    transaksi: sales.length,
    items,
    rincian: [],
  };
}

function keLokal(s: Shift): ShiftLokal {
  return {
    id: s.id,
    dibuka_pada: s.dibuka_pada,
    modal_awal: s.modal_awal,
    kas_seharusnya: s.kas_seharusnya,
    kas_masuk: s.kas_masuk,
    kas_keluar: s.kas_keluar,
    transaksi: s.transaksi,
    omzet: s.omzet,
    items: s.items,
    ditutup_pada: s.ditutup_pada,
    uang_fisik: s.uang_fisik,
    selisih: s.selisih,
    catatan: s.catatan,
    user_id: s.user_id,
    user_name: s.user_name,
    rincian: s.rincian ?? [],
  };
}

export async function shiftAktifLokal(): Promise<{ db: DbShift; lengkap: Shift } | null> {
  const row = await db.shifts.where('status').equals('buka').first();
  if (!row) return null;
  return { db: row, lengkap: await lengkapkan(row) };
}

export async function pastikanShiftTerdaftar(): Promise<void> {
  // Shift sepenuhnya lokal; tidak ada pendaftaran ke server.
}

export function useShift() {
  const [shift, setShift] = useState<ShiftLokal | null>(baca);
  const [memuat, setMemuat] = useState(true);
  const [error, setError] = useState('');

  const muat = useCallback(async () => {
    setMemuat(true);
    setError('');
    try {
      const aktif = await shiftAktifLokal();
      if (aktif) {
        const lokal = keLokal(aktif.lengkap);
        tulis(lokal);
        setShift(lokal);
      } else {
        tulis(null);
        setShift(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat status kas');
    } finally {
      setMemuat(false);
    }
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  useEffect(() => {
    const muatUlang = () => {
      void muat();
    };
    window.addEventListener('th-shift-berubah', muatUlang);
    return () => window.removeEventListener('th-shift-berubah', muatUlang);
  }, [muat]);

  const buka = useCallback(async (modalAwal: number): Promise<Shift> => {
    setError('');
    if (!Number.isInteger(modalAwal) || modalAwal < 0) throw new Error('Modal awal harus bilangan bulat >= 0');
    const sudah = await db.shifts.where('status').equals('buka').first();
    if (sudah) throw new Error('Kas sudah dibuka. Tutup kas dulu sebelum membuka lagi.');
    const userRaw = sessionStorage.getItem('th_user');
    let userId = 1;
    let userName = 'Admin';
    try {
      const u = userRaw ? (JSON.parse(userRaw) as { id: number; name: string }) : null;
      if (u) {
        userId = u.id;
        userName = u.name;
      }
    } catch {
      /* pakai default */
    }
    const id = await db.shifts.add({
      status: 'buka',
      user_id: userId,
      user_name: userName,
      dibuka_pada: new Date().toISOString(),
      ditutup_pada: null,
      modal_awal: modalAwal,
      uang_fisik: null,
      selisih: null,
      catatan: null,
    });
    const row = await db.shifts.get(id);
    if (!row) throw new Error('Gagal membuka kas');
    const lengkap = await lengkapkan(row);
    tulis(keLokal(lengkap));
    setShift(keLokal(lengkap));
    window.dispatchEvent(new Event('th-shift-berubah'));
    return lengkap;
  }, []);

  const tutup = useCallback(async (uangFisik: number, catatan: string): Promise<Shift> => {
    setError('');
    if (!Number.isInteger(uangFisik) || uangFisik < 0) throw new Error('Uang fisik harus bilangan bulat >= 0');
    const row = await db.shifts.where('status').equals('buka').first();
    if (!row) throw new Error('Kas belum dibuka');
    const lengkap = await lengkapkan(row);
    const selisih = uangFisik - (lengkap.kas_seharusnya ?? 0);
    await db.shifts.update(Number(row.id), {
      status: 'tutup',
      ditutup_pada: new Date().toISOString(),
      uang_fisik: uangFisik,
      selisih,
      catatan: catatan.trim() || null,
    });
    const baru = await db.shifts.get(Number(row.id));
    if (!baru) throw new Error('Gagal menutup kas');
    const hasil = await lengkapkan(baru);
    tulis(null);
    setShift(null);
    window.dispatchEvent(new Event('th-shift-berubah'));
    return hasil;
  }, []);

  return { shift, memuat, error, online: true, muat, buka, tutup };
}

export function useKasTerbuka(): boolean {
  return useSyncExternalStore(
    (f) => {
      pendengarShift.add(f);
      const dariTabLain = (e: StorageEvent) => {
        if (e.key !== KEY) return;
        adaShiftLokal = baca() !== null;
        f();
      };
      window.addEventListener('storage', dariTabLain);
      return () => {
        pendengarShift.delete(f);
        window.removeEventListener('storage', dariTabLain);
      };
    },
    () => adaShiftLokal,
    () => false,
  );
}
