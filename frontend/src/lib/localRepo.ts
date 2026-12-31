import { db, type DbReceipt, type DbSale, type DbSaleItem, type DbStockMovement } from '../db';
import type { AuthUser, Product, ProductUnit, StockMovement } from '../types';
import { barisStok, segarkanStokProduk } from './stock';
import { normalisasiSapaan } from './format';
import {
  boole,
  bulat,
  catatAudit,
  gagal,
  LocalError,
  teks,
  todayLokal,
  tanggalLokalDari,
  uuidV4,
} from './lokalUtil';

export { LocalError };

async function idBerikutnya(tabel: { toArray: () => Promise<{ id?: number }[]> }): Promise<number> {
  const rows = await tabel.toArray();
  return rows.reduce((maks, r) => Math.max(maks, Number(r.id) || 0), 0) + 1;
}

async function pengguna(): Promise<{ id: number; name: string }> {
  // Dibaca dari sesi lokal; dipakai untuk jejak mutasi stok/opname.
  try {
    const raw = sessionStorage.getItem('th_user');
    const u = raw ? (JSON.parse(raw) as AuthUser) : null;
    if (u) return { id: u.id, name: u.name };
  } catch {
    /* abaikan */
  }
  return { id: 1, name: 'Admin' };
}

function validasiBarcode(nilai: string | null): string | null {
  return nilai && nilai.length > 128 ? gagal(422, 'Barcode terlalu panjang') : nilai;
}

function unitTerurut(units: ProductUnit[]): ProductUnit[] {
  return [...units].sort((a, b) => a.isi - b.isi || a.unit_name.localeCompare(b.unit_name));
}

export async function listProductsLokal(): Promise<Product[]> {
  const rows = await db.products.toArray();
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

function normalkanPayloadProduk(body: Record<string, unknown>, units: ProductUnit[], categoryName: string | null) {
  return {
    name: String(body.name ?? '').trim(),
    category_id: body.category_id === null || body.category_id === '' || body.category_id === undefined
      ? null
      : bulat(body.category_id),
    category_name: categoryName,
    base_unit: String(body.base_unit ?? ''),
    barcode: validasiBarcode(teks(body.barcode)),
    is_active: boole(body.is_active),
    base_unit_id: body.base_unit_id === null || body.base_unit_id === '' || body.base_unit_id === undefined
      ? null
      : bulat(body.base_unit_id),
    izin_minus: boole(body.izin_minus, false),
    units,
  };
}

function parseUnitsLokal(raw: unknown): ProductUnit[] {
  if (!Array.isArray(raw) || raw.length === 0) gagal(422, 'Minimal satu satuan produk wajib diisi');
  const seen = new Set<number>();
  return (raw as Record<string, unknown>[]).map((u) => {
    const unitId = bulat(u.unit_id);
    const isi = bulat(u.isi);
    const jual = bulat(u.harga_jual);
    const ketengan = bulat(u.harga_jual_ketengan);
    const modal = bulat(u.harga_modal);
    if (unitId === null) gagal(422, 'unit_id satuan tidak valid');
    if (isi === null || isi <= 0) gagal(422, 'isi harus bilangan bulat lebih dari 0');
    if (jual === null || jual < 0) gagal(422, 'harga_jual harus bilangan bulat >= 0');
    if (ketengan === null || ketengan < 0) gagal(422, 'harga_jual_ketengan harus bilangan bulat >= 0');
    if (modal === null || modal < 0) gagal(422, 'harga_modal harus bilangan bulat >= 0');
    if (seen.has(unitId!)) gagal(422, 'Satuan yang sama tidak boleh muncul dua kali');
    seen.add(unitId!);
    return {
      unit_id: unitId!,
      unit_name: '',
      isi: isi!,
      harga_jual: jual!,
      harga_jual_ketengan: ketengan!,
      harga_modal: modal!,
      barcode: teks(u.barcode),
    };
  });
}

async function pastikanProdukValid(
  body: Record<string, unknown>,
  unitsMentah: ProductUnit[],
  idEdit: number | null,
): Promise<Product> {
  const name = String(body.name ?? '').trim();
  if (!name) gagal(422, 'Nama produk wajib diisi');
  const baseUnit = String(body.base_unit ?? '');
  if (baseUnit !== 'pcs' && baseUnit !== 'gram') gagal(422, "base_unit harus 'pcs' atau 'gram'");

  const categoryId = body.category_id === null || body.category_id === '' || body.category_id === undefined
    ? null
    : bulat(body.category_id);
  if (body.category_id !== undefined && body.category_id !== null && body.category_id !== '' && categoryId === null) {
    gagal(422, 'category_id tidak valid');
  }
  let categoryName: string | null = null;
  if (categoryId !== null) {
    const cat = await db.categories.get(categoryId);
    if (!cat) gagal(422, 'Kategori tidak ditemukan');
    categoryName = cat?.name ?? null;
  }

  const baseUnitId = body.base_unit_id === null || body.base_unit_id === '' || body.base_unit_id === undefined
    ? null
    : bulat(body.base_unit_id);
  if (body.base_unit_id !== undefined && body.base_unit_id !== null && body.base_unit_id !== '' && baseUnitId === null) {
    gagal(422, 'base_unit_id tidak valid');
  }
  if (baseUnitId !== null && !unitsMentah.some((u) => u.unit_id === baseUnitId)) {
    gagal(422, 'base_unit_id harus salah satu satuan produk');
  }

  const unitIds = await db.units.bulkGet(unitsMentah.map((u) => u.unit_id));
  const units: ProductUnit[] = unitsMentah.map((u, i) => {
    const master = unitIds[i];
    if (!master) gagal(422, 'Satuan produk tidak ditemukan');
    return { ...u, unit_name: master!.name, barcode: validasiBarcode(u.barcode) };
  });

  const barcode = validasiBarcode(teks(body.barcode));
  // Barcode produk & satuan harus unik antar produk.
  if (barcode || units.some((u) => u.barcode)) {
    const semua = await db.products.toArray();
    for (const p of semua) {
      if (idEdit !== null && p.id === idEdit) continue;
      if (barcode && (p.barcode === barcode || p.units.some((u) => u.barcode === barcode))) {
        gagal(422, 'Barcode sudah dipakai produk lain');
      }
      for (const u of units) {
        if (u.barcode && (p.barcode === u.barcode || p.units.some((x) => x.barcode === u.barcode))) {
          gagal(422, 'Barcode satuan sudah dipakai produk lain');
        }
      }
    }
  }

  return normalkanPayloadProduk(
    { ...body, name, base_unit: baseUnit, category_id: categoryId, base_unit_id: baseUnitId, barcode },
    unitTerurut(units),
    categoryName,
  ) as Product;
}

export async function simpanProdukLokal(id: number | null, body: Record<string, unknown>): Promise<Product> {
  const unitsMentah = parseUnitsLokal(body.units);
  const valid = await pastikanProdukValid(body, unitsMentah, id);
  const hasil = await db.transaction('rw', db.products, db.productUnits, db.cachedStock, async () => {
    let productId = id;
    if (id !== null) {
      const ada = await db.products.get(id);
      if (!ada) gagal(404, 'Produk tidak ditemukan');
      await db.products.put({ ...valid, id });
    } else {
      productId = await idBerikutnya(db.products as unknown as { toArray: () => Promise<{ id?: number }[]> });
      await db.products.put({ ...valid, id: productId! });
    }
    await db.productUnits.where('product_id').equals(productId!).delete();
    await db.productUnits.bulkPut(
      valid.units.map((u) => ({
        product_id: productId!,
        unit_id: u.unit_id,
        unit_name: u.unit_name,
        isi: u.isi,
        harga_jual: u.harga_jual,
        harga_jual_ketengan: u.harga_jual_ketengan ?? 0,
        harga_modal: u.harga_modal,
        barcode: u.barcode,
      })),
    );
    await segarkanStokProduk(productId!);
    const row = await db.products.get(productId!);
    if (!row) gagal(500, 'Gagal menyimpan produk');
    return row!;
  });
  await catatAudit(id === null ? 'products.create' : 'products.update', 'products', Number(hasil.id), {
    nama: hasil.name,
    harga: hasil.units.map((u) => ({ unit_id: u.unit_id, harga_jual: u.harga_jual, harga_jual_ketengan: u.harga_jual_ketengan ?? 0, harga_modal: u.harga_modal })),
    izin_minus: hasil.izin_minus === true,
  });
  return hasil;
}

export async function hapusProdukLokal(id: number): Promise<void> {
  const ada = await db.products.get(id);
  if (!ada) gagal(404, 'Produk tidak ditemukan');
  // Produk yang pernah terjual/bergerak stoknya tidak boleh dihapus permanen supaya
  // riwayat & laporan tetap utuh; cukup dinonaktifkan. Produk tanpa riwayat dihapus bersih.
  const adaRiwayat =
    (await db.stockMovements.where('product_id').equals(id).count()) > 0 ||
    (await db.saleItems.where('product_id').equals(id).count()) > 0;
  if (adaRiwayat) {
    await db.products.put({ ...ada!, is_active: false });
    await catatAudit('products.nonaktif', 'products', id);
    return;
  }
  await db.transaction('rw', [db.products, db.productUnits, db.cachedStock, db.productAliases], async () => {
    await db.productUnits.where('product_id').equals(id).delete();
    await db.cachedStock.delete(id);
    await db.productAliases.where('product_id').equals(id).delete();
    await db.products.delete(id);
  });
  await catatAudit('products.delete', 'products', id);
}

export async function patchProdukLokal(id: number, body: Record<string, unknown>): Promise<Product> {
  const ada = await db.products.get(id);
  if (!ada) gagal(404, 'Produk tidak ditemukan');
  const izinAda = body.izin_minus !== undefined;
  const baseAda = body.base_unit_id !== undefined;
  if (!izinAda && !baseAda) gagal(422, 'Tidak ada pengaturan yang diubah');
  const next: Product = { ...ada! };
  if (izinAda) next.izin_minus = boole(body.izin_minus, false);
  if (baseAda) {
    if (body.base_unit_id !== null && body.base_unit_id !== undefined && body.base_unit_id !== '') {
      const uid = bulat(body.base_unit_id);
      if (uid === null) gagal(422, 'base_unit_id tidak valid');
      if (!next.units.some((u) => u.unit_id === uid)) gagal(422, 'base_unit_id harus salah satu satuan produk');
      next.base_unit_id = uid;
    } else {
      next.base_unit_id = null;
    }
  }
  await db.transaction('rw', db.products, db.cachedStock, async () => {
    await db.products.put(next);
    await segarkanStokProduk(id);
  });
  await catatAudit('products.pengaturan', 'products', id, {
    ...(izinAda ? { izin_minus: next.izin_minus === true } : {}),
    ...(baseAda ? { base_unit_id: next.base_unit_id ?? null } : {}),
  });
  return next;
}

export async function simpanMasterLokal(
  tabel: 'categories' | 'units',
  id: number | null,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const name = teks(body.name);
  if (!name) gagal(422, `Nama ${tabel === 'categories' ? 'Kategori' : 'Satuan'} wajib diisi`);
  let inisial: string | null = null;
  if (tabel === 'units') {
    const s = teks(body.inisial)?.toLowerCase() ?? null;
    if (s && !/^[a-z0-9]{1,4}$/.test(s)) gagal(422, 'Inisial satuan hanya boleh 1–4 huruf/angka');
    inisial = s;
  }
  const aktif = boole(body.is_active);

  const hasil = await db.transaction('rw', db.categories, db.units, db.products, db.productUnits, db.cachedStock, async () => {
    const rows = tabel === 'categories' ? await db.categories.toArray() : await db.units.toArray();
    if (rows.some((r) => r.id !== id && r.name.toLowerCase() === name!.toLowerCase())) {
      gagal(422, 'Nama sudah dipakai');
    }
    if (tabel === 'units' && inisial) {
      const unitRows = await db.units.toArray();
      if (unitRows.some((u) => u.id !== id && (u.inisial ?? '').toLowerCase() === inisial)) {
        gagal(422, 'Inisial sudah dipakai satuan lain');
      }
    }

    let newId = id;
    if (id !== null) {
      if (tabel === 'categories') {
        const ada = await db.categories.get(id);
        if (!ada) gagal(404, 'Kategori tidak ditemukan');
        await db.categories.put({ id, name: name!, is_active: aktif });
      } else {
        const ada = await db.units.get(id);
        if (!ada) gagal(404, 'Satuan tidak ditemukan');
        await db.units.put({ id, name: name!, inisial, is_active: aktif });
      }
    } else if (tabel === 'categories') {
      newId = await idBerikutnya(db.categories as unknown as { toArray: () => Promise<{ id?: number }[]> });
      await db.categories.put({ id: newId!, name: name!, is_active: aktif });
    } else {
      newId = await idBerikutnya(db.units as unknown as { toArray: () => Promise<{ id?: number }[]> });
      await db.units.put({ id: newId!, name: name!, inisial, is_active: aktif });
    }

    // Perbarui denormalisasi nama di produk & productUnits bila terjadi rename.
    if (tabel === 'categories') {
      const products = await db.products.toArray();
      for (const p of products) {
        if (p.category_id === newId && p.category_name !== name) {
          await db.products.put({ ...p, category_name: name });
        }
      }
    } else {
      const products = await db.products.toArray();
      for (const p of products) {
        const berubah = p.units.some((u) => u.unit_id === newId && u.unit_name !== name);
        if (berubah) {
          await db.products.put({
            ...p,
            units: p.units.map((u) => (u.unit_id === newId ? { ...u, unit_name: name! } : u)),
          });
          await segarkanStokProduk(p.id);
        }
      }
      const flat = await db.productUnits.where('unit_id').equals(newId!).toArray();
      for (const f of flat) {
        await db.productUnits.put({ ...f, unit_name: name! });
      }
    }
    if (tabel === 'categories') {
      const hasil = await db.categories.get(newId!);
      if (!hasil) gagal(500, 'Gagal menyimpan kategori');
      return hasil as unknown as Record<string, unknown>;
    }
    const hasil = await db.units.get(newId!);
    if (!hasil) gagal(500, 'Gagal menyimpan satuan');
    return hasil as unknown as Record<string, unknown>;
  });
  await catatAudit(id === null ? `${tabel}.create` : `${tabel}.update`, tabel, Number(hasil.id), {
    name: hasil.name,
  });
  return hasil;
}

export async function hapusMasterLokal(tabel: 'categories' | 'units', id: number): Promise<void> {
  if (tabel === 'categories') {
    const ada = await db.categories.get(id);
    if (!ada) gagal(404, 'Kategori tidak ditemukan');
    const dipakai = (await db.products.toArray()).some((p) => p.category_id === id);
    if (dipakai) await db.categories.put({ ...ada!, is_active: false });
    else await db.categories.delete(id);
  } else {
    const ada = await db.units.get(id);
    if (!ada) gagal(404, 'Satuan tidak ditemukan');
    const dipakai = (await db.productUnits.where('unit_id').equals(id).count()) > 0;
    if (dipakai) await db.units.put({ ...ada!, is_active: false });
    else await db.units.delete(id);
  }
  await catatAudit(`${tabel}.delete`, tabel, id);
}

interface BarisStokMasuk {
  product_id: number;
  unit_id: number;
  qty: number;
  note?: string | null;
}

async function terapkanStokMasuk(
  baris: BarisStokMasuk[],
  note: string | null,
  aliases: { alias: string; product_id: number }[] = [],
): Promise<DbStockMovement[]> {
  if (!baris.length) gagal(422, 'items tidak boleh kosong');
  if (baris.length > 200) gagal(422, 'Maksimal 200 baris per kiriman stok');
  const user = await pengguna();
  const now = new Date().toISOString();
  const hasil: DbStockMovement[] = [];

  return db.transaction(
    'rw',
    [db.products, db.productUnits, db.cachedStock, db.stockMovements, db.productAliases],
    async () => {
      const divalidasi: { product: Product; unit: ProductUnit; baris: BarisStokMasuk; qtyBase: number }[] = [];
      for (const raw of baris) {
        const productId = bulat(raw.product_id);
        const unitId = bulat(raw.unit_id);
        const qty = bulat(raw.qty);
        if (productId === null) gagal(422, 'product_id baris tidak valid');
        if (unitId === null) gagal(422, 'unit_id baris tidak valid');
        if (qty === null || qty <= 0) gagal(422, 'qty baris harus bilangan bulat lebih dari 0');
        const product = await db.products.get(productId!);
        if (!product) gagal(422, 'Produk tidak ditemukan');
        const unit = product!.units.find((u) => u.unit_id === unitId);
        if (!unit) gagal(422, 'Satuan pada salah satu baris tidak terdaftar untuk produknya');
        divalidasi.push({ product: product!, unit: unit!, baris: raw, qtyBase: unit!.isi * qty! });
      }

      const aliasValid: { alias: string; product_id: number }[] = [];
      for (const a of aliases) {
        const alias = teks(a.alias);
        const pid = bulat(a.product_id);
        if (!alias) gagal(422, 'alias wajib diisi');
        if (pid === null) gagal(422, 'product_id alias tidak valid');
        if (!(await db.products.get(pid!))) gagal(422, `Produk untuk alias "${alias}" tidak ditemukan`);
        aliasValid.push({ alias: alias!, product_id: pid! });
      }

      for (const l of divalidasi) {
        const movementId = await db.stockMovements.add({
          product_id: l.product.id,
          product_name: l.product.name,
          type: 'masuk',
          qty_base: l.qtyBase,
          note: teks(l.baris.note) ?? note,
          user_id: user.id,
          user_name: user.name,
          created_at: now,
          reference_type: 'stok_masuk',
          reference_id: null,
        });
        const row = await db.cachedStock.get(l.product.id);
        const baru = barisStok(
          l.product,
          (row?.stok_base ?? 0) + l.qtyBase,
          l.product.units.map((u) => ({ unit_id: u.unit_id, unit_name: u.unit_name, isi: u.isi })),
        );
        await db.cachedStock.put(baru);
        const m = await db.stockMovements.get(movementId);
        if (m) hasil.push(m);
      }

      for (const a of aliasValid) {
        await db.productAliases.put({ alias: a.alias, product_id: a.product_id, updated_at: now });
      }
      return hasil;
    },
  );
}

export async function tambahStokLokal(body: Record<string, unknown>): Promise<{ ok: true; movement: DbStockMovement }> {
  const rows = await terapkanStokMasuk(
    [
      {
        product_id: Number(body.product_id),
        unit_id: Number(body.unit_id),
        qty: Number(body.qty),
        note: teks(body.note),
      },
    ],
    teks(body.note),
  );
  await catatAudit('stock.in', 'stock', null, { movement_id: rows[0]?.id ?? null, qty_base: rows[0]?.qty_base ?? 0 });
  return { ok: true, movement: rows[0] };
}

export async function tambahStokBulkLokal(
  body: Record<string, unknown>,
): Promise<{ ok: true; applied: number; movements: DbStockMovement[] }> {
  const items = body.items;
  if (!Array.isArray(items)) gagal(422, 'items tidak boleh kosong');
  const aliases = Array.isArray(body.aliases) ? (body.aliases as { alias: string; product_id: number }[]) : [];
  const movements = await terapkanStokMasuk(items as BarisStokMasuk[], teks(body.note), aliases);
  await catatAudit('stock.in.bulk', 'stock', null, { applied: movements.length });
  return { ok: true, applied: movements.length, movements };
}

export async function listMovementsLokal(params: URLSearchParams): Promise<StockMovement[]> {
  const pid = params.get('product_id') ? Number(params.get('product_id')) : null;
  const dari = params.get('from');
  const sampai = params.get('to');
  const limit = Math.min(Math.max(Number(params.get('limit')) || 100, 1), 1000);
  let rows = await db.stockMovements.orderBy('created_at').reverse().toArray();
  if (pid) rows = rows.filter((r) => r.product_id === pid);
  if (dari) rows = rows.filter((r) => r.created_at.slice(0, 10) >= dari);
  if (sampai) rows = rows.filter((r) => r.created_at.slice(0, 10) <= sampai);
  return rows.slice(0, limit).map((r) => ({
    id: Number(r.id),
    product_id: r.product_id,
    product_name: r.product_name,
    type: r.type,
    qty_base: r.qty_base,
    note: r.note,
    user_name: r.user_name,
    created_at: r.created_at,
    reference_type: r.reference_type,
    reference_id: r.reference_id,
  }));
}

export async function listAliasesLokal(): Promise<{ id: number; alias: string; product_id: number; product_name: string | null }[]> {
  const rows = await db.productAliases.toArray();
  const products = new Map((await db.products.toArray()).map((p) => [p.id, p.name]));
  return rows.map((r, i) => ({
    id: i + 1,
    alias: r.alias,
    product_id: r.product_id,
    product_name: products.get(r.product_id) ?? null,
  }));
}

export async function listStockOpnamesLokal(): Promise<Record<string, unknown>[]> {
  const products = (await db.products.toArray()).sort((a, b) => a.name.localeCompare(b.name, 'id'));
  const stock = new Map((await db.cachedStock.toArray()).map((s) => [s.product_id, s]));
  const lastRows = await db.stockOpnames.orderBy('created_at').reverse().toArray();
  const last = new Map<number, (typeof lastRows)[number]>();
  for (const r of lastRows) if (!last.has(r.product_id)) last.set(r.product_id, r);
  return products.map((p) => {
    const s = stock.get(p.id);
    const prev = last.get(p.id);
    return {
      product_id: p.id,
      name: p.name,
      base_unit: p.base_unit,
      stok_sistem: s?.stok_base ?? 0,
      display: s?.display ?? `0 ${p.base_unit}`,
      minus: (s?.stok_base ?? 0) < 0,
      last_opname: prev
        ? {
            stok_fisik: prev.stok_fisik,
            selisih: prev.selisih,
            catatan: prev.catatan,
            created_at: prev.created_at,
            user_name: prev.user_name,
          }
        : null,
    };
  });
}

export async function simpanStockOpnameLokal(
  body: Record<string, unknown>,
): Promise<{ ok: true; applied: number; rows: unknown[] }> {
  const items = body.items;
  if (!Array.isArray(items) || items.length === 0) gagal(422, 'items tidak boleh kosong');
  const user = await pengguna();
  const now = new Date().toISOString();
  const hasil = await db.transaction('rw', [db.stockOpnames, db.stockMovements, db.cachedStock, db.products], async () => {
    const lines: { product: Product; stokFisik: number; catatan: string | null }[] = [];
    const seen = new Set<number>();
    for (const raw of items as Record<string, unknown>[]) {
      const pid = bulat(raw.product_id);
      const fisik = bulat(raw.stok_fisik);
      if (pid === null) gagal(422, 'product_id baris tidak valid');
      if (fisik === null || fisik < 0) gagal(422, 'stok_fisik baris harus bilangan bulat >= 0');
      if (seen.has(pid!)) gagal(422, 'Satu produk tidak boleh muncul dua kali');
      seen.add(pid!);
      const product = await db.products.get(pid!);
      if (!product) gagal(422, 'Ada produk pada items yang tidak ditemukan');
      lines.push({ product: product!, stokFisik: fisik!, catatan: teks(raw.catatan) });
    }
    const rows: unknown[] = [];
    for (const l of lines) {
      const row = await db.cachedStock.get(l.product.id);
      const sistem = row?.stok_base ?? 0;
      const selisih = l.stokFisik - sistem;
      const id = await db.stockOpnames.add({
        product_id: l.product.id,
        product_name: l.product.name,
        stok_sistem: sistem,
        stok_fisik: l.stokFisik,
        selisih,
        catatan: l.catatan,
        user_id: user.id,
        user_name: user.name,
        created_at: now,
      });
      if (selisih !== 0) {
        await db.stockMovements.add({
          product_id: l.product.id,
          product_name: l.product.name,
          type: 'penyesuaian',
          qty_base: selisih,
          note: l.catatan ? `Opname: ${l.catatan}` : 'Stok opname',
          user_id: user.id,
          user_name: user.name,
          created_at: now,
          reference_type: 'opname',
          reference_id: id,
        });
        const baru = barisStok(
          l.product,
          l.stokFisik,
          l.product.units.map((u) => ({ unit_id: u.unit_id, unit_name: u.unit_name, isi: u.isi })),
        );
        await db.cachedStock.put(baru);
      }
      rows.push(await db.stockOpnames.get(id));
    }
    return { ok: true as const, applied: rows.length, rows };
  });
  await catatAudit('stock_opnames.create', 'stock_opnames', null, { applied: hasil.applied });
  return hasil;
}

export async function simpanSettingsLokal(body: Record<string, unknown>): Promise<void> {
  const rows: [string, string][] = [
    ['toko_nama', String(body.toko_nama ?? '').trim()],
    ['alamat', String(body.alamat ?? '').trim()],
    ['telepon', String(body.telepon ?? '').trim()],
  ];
  await db.settings.bulkPut(rows.map(([key, value]) => ({ key, value })));
}

export async function cariPelangganLokal(): Promise<{ nama: string }[]> {
  const rows = await db.sales.toArray();
  return [...new Set(rows.map((s) => s.nama_pelanggan).filter((n): n is string => !!n))].map((nama) => ({ nama }));
}

export interface ItemPenjualanLokal {
  product_id: number;
  unit_id: number;
  qty: number;
  harga: number;
  harga_asli?: number;
  alasan_ubah_harga?: string;
}

export interface ArgsPenjualanLokal {
  items: ItemPenjualanLokal[];
  metode_bayar: string;
  dibayar: number;
  kasir: string;
  nama_pelanggan?: string;
  sapaan?: string | null;
  created_at?: string;
}

export async function simpanPenjualanLokal(
  args: ArgsPenjualanLokal,
): Promise<{ uuid: string; no_struk: string }> {
  if (!Array.isArray(args.items) || args.items.length === 0) gagal(422, 'Keranjang tidak boleh kosong');
  if (args.items.length > 200) gagal(422, 'Satu transaksi maksimal 200 baris barang');
  if (args.metode_bayar !== 'tunai') gagal(422, "metode_bayar harus 'tunai'");
  const namaPelanggan = teks(args.nama_pelanggan);
  if (namaPelanggan && namaPelanggan.length > 100) gagal(422, 'Nama pelanggan maksimal 100 karakter');
  const sapaan = normalisasiSapaan(args.sapaan);

  const user = await pengguna();
  const now = args.created_at ?? new Date().toISOString();

  // Singkatan satuan (mis. "d" untuk dus) dipakai kolom qty struk; diambil dari master satuan.
  const inisialSatuan = new Map<number, string>();
  for (const u of await db.units.toArray()) {
    if (u.inisial?.trim()) inisialSatuan.set(u.id, u.inisial.trim());
  }

  return db.transaction(
    'rw',
    [
      db.products,
      db.cachedStock,
      db.sales,
      db.saleItems,
      db.stockMovements,
      db.receipts,
      db.settings,
      db.shifts,
      db.customers,
      db.cashFlows,
      db.auditLogs,
    ],
    async () => {
      const shift = await db.shifts.where('status').equals('buka').first();
      if (!shift) gagal(422, 'Kas belum dibuka. Buka kas dulu sebelum menjual.');

      const lines: {
        product: Product;
        unit: ProductUnit;
        qty: number;
        harga: number;
        hargaAsli: number;
        hargaModal: number;
        alasan: string | null;
        hargaDiubah: boolean;
      }[] = [];
      let total = 0;
      for (const raw of args.items) {
        const product = await db.products.get(Number(raw.product_id));
        if (!product) gagal(422, 'Produk item tidak ditemukan');
        const unit = product!.units.find((u) => u.unit_id === Number(raw.unit_id));
        if (!unit) gagal(422, 'Satuan itu tidak terdaftar untuk produk pada item');
        const qty = bulat(raw.qty);
        if (qty === null || qty <= 0) gagal(422, 'qty item harus bilangan bulat lebih dari 0');
        const hargaInput = bulat(raw.harga);
        if (hargaInput === null || hargaInput < 0) gagal(422, 'harga item harus bilangan bulat >= 0');
        // Grosir dan ketengan sama-sama harga resmi dari master produk; hanya harga yang
        // diketik manual di luar keduanya yang dianggap "diubah".
        const ketengan = unit!.harga_jual_ketengan ?? 0;
        const berbeda = hargaInput !== unit!.harga_jual && !(ketengan > 0 && hargaInput === ketengan);
        const line = {
          product: product!,
          unit: unit!,
          qty: qty!,
          harga: hargaInput!,
          hargaAsli: unit!.harga_jual,
          hargaModal: unit!.harga_modal ?? 0,
          alasan: null,
          hargaDiubah: berbeda,
        };
        total += line.harga * line.qty;
        lines.push(line);
      }

      const dibayar = bulat(args.dibayar);
      if (dibayar === null || dibayar < 0) gagal(422, 'dibayar harus bilangan bulat >= 0');
      if (dibayar! < total) gagal(422, `dibayar (${dibayar}) kurang dari total (${total})`);
      const kembalian = dibayar! - total;

      const butuh = new Map<number, number>();
      for (const l of lines) butuh.set(l.product.id, (butuh.get(l.product.id) ?? 0) + l.unit.isi * l.qty);
      for (const [pid, jumlah] of butuh) {
        const row = await db.cachedStock.get(pid);
        if (!row) gagal(422, 'Data stok produk tidak ditemukan');
        if (row!.stok_base - jumlah < 0 && row!.izin_minus !== true) {
          gagal(
            422,
            `Stok "${row!.name}" tidak cukup (sisa ${row!.stok_base}, butuh ${jumlah}). Minta superadmin memberi izin jual stok kosong.`,
          );
        }
      }

      const tahun = now.slice(0, 4);
      const counterKey = `counter_struk_${tahun}`;
      const counterRow = await db.settings.get(counterKey);
      const urut = (Number(counterRow?.value ?? 0) || 0) + 1;
      await db.settings.put({ key: counterKey, value: String(urut) });
      const noStruk = `INV-${tahun}-${String(urut).padStart(6, '0')}`;
      const uuid = uuidV4();

      // Pelanggan dicocokkan tanpa beda huruf besar/kecil; dibuat otomatis dari nama pelanggan.
      let customerId: number | null = null;
      if (namaPelanggan) {
        const kecil = namaPelanggan.toLowerCase();
        const semuaCust = await db.customers.toArray();
        const ada = semuaCust.find((c) => c.nama.trim().toLowerCase() === kecil);
        if (ada) {
          customerId = Number(ada.id);
        } else {
          customerId = await db.customers.add({
            nama: namaPelanggan,
            telepon: null,
            catatan: null,
            is_active: true,
            created_at: now,
          });
        }
      }

      const saleId = await db.sales.add({
        uuid,
        no_struk: noStruk,
        created_at: now,
        user_id: user.id,
        user_name: args.kasir || user.name,
        total,
        metode_bayar: 'tunai',
        dibayar: dibayar!,
        kembalian,
        status: 'selesai',
        nama_pelanggan: namaPelanggan,
        sapaan,
        customer_id: customerId,
        customer_nama: namaPelanggan,
        shift_id: Number(shift!.id),
      });

      // Kas masuk sebesar uang yang tinggal di laci (kembalian bukan pemasukan).
      const kasMasuk = total;
      if (kasMasuk > 0) {
        await db.cashFlows.add({
          tanggal: tanggalLokalDari(now) ?? todayLokal(),
          tipe: 'masuk',
          kategori: 'penjualan',
          jumlah: kasMasuk,
          keterangan: `Penjualan ${noStruk}`,
          ref_type: 'sale',
          ref_id: saleId,
          shift_id: Number(shift!.id),
          user_id: user.id,
          user_name: args.kasir || user.name,
          created_at: now,
        });
      }

      const saleItems: DbSaleItem[] = lines.map((l) => ({
        sale_id: saleId,
        product_id: l.product.id,
        product_name: l.product.name,
        unit_id: l.unit.unit_id,
        unit_name: l.unit.unit_name,
        qty: l.qty,
        isi_snapshot: l.unit.isi,
        harga_snapshot: l.harga,
        harga_modal_snapshot: l.hargaModal,
        subtotal: l.harga * l.qty,
        harga_diubah: l.hargaDiubah,
        alasan_ubah_harga: l.alasan,
      }));
      await db.saleItems.bulkAdd(saleItems);

      for (const l of lines) {
        await db.stockMovements.add({
          product_id: l.product.id,
          product_name: l.product.name,
          type: 'keluar',
          qty_base: -(l.unit.isi * l.qty),
          note: `Penjualan ${noStruk}`,
          user_id: user.id,
          user_name: args.kasir || user.name,
          created_at: now,
          reference_type: 'sale',
          reference_id: saleId,
        });
      }

      for (const [pid, jumlah] of butuh) {
        const product = await db.products.get(pid);
        const row = await db.cachedStock.get(pid);
        if (!product || !row) continue;
        const baru = barisStok(
          product,
          row.stok_base - jumlah,
          product.units.map((u) => ({ unit_id: u.unit_id, unit_name: u.unit_name, isi: u.isi })),
        );
        await db.cachedStock.put(baru);
      }

      const receipt: DbReceipt = {
        uuid,
        no_struk: noStruk,
        sale_id: saleId,
        created_at: now,
        kasir_name: args.kasir || user.name,
        metode_bayar: 'tunai',
        dibayar: dibayar!,
        kembalian,
        total,
        pending: false,
        nama_pelanggan: namaPelanggan,
        sapaan,
        items: lines.map((l) => ({
          product_id: l.product.id,
          name: l.product.name,
          unit_name: l.unit.unit_name,
          unit_inisial: inisialSatuan.get(l.unit.unit_id) ?? null,
          qty: l.qty,
          harga: l.harga,
          subtotal: l.harga * l.qty,
          alasan_ubah_harga: l.alasan,
        })),
      };
      await db.receipts.put(receipt);
      return { uuid, no_struk: noStruk };
    },
  ).then((hasil) => {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('th-shift-berubah'));
    return hasil;
  });
}

export { pengguna as penggunaLokal, idBerikutnya as idBerikutnyaLokal };

export async function pullLokal(): Promise<boolean> {
  return true;
}

export type { DbSale };
