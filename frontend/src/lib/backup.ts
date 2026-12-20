import { OFFLINE_SEED_VERSION, PENANDA_TAMBAHAN_STOK, TAMBAHAN_STOK } from '../data/seedMeta';
import { db } from '../db';
import { barisStok } from './stock';

const TABEL_BACKUP = [
  'categories',
  'units',
  'products',
  'productUnits',
  'cachedStock',
  'settings',
  'sales',
  'saleItems',
  'stockMovements',
  'shifts',
  'receipts',
  'users',
  'productAliases',
  'stockOpnames',
  'customers',
  'cashFlows',
  'purchases',
  'purchaseItems',
  'returns',
  'returnItems',
  'auditLogs',
] as const;

/** Tabel lama wajib ada; tabel transaksi baru boleh kosong pada backup versi sebelumnya. */
const TABEL_WAJIB: Record<string, true> = {
  categories: true,
  units: true,
  products: true,
  productUnits: true,
  cachedStock: true,
  settings: true,
  sales: true,
  saleItems: true,
  stockMovements: true,
  shifts: true,
  receipts: true,
  users: true,
  productAliases: true,
  stockOpnames: true,
};

export interface PaketBackup {
  app: 'pos-hakim-offline';
  version: 1;
  exported_at: string;
  tables: Record<string, unknown[]>;
}

export async function buatPaketBackup(): Promise<PaketBackup> {
  const tables: Record<string, unknown[]> = {};
  for (const nama of TABEL_BACKUP) {
    const tabel = db.table(nama);
    tables[nama] = await tabel.toArray();
  }
  return {
    app: 'pos-hakim-offline',
    version: 1,
    exported_at: new Date().toISOString(),
    tables,
  };
}

export async function pulihkanPaketBackup(paket: unknown): Promise<void> {
  if (!paket || typeof paket !== 'object') throw new Error('Isi backup tidak valid.');
  const p = paket as Partial<PaketBackup>;
  if (p.app !== 'pos-hakim-offline' || p.version !== 1) {
    throw new Error('Backup bukan dari aplikasi Toko Hakim offline versi yang didukung.');
  }
  if (!p.tables || typeof p.tables !== 'object') throw new Error('Struktur backup tidak lengkap.');
  const tables = p.tables as Record<string, unknown[]>;
  for (const nama of TABEL_BACKUP) {
    const isi = tables[nama];
    if (!Array.isArray(isi) && TABEL_WAJIB[nama]) {
      throw new Error(`Tabel "${nama}" tidak ada di backup.`);
    }
    if (isi !== undefined && !Array.isArray(isi)) {
      throw new Error(`Isi tabel "${nama}" di backup tidak valid.`);
    }
  }
  const users = tables.users;
  if (!users.length) throw new Error('Backup tidak memiliki akun admin.');

  await db.transaction('rw', db.tables, async () => {
    for (const nama of TABEL_BACKUP) {
      await db.table(nama).clear();
      const isi = Array.isArray(tables[nama]) ? tables[nama] : [];
      if (isi.length) await db.table(nama).bulkPut(isi);
    }
    // Backup lama belum berisi bonus stok 1000: tambahkan sekali agar hasil restore
    // setara dengan perangkat yang sudah diperbarui. Backup baru sudah membawa penandanya.
    const settingLama = (tables.settings ?? []) as { key?: string; value?: string }[];
    const sudahBonus = settingLama.some((s) => s.key === PENANDA_TAMBAHAN_STOK && s.value === '1');
    if (!sudahBonus) {
      const produk = new Map((await db.products.toArray()).map((p) => [p.id, p]));
      const stok = await db.cachedStock.toArray();
      if (stok.length) {
        await db.cachedStock.bulkPut(
          stok.map((row) => {
            const p = produk.get(row.product_id);
            if (!p) return { ...row, stok_base: row.stok_base + TAMBAHAN_STOK };
            return barisStok(
              p,
              row.stok_base + TAMBAHAN_STOK,
              (p.units ?? []).map((u) => ({ unit_id: u.unit_id, unit_name: u.unit_name, isi: u.isi })),
            );
          }),
        );
      }
      await db.settings.put({ key: PENANDA_TAMBAHAN_STOK, value: '1' });
    }
    // Backup sudah berisi master + stok lengkap: tandai versi terbaru agar restore tidak
    // memicu migrasi stok seed di atas data hasil restore.
    await db.settings.put({ key: 'offline_seed', value: OFFLINE_SEED_VERSION });
  });
}
