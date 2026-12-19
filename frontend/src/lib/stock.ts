import { db } from '../db';
import { displayStok } from './format';
import type { StockRow } from '../types';

/** Hitung satuan hitung + tampilan stok, sama dengan aturan server sebelumnya. */
export function hitungStok(
  stokBase: number,
  row: Pick<StockRow, 'base_unit' | 'base_unit_id'>,
  satuanProduk: { unit_id: number; unit_name: string; isi: number }[],
): Pick<StockRow, 'satuan_hitung' | 'stok_hitung' | 'display_hitung'> {
  const terpilih = row.base_unit_id ? satuanProduk.find((u) => u.unit_id === row.base_unit_id) : undefined;
  const hitung = terpilih ?? [...satuanProduk].filter((u) => u.isi > 1).sort((a, b) => b.isi - a.isi)[0];
  const isi = hitung && hitung.isi > 1 ? hitung.isi : 1;
  return {
    satuan_hitung: hitung ? hitung.unit_name : row.base_unit,
    stok_hitung: Math.round((stokBase / isi) * 100) / 100,
    display_hitung:
      isi <= 1 ? `${stokBase} ${row.base_unit}` : `${angkaKoma(stokBase / isi)} ${hitung.unit_name}`,
  };
}

function angkaKoma(n: number): string {
  const s = n.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' || s === '' ? '0' : s.replace('.', ',');
}

export function barisStok(
  product: { id: number; name: string; base_unit: string; base_unit_id?: number | null; izin_minus?: boolean },
  stokBase: number,
  satuanProduk: { unit_id: number; unit_name: string; isi: number }[],
): StockRow {
  const row: StockRow = {
    product_id: product.id,
    name: product.name,
    base_unit: product.base_unit,
    stok_base: stokBase,
    display: displayStok(stokBase, satuanProduk, product.base_unit),
    minus: stokBase < 0,
    base_unit_id: product.base_unit_id ?? null,
    izin_minus: product.izin_minus === true,
  };
  return { ...row, ...hitungStok(stokBase, row, satuanProduk) };
}

/** Hitung ulang baris cachedStock untuk satu produk dari data master + stok tersimpan. */
export async function segarkanStokProduk(productId: number): Promise<void> {
  const product = await db.products.get(productId);
  if (!product) return;
  const lama = await db.cachedStock.get(productId);
  const satuan = (product.units ?? []).map((u) => ({ unit_id: u.unit_id, unit_name: u.unit_name, isi: u.isi }));
  const baru = barisStok(product, lama?.stok_base ?? 0, satuan);
  await db.cachedStock.put(baru);
}

export async function segarkanSemuaStok(): Promise<void> {
  const products = await db.products.toArray();
  const stok = await db.cachedStock.toArray();
  const peta = new Map(stok.map((s) => [s.product_id, s.stok_base]));
  const rows = products.map((p) =>
    barisStok(
      p,
      peta.get(p.id) ?? 0,
      (p.units ?? []).map((u) => ({ unit_id: u.unit_id, unit_name: u.unit_name, isi: u.isi })),
    ),
  );
  await db.cachedStock.bulkPut(rows);
}
