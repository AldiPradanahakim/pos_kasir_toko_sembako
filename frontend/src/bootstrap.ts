import seed from './data/seed.json';
import {
  ISI_STOK_KOSONG,
  OFFLINE_SEED_VERSION,
  PENANDA_ISI_STOK_KOSONG,
  PENANDA_TAMBAHAN_STOK,
  SEED_SOURCE,
  TAMBAHAN_STOK,
} from './data/seedMeta';
import { db } from './db';
import type { Category, Product, Unit } from './types';
import { barisStok } from './lib/stock';

interface SeedFile {
  version: number;
  categories: Category[];
  units: Unit[];
  products: Product[];
  stock?: { product_id: number; stok_base: number }[];
}

function urutkanUnit(units: Product['units']): Product['units'] {
  return [...units].sort((a, b) => a.isi - b.isi || a.unit_name.localeCompare(b.unit_name));
}

function barisProductUnit(productId: number, product: Product) {
  return product.units.map((u) => ({
    product_id: productId,
    unit_id: u.unit_id,
    unit_name: u.unit_name,
    isi: u.isi,
    harga_jual: u.harga_jual,
    harga_jual_ketengan: u.harga_jual_ketengan ?? 0,
    harga_modal: u.harga_modal ?? 0,
    barcode: u.barcode ?? null,
  }));
}

function siapkanProduk(data: SeedFile): Product[] {
  return data.products.map((p) => ({
    ...p,
    units: urutkanUnit(p.units ?? []),
  }));
}

function petaStok(data: SeedFile): Map<number, number> {
  return new Map((data.stock ?? []).map((s) => [s.product_id, s.stok_base]));
}

/** Pastikan akun superadmin tetap ada setelah update data. */
async function pastikanSuperadminAktif(): Promise<void> {
  await db.transaction('rw', db.users, async () => {
    const users = await db.users.toArray();
    if (!users.length) return;
    if (users.some((u) => u.role === 'superadmin' && u.is_active)) return;
    const target = users.find((u) => u.is_active) ?? users[0];
    if (!target?.id) return;
    await db.users.update(target.id, {
      role: 'superadmin',
      is_active: true,
      updated_at: new Date().toISOString(),
    });
  });
}

/**
 * Perangkat lama (offline_seed belum versi terbaru): perbarui master & stok dari seed
 * tanpa menghapus akun, transaksi, kas, pelanggan, atau pengaturan toko milik pengguna.
 */
async function perbaruiMasterDanStok(data: SeedFile): Promise<void> {
  const products = siapkanProduk(data);
  const stokBaru = petaStok(data);
  const penandaBonus = await db.settings.get(PENANDA_TAMBAHAN_STOK);
  const bonusBelumDiberikan = penandaBonus?.value !== '1';

  await db.transaction(
    'rw',
    [db.categories, db.units, db.products, db.productUnits, db.cachedStock, db.settings],
    async () => {
      await db.categories.bulkPut(data.categories);
      await db.units.bulkPut(data.units);

      for (const seedProduct of products) {
        const lama = await db.products.get(seedProduct.id);
        if (!lama) {
          await db.products.put(seedProduct);
          await db.productUnits.bulkPut(barisProductUnit(seedProduct.id, seedProduct));
          continue;
        }
        // Pertahankan satuan yang sudah ada (termasuk harga yang pernah diubah pengguna),
        // tambahkan satuan baru dari seed (mis. dus/pcs/bal) yang belum dimiliki produk.
        const gabungan = new Map((lama.units ?? []).map((u) => [u.unit_id, u]));
        for (const u of seedProduct.units) if (!gabungan.has(u.unit_id)) gabungan.set(u.unit_id, u);
        const units = urutkanUnit([...gabungan.values()]);
        const baseUnitId =
          seedProduct.base_unit_id !== null &&
          seedProduct.base_unit_id !== undefined &&
          units.some((u) => u.unit_id === seedProduct.base_unit_id)
            ? seedProduct.base_unit_id
            : (lama.base_unit_id ?? null);
        const baru: Product = {
          ...seedProduct,
          units,
          base_unit_id: baseUnitId,
          is_active: lama.is_active,
          izin_minus: lama.izin_minus ?? seedProduct.izin_minus,
          barcode: lama.barcode ?? seedProduct.barcode,
        };
        await db.products.put(baru);
        await db.productUnits.where('product_id').equals(seedProduct.id).delete();
        await db.productUnits.bulkPut(barisProductUnit(seedProduct.id, baru));
      }

      const stokLama = new Map((await db.cachedStock.toArray()).map((r) => [r.product_id, r.stok_base]));
      const semuaProduk = await db.products.toArray();
      const cachedStock = semuaProduk.map((p) => {
        const lama = stokLama.get(p.id);
        // Perangkat lama: pertahankan stok berjalan (termasuk hasil penjualan) lalu tambah
        // bonus satu kali. Produk baru yang belum punya baris memakai stok seed apa adanya.
        const stok = lama === undefined
          ? (stokBaru.get(p.id) ?? 0)
          : bonusBelumDiberikan
            ? lama + TAMBAHAN_STOK
            : lama;
        return barisStok(
          p,
          stok,
          (p.units ?? []).map((u) => ({ unit_id: u.unit_id, unit_name: u.unit_name, isi: u.isi })),
        );
      });
      await db.cachedStock.bulkPut(cachedStock);
      if (bonusBelumDiberikan) {
        await db.settings.put({ key: PENANDA_TAMBAHAN_STOK, value: '1' });
      }
      await db.settings.put({ key: 'offline_seed', value: OFFLINE_SEED_VERSION });
      await db.settings.put({ key: 'seed_source', value: SEED_SOURCE });
    },
  );
  await pastikanSuperadminAktif();
}

/**
 * Migrasi satu kali tanpa menghapus data: produk yang stok dasarnya masih 0
 * diisi jadi ISI_STOK_KOSONG. Tidak menyentuh master produk, transaksi, kas,
 * pelanggan, atau pengaturan lain.
 */
async function isiStokKosong(): Promise<void> {
  const penanda = await db.settings.get(PENANDA_ISI_STOK_KOSONG);
  if (penanda?.value === '1') return;
  await db.transaction('rw', [db.products, db.cachedStock, db.settings], async () => {
    const rows = await db.cachedStock.toArray();
    const kosong = rows.filter((r) => r.stok_base === 0);
    for (const r of kosong) {
      const product = await db.products.get(r.product_id);
      if (!product) continue;
      const satuan = (product.units ?? []).map((u) => ({
        unit_id: u.unit_id,
        unit_name: u.unit_name,
        isi: u.isi,
      }));
      await db.cachedStock.put(barisStok(product, ISI_STOK_KOSONG, satuan));
    }
    await db.settings.put({ key: PENANDA_ISI_STOK_KOSONG, value: '1' });
  });
}

/**
 * Menyiapkan database lokal produksi:
 * - pertama kali: kosongkan sisa data uji dan impor master + stok awal dari seed
 * - perangkat lama: perbarui master + stok tanpa menghapus akun/transaksi
 * - tidak mengimpor transaksi, omzet, laba, atau pengeluaran apa pun
 */
export async function bootstrapLokal(): Promise<void> {
  await db.open();
  await isiStokKosong();
  const data = seed as unknown as SeedFile;
  const penanda = await db.settings.get('offline_seed');
  if (penanda?.value === OFFLINE_SEED_VERSION) {
    await pastikanSuperadminAktif();
    return;
  }
  if (penanda) {
    await perbaruiMasterDanStok(data);
    return;
  }

  const products = siapkanProduk(data);
  const stokAwal = petaStok(data);
  const cachedStock = products.map((p) =>
    barisStok(
      p,
      stokAwal.get(p.id) ?? 0,
      p.units.map((u) => ({ unit_id: u.unit_id, unit_name: u.unit_name, isi: u.isi })),
    ),
  );

  await db.transaction('rw', db.tables, async () => {
    for (const tabel of db.tables) await tabel.clear();

    await db.categories.bulkPut(data.categories);
    await db.units.bulkPut(data.units);
    await db.products.bulkPut(products);
    await db.productUnits.bulkPut(products.flatMap((p) => barisProductUnit(p.id, p)));
    await db.cachedStock.bulkPut(cachedStock);
    await db.settings.bulkPut([
      { key: 'toko_nama', value: 'Toko Hakim' },
      { key: 'alamat', value: '' },
      { key: 'telepon', value: '' },
      { key: 'offline_seed', value: OFFLINE_SEED_VERSION },
      { key: 'seed_source', value: SEED_SOURCE },
      { key: PENANDA_TAMBAHAN_STOK, value: '1' },
    ]);
  });

  // Bersihkan sisa sesi/alamat server versi lama. Akun lokal baru dibuat lewat layar awal.
  for (const key of [
    'th_token',
    'th_user',
    'th_terbuka',
    'th_ingat',
    'th_server',
    'th_shift',
    'th_login_gagal',
    'th_login_kunci',
  ]) {
    localStorage.removeItem(key);
  }
  sessionStorage.removeItem('th_token');
  sessionStorage.removeItem('th_user');
  await pastikanSuperadminAktif();
}

/**
 * Kembalikan data lokal ke kondisi awal seed: kosongkan seluruh transaksi, pelanggan,
 * mutasi stok, pengaturan, dan master produk, lalu impor ulang master + stok dari seed.
 * Akun pengguna dipertahankan supaya pemilik tetap bisa masuk setelah reset.
 */
export async function resetDataLokal(): Promise<void> {
  await db.open();
  const data = seed as unknown as SeedFile;
  const products = siapkanProduk(data);
  const stokAwal = petaStok(data);
  const cachedStock = products.map((p) =>
    barisStok(
      p,
      stokAwal.get(p.id) ?? 0,
      p.units.map((u) => ({ unit_id: u.unit_id, unit_name: u.unit_name, isi: u.isi })),
    ),
  );
  const tables = db.tables.filter((t) => t.name !== 'users');
  await db.transaction('rw', tables, async () => {
    for (const tabel of tables) await tabel.clear();
    await db.categories.bulkPut(data.categories);
    await db.units.bulkPut(data.units);
    await db.products.bulkPut(products);
    await db.productUnits.bulkPut(products.flatMap((p) => barisProductUnit(p.id, p)));
    await db.cachedStock.bulkPut(cachedStock);
    await db.settings.bulkPut([
      { key: 'toko_nama', value: 'Toko Hakim' },
      { key: 'alamat', value: '' },
      { key: 'telepon', value: '' },
      { key: 'offline_seed', value: OFFLINE_SEED_VERSION },
      { key: 'seed_source', value: SEED_SOURCE },
      { key: PENANDA_TAMBAHAN_STOK, value: '1' },
      { key: PENANDA_ISI_STOK_KOSONG, value: '1' },
    ]);
  });
  try {
    localStorage.removeItem('th_shift');
    localStorage.removeItem('th_terbuka');
  } catch {
    /* abaikan */
  }
  window.dispatchEvent(new Event('th-shift-berubah'));
  await pastikanSuperadminAktif();
}
