import {
  db,
  type DbCashFlow,
  type DbCustomer,
  type DbDebt,
  type DbPurchase,
  type DbReturn,
  type DbReturnItem,
  type DbSale,
  type DbSaleItem,
  type DbShift,
  type DbUser,
} from '../db';
import type {
  CashFlowSummary,
  KasShift,
  PelangganSaldo,
  Purchase,
  Retur,
  Sale,
  Shift,
  UserRow,
} from '../types';
import { bacaSettings } from '../db';
import { barisStok } from './stock';
import { kePengguna, tambahPengguna, hapusPengguna } from './usersLocal';
import { cocokPassword, hashPassword, validasiPassword } from './security';
import { penggunaLokal, simpanSettingsLokal } from './localRepo';
import {
  boole,
  bulat,
  catatAudit,
  dateOrNull,
  gagal,
  jamLokalDari,
  limitOf,
  LocalError,
  monthStartLokal,
  sesiPengguna,
  shiftTerbukaLokal,
  teks,
  todayLokal,
  tanggalLokalDari,
} from './lokalUtil';

/* ======================================================================
 * Backfill data lama (dijalankan sekali setelah update ke v3)
 * ==================================================================== */

let backfillSelesai = false;

/**
 * Data dari versi lama (sebelum tabel transaksi lokal ada) tetap dipertahankan:
 * pelanggan, piutang bon, dan baris kas penjualan lama diturunkan ulang tanpa mengubah
 * baris penjualan yang sudah ada. Idempoten lewat penanda di tabel settings.
 */
export async function siapkanDataLokal(): Promise<void> {
  if (backfillSelesai) return;
  try {
    const penanda = await db.settings.get('_backfill_v3');
    if (penanda?.value === '1') {
      backfillSelesai = true;
      return;
    }
    await db.transaction(
      'rw',
      [db.sales, db.saleItems, db.customers, db.debts, db.cashFlows, db.shifts, db.settings],
      async () => {
        const sales = await db.sales.toArray();
        const customers = await db.customers.toArray();
        const byNama = new Map(customers.map((c) => [c.nama.trim().toLowerCase(), c]));
        const debts = await db.debts.toArray();
        const flows = await db.cashFlows.toArray();
        const salesWithDebt = new Set(debts.map((d) => d.sale_id).filter((x): x is number => x !== null));
        const saleWithFlow = new Set(
          flows.filter((f) => f.ref_type === 'sale' && f.ref_id !== null).map((f) => f.ref_id as number),
        );

        for (const s of sales) {
          const sid = Number(s.id);
          const nama = (s.nama_pelanggan ?? '').trim();
          let customerId: number | null = s.customer_id ?? null;
          if (nama) {
            const kecil = nama.toLowerCase();
            let c = byNama.get(kecil);
            if (!c) {
              const idBaru = await db.customers.add({
                nama,
                telepon: null,
                catatan: null,
                is_active: true,
                created_at: s.created_at,
              });
              c = await db.customers.get(idBaru);
              if (c) byNama.set(kecil, c);
            }
            if (c) {
              customerId = Number(c.id);
              if (s.customer_id !== customerId) {
                await db.sales.put({
                  ...s,
                  customer_id: customerId,
                  customer_nama: c.nama,
                });
              }
            }
          }

          if (s.status === 'selesai') {
            const kasMasuk = s.bon ? s.dibayar : s.total;
            if (kasMasuk > 0 && !saleWithFlow.has(sid)) {
              await db.cashFlows.add({
                tanggal: tanggalLokalDari(s.created_at) ?? todayLokal(),
                tipe: 'masuk',
                kategori: 'penjualan',
                jumlah: kasMasuk,
                keterangan: `Penjualan ${s.no_struk ?? s.uuid}`,
                ref_type: 'sale',
                ref_id: sid,
                shift_id: s.shift_id,
                user_id: s.user_id,
                user_name: s.user_name,
                created_at: s.created_at,
              });
              saleWithFlow.add(sid);
            }
            if (s.bon && !salesWithDebt.has(sid)) {
              await db.debts.add({
                tipe: 'piutang',
                pihak: nama || 'Pelanggan',
                jumlah: s.total,
                dibayar: s.dibayar,
                jatuh_tempo: null,
                keterangan: `Bon ${s.no_struk ?? s.uuid}`,
                status: s.dibayar >= s.total ? 'lunas' : 'belum',
                customer_id: customerId,
                sale_id: sid,
                user_id: s.user_id,
                user_name: s.user_name,
                created_at: s.created_at,
                payments: [],
              });
              salesWithDebt.add(sid);
            }
          }
        }
        await db.settings.put({ key: '_backfill_v3', value: '1' });
      },
    );
    backfillSelesai = true;
  } catch {
    /* backfill tidak boleh menghalangi halaman; coba lagi pada permintaan berikutnya */
  }
}

/* ======================================================================
 * Util stok
 * ==================================================================== */

async function ubahStokProduk(
  productId: number,
  deltaBase: number,
): Promise<void> {
  const product = await db.products.get(productId);
  if (!product) return;
  const row = await db.cachedStock.get(productId);
  const baru = barisStok(
    product,
    (row?.stok_base ?? 0) + deltaBase,
    (product.units ?? []).map((u) => ({ unit_id: u.unit_id, unit_name: u.unit_name, isi: u.isi })),
  );
  await db.cachedStock.put(baru);
}

/* ======================================================================
 * Customers
 * ==================================================================== */

interface CustomerRow {
  id: number;
  nama: string;
  telepon: string | null;
  catatan: string | null;
  is_active: boolean;
  created_at: string;
  jumlah_transaksi: number;
  sisa_piutang: number;
}

async function barisPelanggan(c: DbCustomer): Promise<CustomerRow> {
  const sales = await db.sales.toArray();
  const kecil = c.nama.trim().toLowerCase();
  const jumlah = sales.filter(
    (s) =>
      s.customer_id === c.id ||
      (s.customer_id == null && (s.nama_pelanggan ?? '').trim().toLowerCase() === kecil),
  ).length;
  const debts = await db.debts.where('customer_id').equals(Number(c.id)).toArray();
  const sisa = debts
    .filter((d) => d.tipe === 'piutang' && d.status === 'belum')
    .reduce((a, d) => a + Math.max(0, d.jumlah - d.dibayar), 0);
  return {
    id: Number(c.id),
    nama: c.nama,
    telepon: c.telepon,
    catatan: c.catatan,
    is_active: c.is_active,
    created_at: c.created_at,
    jumlah_transaksi: jumlah,
    sisa_piutang: sisa,
  };
}

export async function listCustomersLokal(params: URLSearchParams): Promise<CustomerRow[]> {
  const q = teks(params.get('q'))?.toLowerCase() ?? null;
  const aktif = teks(params.get('aktif'));
  const limit = limitOf(params.get('limit'), 500, 1000);
  let rows = await db.customers.toArray();
  if (q) {
    rows = rows.filter(
      (c) =>
        c.nama.toLowerCase().includes(q) || (c.telepon ?? '').toLowerCase().includes(q),
    );
  }
  if (aktif === 'true' || aktif === 'false') {
    const mau = aktif === 'true';
    rows = rows.filter((c) => c.is_active === mau);
  }
  const hasil = await Promise.all(rows.map(barisPelanggan));
  hasil.sort(
    (a, b) =>
      Number(b.is_active) - Number(a.is_active) ||
      b.sisa_piutang - a.sisa_piutang ||
      a.nama.localeCompare(b.nama, 'id'),
  );
  return hasil.slice(0, limit);
}

async function pastikanNamaPelangganUnik(nama: string, kecualiId: number | null): Promise<void> {
  const kecil = nama.trim().toLowerCase();
  const semua = await db.customers.toArray();
  if (semua.some((c) => c.id !== kecualiId && c.nama.trim().toLowerCase() === kecil)) {
    gagal(422, 'Nama pelanggan sudah dipakai');
  }
}

export async function simpanCustomerLokal(
  id: number | null,
  body: Record<string, unknown>,
): Promise<CustomerRow> {
  const nama = teks(body.nama);
  if (!nama) gagal(422, 'Nama pelanggan wajib diisi');
  await pastikanNamaPelangganUnik(nama!, id);
  const now = new Date().toISOString();
  if (id !== null) {
    const ada = await db.customers.get(id);
    if (!ada) gagal(404, 'Pelanggan tidak ditemukan');
    await db.customers.put({
      ...ada!,
      nama: nama!,
      telepon: teks(body.telepon),
      catatan: teks(body.catatan),
      is_active: boole(body.is_active),
      updated_at: now,
    });
    await catatAudit('customers.update', 'customers', id, { nama });
  } else {
    const baruId = await db.customers.add({
      nama: nama!,
      telepon: teks(body.telepon),
      catatan: teks(body.catatan),
      is_active: boole(body.is_active),
      created_at: now,
      updated_at: now,
    });
    await catatAudit('customers.create', 'customers', Number(baruId), { nama });
    const row = await db.customers.get(baruId);
    return barisPelanggan(row!);
  }
  const row = await db.customers.get(id!);
  return barisPelanggan(row!);
}

export async function nonaktifkanCustomerLokal(id: number): Promise<void> {
  const ada = await db.customers.get(id);
  if (!ada) gagal(404, 'Pelanggan tidak ditemukan');
  await db.customers.put({ ...ada!, is_active: false, updated_at: new Date().toISOString() });
  await catatAudit('customers.nonaktif', 'customers', id);
}

/* ======================================================================
 * Sales
 * ==================================================================== */

function barisSaleDetail(
  s: DbSale,
  items: DbSaleItem[],
  sisaPiutang: number,
): Sale {
  return {
    id: Number(s.id),
    uuid: s.uuid,
    no_struk: s.no_struk,
    created_at: s.created_at,
    user_id: s.user_id,
    user: { id: s.user_id, name: s.user_name },
    user_name: s.user_name,
    total: s.total,
    metode_bayar: s.metode_bayar,
    dibayar: s.dibayar,
    kembalian: s.kembalian,
    status: s.status,
    alasan_batal: s.alasan_batal ?? null,
    nama_pelanggan: s.nama_pelanggan,
    customer_id: s.customer_id ?? null,
    customer_nama: s.customer_nama ?? s.nama_pelanggan,
    shift_id: s.shift_id,
    sisa_piutang: sisaPiutang,
    items: items
      .slice()
      .sort((a, b) => Number(a.id ?? 0) - Number(b.id ?? 0))
      .map((it) => ({
        id: it.id,
        product_id: it.product_id,
        product_name: it.product_name,
        unit_id: it.unit_id,
        unit_name: it.unit_name,
        qty: it.qty,
        harga_snapshot: it.harga_snapshot,
        subtotal: it.subtotal,
        harga_diubah: it.harga_diubah,
        alasan_ubah_harga: it.alasan_ubah_harga,
      })),
  };
}

async function sisaPiutangSale(saleId: number): Promise<number> {
  const debts = await db.debts.where('sale_id').equals(saleId).toArray();
  return debts
    .filter((d) => d.status === 'belum')
    .reduce((a, d) => a + Math.max(0, d.jumlah - d.dibayar), 0);
}

export async function listSalesLokal(params: URLSearchParams): Promise<Record<string, unknown>[]> {
  const from = dateOrNull(params.get('from'));
  const to = dateOrNull(params.get('to'));
  const status = teks(params.get('status'));
  if (status && status !== 'selesai' && status !== 'dibatalkan') {
    gagal(422, "status harus 'selesai' atau 'dibatalkan'");
  }
  const q = teks(params.get('q'))?.toLowerCase() ?? null;
  const limit = limitOf(params.get('limit'), 100, 1000);
  let rows = await db.sales.toArray();
  if (from) rows = rows.filter((s) => (tanggalLokalDari(s.created_at) ?? '') >= from);
  if (to) rows = rows.filter((s) => (tanggalLokalDari(s.created_at) ?? '') <= to);
  if (status) rows = rows.filter((s) => s.status === status);
  if (q) {
    rows = rows.filter((s) =>
      [s.no_struk, s.uuid, s.nama_pelanggan, s.user_name]
        .some((t) => (t ?? '').toLowerCase().includes(q)),
    );
  }
  rows.sort((a, b) => b.created_at.localeCompare(a.created_at) || Number(b.id) - Number(a.id));
  rows = rows.slice(0, limit);
  const saleIds = rows.map((s) => Number(s.id));
  const items = (await db.saleItems.toArray()).filter((it) => saleIds.includes(it.sale_id));
  const jumlahItem = new Map<number, number>();
  for (const it of items) jumlahItem.set(it.sale_id, (jumlahItem.get(it.sale_id) ?? 0) + it.qty);
  return rows.map((s) => ({
    id: Number(s.id),
    uuid: s.uuid,
    no_struk: s.no_struk,
    created_at: s.created_at,
    user_name: s.user_name,
    total: s.total,
    metode_bayar: s.metode_bayar,
    dibayar: s.dibayar,
    kembalian: s.kembalian,
    status: s.status,
    nama_pelanggan: s.nama_pelanggan,
    customer_id: s.customer_id ?? null,
    shift_id: s.shift_id,
    items_count: jumlahItem.get(Number(s.id)) ?? 0,
  }));
}

export async function detailSaleLokal(id: number): Promise<Sale> {
  const s = await db.sales.get(id);
  if (!s) gagal(404, 'Transaksi tidak ditemukan');
  const items = await db.saleItems.where('sale_id').equals(id).toArray();
  const sisa = await sisaPiutangSale(id);
  return barisSaleDetail(s!, items, sisa);
}

export async function detailSaleByUuidLokal(uuid: string): Promise<Sale> {
  const s = await db.sales.where('uuid').equals(uuid).first();
  if (!s) gagal(404, 'Transaksi tidak ditemukan');
  const items = await db.saleItems.where('sale_id').equals(Number(s!.id)).toArray();
  const sisa = await sisaPiutangSale(Number(s!.id));
  return barisSaleDetail(s!, items, sisa);
}

async function hapusSalesBatch(
  sales: DbSale[],
  restore: boolean,
): Promise<{ ok: true; deleted: number; restored_movements: number; restore_stock: boolean }> {
  const user = sesiPengguna();
  const now = new Date().toISOString();
  const ids = sales.map((s) => Number(s.id));
  let restored = 0;
  const semuaItems = (await db.saleItems.toArray()).filter((it) => ids.includes(it.sale_id));

  if (restore) {
    const restorable = sales.filter((s) => s.status === 'selesai').map((s) => Number(s.id));
    if (restorable.length) {
      const perProduk = new Map<number, { qty: number; nama: string }>();
      for (const it of semuaItems) {
        if (!restorable.includes(it.sale_id)) continue;
        const cur = perProduk.get(it.product_id);
        const tambah = it.isi_snapshot * it.qty;
        perProduk.set(it.product_id, { qty: (cur?.qty ?? 0) + tambah, nama: it.product_name });
      }
      for (const [productId, info] of perProduk) {
        const s = sales.find((x) => restorable.includes(Number(x.id)) && semuaItems.some(
          (it) => it.sale_id === Number(x.id) && it.product_id === productId,
        ));
        await db.stockMovements.add({
          product_id: productId,
          product_name: info.nama,
          type: 'penyesuaian',
          qty_base: info.qty,
          note: `Hapus transaksi ${s?.no_struk ?? s?.uuid ?? ''}`.trim(),
          user_id: user.id,
          user_name: user.name,
          created_at: now,
          reference_type: 'sale',
          reference_id: s ? Number(s.id) : null,
        });
        await ubahStokProduk(productId, info.qty);
        restored += 1;
      }
    }
  }

  const debts = (await db.debts.toArray()).filter((d) => d.sale_id !== null && ids.includes(Number(d.sale_id)));
  const debtIds = debts.map((d) => Number(d.id));
  const flows = await db.cashFlows.toArray();
  const flowIds = flows
    .filter(
      (f) =>
        (f.ref_type === 'sale' && f.ref_id !== null && ids.includes(f.ref_id)) ||
        (f.ref_type === 'debt' && f.ref_id !== null && debtIds.includes(f.ref_id)),
    )
    .map((f) => Number(f.id));
  if (flowIds.length) await db.cashFlows.bulkDelete(flowIds);
  if (debtIds.length) await db.debts.bulkDelete(debtIds);
  await db.saleItems.bulkDelete(semuaItems.map((it) => Number(it.id)));
  await db.sales.bulkDelete(ids);

  return { ok: true, deleted: ids.length, restored_movements: restored, restore_stock: restore };
}

export async function hapusSaleLokal(id: number, restore: boolean): Promise<Record<string, unknown>> {
  const s = await db.sales.get(id);
  if (!s) return gagal(404, 'Transaksi tidak ditemukan');
  const hasil = await db.transaction(
    'rw',
    [db.sales, db.saleItems, db.debts, db.cashFlows, db.stockMovements, db.cachedStock, db.products],
    () => hapusSalesBatch([s], restore),
  );
  await catatAudit('sales.delete', 'sales', id, { ...hasil, restore_stock: restore });
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('th-shift-berubah'));
  return hasil;
}

export async function purgeSalesLokal(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const from = dateOrNull(body.from);
  const to = dateOrNull(body.to);
  if (!from || !to) gagal(422, 'from dan to wajib diisi dengan format YYYY-MM-DD');
  if (from! > to!) gagal(422, 'from tidak boleh lebih besar dari to');
  const status = teks(body.status);
  if (status && status !== 'selesai' && status !== 'dibatalkan') {
    gagal(422, "status harus 'selesai' atau 'dibatalkan'");
  }
  const restore = boole(body.restore_stock, true);
  const semua = await db.sales.toArray();
  const target = semua.filter((s) => {
    const tgl = tanggalLokalDari(s.created_at) ?? '';
    return tgl >= from! && tgl <= to! && (!status || s.status === status);
  });
  const hasil = target.length
    ? await db.transaction(
        'rw',
        [db.sales, db.saleItems, db.debts, db.cashFlows, db.stockMovements, db.cachedStock, db.products],
        () => hapusSalesBatch(target, restore),
      )
    : { ok: true as const, deleted: 0, restored_movements: 0, restore_stock: restore };
  await catatAudit('sales.purge', 'sales', null, { from, to, status: status || null, ...hasil });
  if (typeof window !== 'undefined' && hasil.deleted > 0) {
    window.dispatchEvent(new Event('th-shift-berubah'));
  }
  return { ...hasil, from, to };
}

/* ======================================================================
 * Shifts
 * ==================================================================== */

async function lengkapiShift(row: DbShift): Promise<Shift> {
  const id = Number(row.id);
  const flows = (await db.cashFlows.where('shift_id').equals(id).toArray()).sort(
    (a, b) => a.created_at.localeCompare(b.created_at) || Number(a.id) - Number(b.id),
  );
  const kasMasuk = flows.filter((f) => f.tipe === 'masuk').reduce((a, f) => a + f.jumlah, 0);
  const kasKeluar = flows.filter((f) => f.tipe === 'keluar').reduce((a, f) => a + f.jumlah, 0);
  const sales = (await db.sales.where('shift_id').equals(id).toArray()).filter((s) => s.status === 'selesai');
  const saleIds = new Set(sales.map((s) => Number(s.id)));
  const items = (await db.saleItems.toArray())
    .filter((it) => saleIds.has(it.sale_id))
    .reduce((a, it) => a + it.qty, 0);
  const rincian: KasShift[] = flows.map((f) => ({
    id: Number(f.id),
    tipe: f.tipe,
    kategori: f.kategori ?? '',
    jumlah: f.jumlah,
    keterangan: f.keterangan,
    ref_type: f.ref_type,
    jam: jamLokalDari(f.created_at),
    user_name: f.user_name,
  }));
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
    omzet: sales.reduce((a, s) => a + s.total, 0),
    items,
    rincian,
  };
}

export async function listShiftsLokal(params: URLSearchParams): Promise<Shift[]> {
  const from = dateOrNull(params.get('from'));
  const to = dateOrNull(params.get('to'));
  const limit = limitOf(params.get('limit'), 100, 1000);
  let rows = await db.shifts.toArray();
  if (from) rows = rows.filter((s) => (tanggalLokalDari(s.dibuka_pada) ?? '') >= from);
  if (to) rows = rows.filter((s) => (tanggalLokalDari(s.dibuka_pada) ?? '') <= to);
  rows.sort((a, b) => b.dibuka_pada.localeCompare(a.dibuka_pada));
  rows = rows.slice(0, limit);
  return Promise.all(rows.map(lengkapiShift));
}

export async function detailShiftLokal(id: number): Promise<Shift> {
  const row = await db.shifts.get(id);
  if (!row) gagal(404, 'Shift tidak ditemukan');
  return lengkapiShift(row!);
}

/* ======================================================================
 * Purchases
 * ==================================================================== */

function barisPurchase(p: DbPurchase, itemsCount: number): Purchase & Record<string, unknown> {
  return {
    id: Number(p.id),
    tanggal: p.tanggal,
    supplier: p.supplier,
    note: p.note,
    total: p.total ?? 0,
    void: p.void ?? false,
    created_at: p.created_at,
    user_id: p.user_id,
    user_name: p.user_name,
    items_count: itemsCount,
  };
}

export async function listPurchasesLokal(params: URLSearchParams): Promise<Purchase[]> {
  const from = dateOrNull(params.get('from'));
  const to = dateOrNull(params.get('to'));
  const supplier = teks(params.get('supplier'))?.toLowerCase() ?? null;
  const limit = limitOf(params.get('limit'), 100, 1000);
  let rows = await db.purchases.toArray();
  if (from) rows = rows.filter((p) => p.tanggal >= from);
  if (to) rows = rows.filter((p) => p.tanggal <= to);
  if (supplier) rows = rows.filter((p) => (p.supplier ?? '').toLowerCase().includes(supplier));
  rows.sort((a, b) => b.tanggal.localeCompare(a.tanggal) || Number(b.id) - Number(a.id));
  rows = rows.slice(0, limit);
  const items = await db.purchaseItems.toArray();
  const count = new Map<number, number>();
  for (const it of items) count.set(it.purchase_id, (count.get(it.purchase_id) ?? 0) + 1);
  return rows.map((p) => barisPurchase(p, count.get(Number(p.id)) ?? 0));
}

export async function detailPurchaseLokal(id: number): Promise<Purchase & Record<string, unknown>> {
  const p = await db.purchases.get(id);
  if (!p) gagal(404, 'Pembelian tidak ditemukan');
  const items = (await db.purchaseItems.where('purchase_id').equals(id).toArray()).sort(
    (a, b) => Number(a.id ?? 0) - Number(b.id ?? 0),
  );
  return {
    ...barisPurchase(p!, items.length),
    user: { id: p!.user_id ?? 0, name: p!.user_name ?? '' },
    items: items.map((it) => ({
      id: it.id,
      product_id: it.product_id,
      product_name: it.product_name,
      unit_id: it.unit_id,
      unit_name: it.unit_name,
      qty: it.qty,
      isi_snapshot: it.isi_snapshot,
      harga_beli: it.harga_beli,
      subtotal: it.subtotal,
    })),
  };
}

export async function simpanPurchaseLokal(body: Record<string, unknown>): Promise<Purchase> {
  const items = body.items;
  if (!Array.isArray(items) || items.length === 0) gagal(422, 'items tidak boleh kosong');
  const tanggal = dateOrNull(body.tanggal) ?? todayLokal();
  if (body.tanggal !== undefined && body.tanggal !== null && body.tanggal !== '' && !dateOrNull(body.tanggal)) {
    gagal(422, 'tanggal tidak valid (YYYY-MM-DD)');
  }
  const supplier = teks(body.supplier);
  const note = teks(body.note);
  const user = await penggunaLokal();
  const now = new Date().toISOString();

  const hasil = await db.transaction(
    'rw',
    [db.purchases, db.purchaseItems, db.products, db.stockMovements, db.cachedStock, db.cashFlows],
    async () => {
      const lines: {
        product_id: number;
        product_name: string;
        unit_id: number;
        unit_name: string;
        qty: number;
        isi_snapshot: number;
      }[] = [];
      for (const raw of items as Record<string, unknown>[]) {
        const productId = bulat(raw.product_id);
        const unitId = bulat(raw.unit_id);
        const qty = bulat(raw.qty);
        if (productId === null) gagal(422, 'product_id item tidak valid');
        if (unitId === null) gagal(422, 'unit_id item tidak valid');
        if (qty === null || qty <= 0) gagal(422, 'qty item harus bilangan bulat lebih dari 0');
        const product = await db.products.get(productId!);
        if (!product) gagal(422, 'Produk item tidak ditemukan');
        const unit = product!.units.find((u) => u.unit_id === unitId);
        if (!unit) gagal(422, 'Satuan itu tidak terdaftar untuk produk pada item');
        lines.push({
          product_id: product!.id,
          product_name: product!.name,
          unit_id: unit!.unit_id,
          unit_name: unit!.unit_name,
          qty: qty!,
          isi_snapshot: unit!.isi,
        });
      }
      const purchaseId = await db.purchases.add({
        tanggal,
        supplier,
        note,
        total: 0,
        void: false,
        user_id: user.id,
        user_name: user.name,
        created_at: now,
      });
      for (const l of lines) {
        await db.purchaseItems.add({
          purchase_id: purchaseId,
          product_id: l.product_id,
          product_name: l.product_name,
          unit_id: l.unit_id,
          unit_name: l.unit_name,
          qty: l.qty,
          isi_snapshot: l.isi_snapshot,
          harga_beli: null,
          subtotal: null,
        });
        const qtyBase = l.isi_snapshot * l.qty;
        await db.stockMovements.add({
          product_id: l.product_id,
          product_name: l.product_name,
          type: 'masuk',
          qty_base: qtyBase,
          note: `Pembelian${supplier ? ` ${supplier}` : ''}`,
          user_id: user.id,
          user_name: user.name,
          created_at: new Date(`${tanggal}T12:00:00`).toISOString(),
          reference_type: 'purchase',
          reference_id: purchaseId,
        });
        await ubahStokProduk(l.product_id, qtyBase);
      }
      return purchaseId;
    },
  );
  await catatAudit('purchases.create', 'purchases', Number(hasil), { supplier, tanggal, items: (items as unknown[]).length });
  return detailPurchaseLokal(Number(hasil));
}

export async function hapusPurchaseLokal(id: number): Promise<{ ok: true }> {
  const p = await db.purchases.get(id);
  if (!p) return gagal(404, 'Pembelian tidak ditemukan');
  const user = await penggunaLokal();
  const now = new Date().toISOString();
  await db.transaction(
    'rw',
    [db.purchases, db.purchaseItems, db.products, db.stockMovements, db.cachedStock, db.cashFlows],
    async () => {
      const items = await db.purchaseItems.where('purchase_id').equals(id).toArray();
      const perProduk = new Map<number, { qty: number; nama: string }>();
      for (const it of items) {
        const cur = perProduk.get(it.product_id);
        perProduk.set(it.product_id, {
          qty: (cur?.qty ?? 0) + it.isi_snapshot * it.qty,
          nama: it.product_name,
        });
      }
      for (const [productId, info] of perProduk) {
        await db.stockMovements.add({
          product_id: productId,
          product_name: info.nama,
          type: 'penyesuaian',
          qty_base: -info.qty,
          note: `Hapus pembelian${p.supplier ? ` ${p.supplier}` : ''}`,
          user_id: user.id,
          user_name: user.name,
          created_at: now,
          reference_type: 'purchase',
          reference_id: id,
        });
        await ubahStokProduk(productId, -info.qty);
      }
      const flows = await db.cashFlows.toArray();
      const buang = flows.filter((f) => f.ref_type === 'purchase' && f.ref_id === id).map((f) => Number(f.id));
      if (buang.length) await db.cashFlows.bulkDelete(buang);
      await db.purchaseItems.bulkDelete(items.map((it) => Number(it.id)));
      await db.purchases.delete(id);
    },
  );
  await catatAudit('purchases.delete', 'purchases', id, { supplier: p.supplier, tanggal: p.tanggal });
  return { ok: true };
}

/* ======================================================================
 * Returns
 * ==================================================================== */

const TIPE_RETUR = ['penjualan', 'pembelian'] as const;

function barisRetur(
  r: DbReturn,
  it: DbReturnItem,
): Retur & Record<string, unknown> {
  return {
    id: Number(r.id),
    tipe: r.tipe,
    ref_id: r.ref_id,
    sale_id: r.sale_id,
    purchase_id: r.purchase_id,
    no_struk: r.no_struk,
    tanggal: r.tanggal,
    total: r.total,
    note: r.note,
    product_id: it.product_id,
    product_name: it.product_name,
    unit_id: it.unit_id,
    unit_name: it.unit_name,
    qty: it.qty,
    jumlah: it.jumlah,
    alasan: it.alasan,
    created_at: r.created_at,
    user_name: r.user_name,
    items: [
      {
        id: it.id,
        product_id: it.product_id,
        product_name: it.product_name,
        unit_id: it.unit_id,
        unit_name: it.unit_name,
        qty: it.qty,
        jumlah: it.jumlah,
        subtotal: it.jumlah,
      },
    ],
  };
}

export async function listReturnsLokal(params: URLSearchParams): Promise<Record<string, unknown>[]> {
  const tipe = teks(params.get('tipe'));
  if (tipe && !TIPE_RETUR.includes(tipe as (typeof TIPE_RETUR)[number])) {
    gagal(422, "tipe harus 'penjualan' atau 'pembelian'");
  }
  const from = dateOrNull(params.get('from'));
  const to = dateOrNull(params.get('to'));
  const limit = limitOf(params.get('limit'), 100, 1000);
  let rows = await db.returns.toArray();
  if (tipe) rows = rows.filter((r) => r.tipe === tipe);
  if (from) rows = rows.filter((r) => (tanggalLokalDari(r.created_at) ?? '') >= from);
  if (to) rows = rows.filter((r) => (tanggalLokalDari(r.created_at) ?? '') <= to);
  rows.sort((a, b) => b.created_at.localeCompare(a.created_at) || Number(b.id) - Number(a.id));
  rows = rows.slice(0, limit);
  const allItems = await db.returnItems.toArray();
  const out: Record<string, unknown>[] = [];
  for (const r of rows) {
    const items = allItems.filter((it) => it.return_id === Number(r.id));
    if (!items.length) continue;
    for (const it of items) out.push(barisRetur(r, it));
  }
  return out;
}

export async function simpanReturnLokal(body: Record<string, unknown>): Promise<Retur & Record<string, unknown>> {
  const tipe = teks(body.tipe);
  if (!tipe || !TIPE_RETUR.includes(tipe as (typeof TIPE_RETUR)[number])) {
    gagal(422, "tipe harus 'penjualan' atau 'pembelian'");
  }
  const productId = bulat(body.product_id);
  const unitId = bulat(body.unit_id);
  const qty = bulat(body.qty);
  const jumlah = bulat(body.jumlah);
  const alasan = teks(body.alasan);
  const refId = body.ref_id === undefined || body.ref_id === null ? null : bulat(body.ref_id);
  if (productId === null) gagal(422, 'product_id wajib diisi');
  if (unitId === null) gagal(422, 'unit_id wajib diisi');
  if (qty === null || qty <= 0) gagal(422, 'qty harus bilangan bulat lebih dari 0');
  if (jumlah === null || jumlah < 0) gagal(422, 'jumlah harus bilangan bulat >= 0');
  if (!alasan) gagal(422, 'alasan wajib diisi');
  if (body.ref_id !== undefined && body.ref_id !== null && refId === null) gagal(422, 'ref_id tidak valid');

  const product = await db.products.get(productId!);
  if (!product) gagal(422, 'Produk tidak ditemukan');
  const unit = product!.units.find((u) => u.unit_id === unitId);
  if (!unit) gagal(422, 'Satuan itu tidak terdaftar untuk produk ini');

  let noStruk: string | null = null;
  let saleId: number | null = null;
  let purchaseId: number | null = null;
  if (refId !== null) {
    if (tipe === 'penjualan') {
      const s = await db.sales.get(refId);
      if (s) {
        noStruk = s.no_struk;
        saleId = Number(s.id);
      }
    } else {
      const p = await db.purchases.get(refId);
      if (p) {
        purchaseId = Number(p.id);
      }
    }
  }

  const user = await penggunaLokal();
  const now = new Date().toISOString();
  const tanggal = todayLokal();
  const shift = await shiftTerbukaLokal();

  const returnId = await db.transaction(
    'rw',
    [db.returns, db.returnItems, db.stockMovements, db.cachedStock, db.products, db.cashFlows],
    async () => {
      const id = await db.returns.add({
        tipe: tipe as 'penjualan' | 'pembelian',
        ref_id: refId,
        sale_id: saleId,
        purchase_id: purchaseId,
        no_struk: noStruk,
        tanggal,
        total: jumlah!,
        note: alasan,
        user_id: user.id,
        user_name: user.name,
        created_at: now,
      });
      await db.returnItems.add({
        return_id: id,
        product_id: product!.id,
        product_name: product!.name,
        unit_id: unit!.unit_id,
        unit_name: unit!.unit_name,
        qty: qty!,
        isi_snapshot: unit!.isi,
        jumlah: jumlah!,
        alasan: alasan!,
      });
      const qtyBase = unit!.isi * qty! * (tipe === 'penjualan' ? 1 : -1);
      await db.stockMovements.add({
        product_id: product!.id,
        product_name: product!.name,
        type: tipe === 'penjualan' ? 'masuk' : 'keluar',
        qty_base: qtyBase,
        note: `Retur ${tipe}: ${alasan}`,
        user_id: user.id,
        user_name: user.name,
        created_at: now,
        reference_type: 'return',
        reference_id: id,
      });
      await ubahStokProduk(product!.id, qtyBase);
      if (jumlah! > 0) {
        await db.cashFlows.add({
          tanggal,
          tipe: tipe === 'penjualan' ? 'keluar' : 'masuk',
          kategori: tipe === 'penjualan' ? 'retur_penjualan' : 'retur_pembelian',
          jumlah: jumlah!,
          keterangan: `Retur ${tipe}: ${alasan}`,
          ref_type: 'return',
          ref_id: id,
          shift_id: shift ? Number(shift.id) : null,
          user_id: user.id,
          user_name: user.name,
          created_at: now,
        });
      }
      return id;
    },
  );
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('th-shift-berubah'));
  const r = await db.returns.get(Number(returnId));
  const it = (await db.returnItems.where('return_id').equals(Number(returnId)).toArray())[0];
  return barisRetur(r!, it!);
}

export async function hapusReturnLokal(id: number): Promise<{ ok: true }> {
  const r = await db.returns.get(id);
  if (!r) return gagal(404, 'Retur tidak ditemukan');
  const user = await penggunaLokal();
  const now = new Date().toISOString();
  await db.transaction(
    'rw',
    [db.returns, db.returnItems, db.stockMovements, db.cachedStock, db.products, db.cashFlows],
    async () => {
      const items = await db.returnItems.where('return_id').equals(id).toArray();
      for (const it of items) {
        const qtyBase = it.isi_snapshot * it.qty * (r.tipe === 'penjualan' ? -1 : 1);
        await db.stockMovements.add({
          product_id: it.product_id,
          product_name: it.product_name,
          type: 'penyesuaian',
          qty_base: qtyBase,
          note: 'Hapus retur',
          user_id: user.id,
          user_name: user.name,
          created_at: now,
          reference_type: 'return',
          reference_id: id,
        });
        await ubahStokProduk(it.product_id, qtyBase);
      }
      const flows = (await db.cashFlows.toArray())
        .filter((f) => f.ref_type === 'return' && f.ref_id === id)
        .map((f) => Number(f.id));
      if (flows.length) await db.cashFlows.bulkDelete(flows);
      await db.returnItems.bulkDelete(items.map((it) => Number(it.id)));
      await db.returns.delete(id);
    },
  );
  await catatAudit('returns.delete', 'returns', id, { tipe: r.tipe, qty: r.total });
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('th-shift-berubah'));
  return { ok: true };
}

/* ======================================================================
 * Debts
 * ==================================================================== */

const TIPE_DEBT = ['utang', 'piutang'] as const;

async function barisDebt(d: DbDebt, noStruk?: string | null): Promise<Record<string, unknown>> {
  let no: string | null = noStruk ?? null;
  if (no === null && d.sale_id !== null) {
    const s = await db.sales.get(d.sale_id);
    no = s?.no_struk ?? null;
  }
  return {
    id: Number(d.id),
    tipe: d.tipe,
    pihak: d.pihak,
    jumlah: d.jumlah,
    dibayar: d.dibayar,
    sisa: Math.max(0, d.jumlah - d.dibayar),
    jatuh_tempo: d.jatuh_tempo,
    keterangan: d.keterangan,
    status: d.status,
    created_at: d.created_at,
    customer_id: d.customer_id,
    sale_id: d.sale_id,
    no_struk: no,
    user_name: d.user_name,
  };
}

export async function listDebtsLokal(params: URLSearchParams): Promise<Record<string, unknown>[]> {
  const tipe = teks(params.get('tipe'));
  const status = teks(params.get('status'));
  if (tipe && !TIPE_DEBT.includes(tipe as (typeof TIPE_DEBT)[number])) {
    gagal(422, "tipe harus 'utang' atau 'piutang'");
  }
  if (status && status !== 'belum' && status !== 'lunas') {
    gagal(422, "status harus 'belum' atau 'lunas'");
  }
  const limit = limitOf(params.get('limit'), 200, 1000);
  let rows = await db.debts.toArray();
  if (tipe) rows = rows.filter((d) => d.tipe === tipe);
  if (status) rows = rows.filter((d) => d.status === status);
  rows.sort(
    (a, b) =>
      a.status.localeCompare(b.status) ||
      b.created_at.localeCompare(a.created_at) ||
      Number(b.id) - Number(a.id),
  );
  rows = rows.slice(0, limit);
  return Promise.all(rows.map((d) => barisDebt(d)));
}

export async function saldoDebtPelangganLokal(params: URLSearchParams): Promise<{ tipe: string; rows: PelangganSaldo[] }> {
  const tipe = teks(params.get('tipe')) ?? 'piutang';
  if (!TIPE_DEBT.includes(tipe as (typeof TIPE_DEBT)[number])) {
    gagal(422, "tipe harus 'utang' atau 'piutang'");
  }
  const debts = (await db.debts.toArray()).filter((d) => d.tipe === tipe && d.status === 'belum');
  const customers = await db.customers.toArray();
  const petaCust = new Map(customers.map((c) => [Number(c.id), c]));
  const grup = new Map<string, PelangganSaldo>();
  for (const d of debts) {
    const c = d.customer_id !== null ? petaCust.get(Number(d.customer_id)) : undefined;
    const nama = c?.nama ?? d.pihak;
    const kunci = `${d.customer_id ?? 'x'}|${nama.trim().toLowerCase()}`;
    const sisa = Math.max(0, d.jumlah - d.dibayar);
    const cur = grup.get(kunci);
    if (!cur) {
      grup.set(kunci, {
        customer_id: d.customer_id ?? null,
        nama,
        telepon: c?.telepon ?? '',
        jumlah_bon: 1,
        sisa,
        bon_tertua: d.created_at,
        jatuh_tempo_terdekat: d.jatuh_tempo ?? null,
      });
    } else {
      cur.jumlah_bon += 1;
      cur.sisa += sisa;
      if (d.created_at < cur.bon_tertua) cur.bon_tertua = d.created_at;
      if (d.jatuh_tempo && (!cur.jatuh_tempo_terdekat || d.jatuh_tempo < cur.jatuh_tempo_terdekat)) {
        cur.jatuh_tempo_terdekat = d.jatuh_tempo;
      }
    }
  }
  const rows = [...grup.values()].sort(
    (a, b) => b.sisa - a.sisa || a.nama.localeCompare(b.nama, 'id'),
  );
  return { tipe, rows };
}

export async function simpanDebtLokal(
  id: number | null,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const user = sesiPengguna();
  const now = new Date().toISOString();
  if (id === null) {
    const tipe = teks(body.tipe);
    const pihak = teks(body.pihak);
    const jumlah = bulat(body.jumlah);
    if (!tipe || !TIPE_DEBT.includes(tipe as (typeof TIPE_DEBT)[number])) {
      gagal(422, "tipe harus 'utang' atau 'piutang'");
    }
    if (!pihak) gagal(422, 'pihak wajib diisi');
    if (jumlah === null || jumlah <= 0) gagal(422, 'jumlah harus bilangan bulat lebih dari 0');
    const dibayar = body.dibayar === undefined || body.dibayar === null ? 0 : bulat(body.dibayar);
    if (dibayar === null || dibayar < 0) gagal(422, 'dibayar harus bilangan bulat >= 0');
    if (dibayar! > jumlah!) gagal(422, 'dibayar tidak boleh lebih besar dari jumlah');
    const jatuhTempoRaw = body.jatuh_tempo;
    const jatuhTempo = dateOrNull(jatuhTempoRaw);
    if (
      jatuhTempoRaw !== undefined &&
      jatuhTempoRaw !== null &&
      jatuhTempoRaw !== '' &&
      !jatuhTempo
    ) {
      gagal(422, 'jatuh_tempo tidak valid (YYYY-MM-DD)');
    }
    const baruId = await db.debts.add({
      tipe: tipe as 'utang' | 'piutang',
      pihak: pihak!,
      jumlah: jumlah!,
      dibayar: dibayar!,
      jatuh_tempo: jatuhTempo,
      keterangan: teks(body.keterangan),
      status: dibayar! >= jumlah! ? 'lunas' : 'belum',
      customer_id: null,
      sale_id: null,
      user_id: user.id,
      user_name: user.name,
      created_at: now,
      payments: [],
    });
    const row = await db.debts.get(baruId);
    return barisDebt(row!);
  }

  // PUT: hanya data bon; dibayar/status tidak bisa diubah langsung.
  if (body.dibayar !== undefined && body.dibayar !== null) {
    gagal(
      422,
      'dibayar tidak bisa diubah di sini. Catat pelunasan lewat tombol Bayar agar kas dan riwayatnya ikut tercatat.',
    );
  }
  const found = await db.debts.get(id);
  if (!found) gagal(404, 'Hutang/piutang tidak ditemukan');

  const tipeInput = body.tipe === undefined ? null : teks(body.tipe);
  if (tipeInput !== null && !TIPE_DEBT.includes(tipeInput as (typeof TIPE_DEBT)[number])) {
    gagal(422, "tipe harus 'utang' atau 'piutang'");
  }
  const jumlahInput = body.jumlah === undefined ? null : bulat(body.jumlah);
  if (body.jumlah !== undefined && (jumlahInput === null || jumlahInput <= 0)) {
    gagal(422, 'jumlah harus bilangan bulat lebih dari 0');
  }
  const jatuhTempo = body.jatuh_tempo === undefined ? null : dateOrNull(body.jatuh_tempo);
  if (
    body.jatuh_tempo !== undefined &&
    body.jatuh_tempo !== null &&
    body.jatuh_tempo !== '' &&
    !jatuhTempo
  ) {
    gagal(422, 'jatuh_tempo tidak valid (YYYY-MM-DD)');
  }
  const jumlahAkhir = jumlahInput ?? found!.jumlah;
  const dibayarAkhir = found!.dibayar;
  if (dibayarAkhir > jumlahAkhir) {
    gagal(422, `Jumlah tidak boleh lebih kecil dari yang sudah dibayar (${dibayarAkhir})`);
  }
  const statusInput = body.status === undefined ? null : teks(body.status);
  if (statusInput !== null && statusInput !== 'belum' && statusInput !== 'lunas') {
    gagal(422, "status harus 'belum' atau 'lunas'");
  }
  const statusAkhir: 'belum' | 'lunas' = dibayarAkhir >= jumlahAkhir ? 'lunas' : 'belum';
  if (statusInput !== null && statusInput !== statusAkhir) {
    gagal(
      422,
      statusAkhir === 'lunas'
        ? 'Bon ini sudah lunas; status tidak perlu diubah.'
        : 'Status lunas hanya bisa lewat tombol Bayar, supaya kas dan riwayatnya ikut tercatat.',
    );
  }
  const next: DbDebt = {
    ...found!,
    tipe: (tipeInput as 'utang' | 'piutang') ?? found!.tipe,
    pihak: body.pihak === undefined ? found!.pihak : teks(body.pihak) ?? found!.pihak,
    jumlah: jumlahAkhir,
    dibayar: dibayarAkhir,
    jatuh_tempo: body.jatuh_tempo === undefined ? found!.jatuh_tempo : jatuhTempo,
    keterangan: body.keterangan === undefined ? found!.keterangan : teks(body.keterangan),
    status: statusAkhir,
  };
  await db.debts.put(next);
  const row = await db.debts.get(id);
  return barisDebt(row!);
}

export async function bayarDebtLokal(id: number, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const jumlah = bulat(body.jumlah);
  if (jumlah === null || jumlah <= 0) gagal(422, 'jumlah harus bilangan bulat lebih dari 0');
  const user = await penggunaLokal();
  const shift = await shiftTerbukaLokal();
  const now = new Date().toISOString();
  const hasil = await db.transaction(
    'rw',
    [db.debts, db.cashFlows, db.shifts, db.sales],
    async () => {
      const d = await db.debts.get(id);
      if (!d) gagal(404, 'Hutang/piutang tidak ditemukan');
      if (d!.status === 'lunas') gagal(422, 'Bon ini sudah lunas');
      if (d!.dibayar + jumlah! > d!.jumlah) {
        gagal(422, `Pelunasan melebihi sisa (sisa ${d!.jumlah - d!.dibayar})`);
      }
      const dibayar = d!.dibayar + jumlah!;
      const lunas = dibayar >= d!.jumlah;
      const payments = [...(d!.payments ?? [])];
      const nextPayId = payments.reduce((m, p) => Math.max(m, p.id), 0) + 1;
      payments.push({
        id: nextPayId,
        jumlah: jumlah!,
        catatan: teks(body.catatan),
        user_id: user.id,
        user_name: user.name,
        created_at: now,
      });
      await db.debts.put({ ...d!, dibayar, status: lunas ? 'lunas' : 'belum', payments });
      await db.cashFlows.add({
        tanggal: todayLokal(),
        tipe: d!.tipe === 'piutang' ? 'masuk' : 'keluar',
        kategori: 'pelunasan',
        jumlah: jumlah!,
        keterangan: `Pelunasan ${d!.tipe} ${d!.pihak}`,
        ref_type: 'debt',
        ref_id: id,
        shift_id: shift ? Number(shift.id) : null,
        user_id: user.id,
        user_name: user.name,
        created_at: now,
      });
      const row = await db.debts.get(id);
      return barisDebt(row!);
    },
  );
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('th-shift-berubah'));
  return hasil;
}

export async function hapusDebtLokal(id: number): Promise<{ ok: true }> {
  const d = await db.debts.get(id);
  if (!d) gagal(404, 'Hutang/piutang tidak ditemukan');
  await db.transaction('rw', [db.debts, db.cashFlows], async () => {
    const flows = (await db.cashFlows.toArray())
      .filter((f) => f.ref_type === 'debt' && f.ref_id === id)
      .map((f) => Number(f.id));
    if (flows.length) await db.cashFlows.bulkDelete(flows);
    await db.debts.delete(id);
  });
  await catatAudit('debts.delete', 'debts', id, { tipe: d!.tipe, pihak: d!.pihak, jumlah: d!.jumlah });
  return { ok: true };
}

/* ======================================================================
 * Cash flows
 * ==================================================================== */

function barisCashFlow(f: DbCashFlow, saldo?: number): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: Number(f.id),
    tanggal: f.tanggal,
    tipe: f.tipe,
    kategori: f.kategori,
    jumlah: f.jumlah,
    keterangan: f.keterangan,
    note: f.keterangan,
    ref_type: f.ref_type,
    ref_id: f.ref_id,
    shift_id: f.shift_id,
    created_at: f.created_at,
    user_name: f.user_name,
  };
  if (saldo !== undefined) out.saldo = saldo;
  return out;
}

export async function listCashFlowsLokal(params: URLSearchParams): Promise<Record<string, unknown>> {
  const from = dateOrNull(params.get('from')) ?? monthStartLokal();
  const to = dateOrNull(params.get('to')) ?? todayLokal();
  const tipe = teks(params.get('tipe'));
  const kategori = teks(params.get('kategori'));
  if (tipe && tipe !== 'masuk' && tipe !== 'keluar') gagal(422, "tipe harus 'masuk' atau 'keluar'");

  const semua = await db.cashFlows.toArray();
  const cocokFilter = (f: DbCashFlow) =>
    (!tipe || f.tipe === tipe) && (!kategori || f.kategori === kategori);
  const opening = semua
    .filter((f) => f.tanggal < from && cocokFilter(f))
    .reduce((a, f) => a + (f.tipe === 'masuk' ? f.jumlah : -f.jumlah), 0);
  const rows = semua
    .filter((f) => f.tanggal >= from && f.tanggal <= to && cocokFilter(f))
    .sort((a, b) => a.tanggal.localeCompare(b.tanggal) || Number(a.id) - Number(b.id));

  let saldo = opening;
  let masuk = 0;
  let keluar = 0;
  const out = rows.map((f) => {
    if (f.tipe === 'masuk') masuk += f.jumlah;
    else keluar += f.jumlah;
    saldo += f.tipe === 'masuk' ? f.jumlah : -f.jumlah;
    return barisCashFlow(f, saldo);
  });
  return {
    from,
    to,
    tipe,
    kategori,
    saldo_awal: opening,
    masuk,
    keluar,
    saldo,
    rows: out,
  };
}

export async function summaryCashFlowsLokal(params: URLSearchParams): Promise<CashFlowSummary & Record<string, unknown>> {
  const from = dateOrNull(params.get('from')) ?? monthStartLokal();
  const to = dateOrNull(params.get('to')) ?? todayLokal();
  const semua = await db.cashFlows.toArray();
  const dalam = semua.filter((f) => f.tanggal >= from && f.tanggal <= to);
  const masuk = dalam.filter((f) => f.tipe === 'masuk').reduce((a, f) => a + f.jumlah, 0);
  const keluar = dalam.filter((f) => f.tipe === 'keluar').reduce((a, f) => a + f.jumlah, 0);
  const saldoAwal = semua
    .filter((f) => f.tanggal < from)
    .reduce((a, f) => a + (f.tipe === 'masuk' ? f.jumlah : -f.jumlah), 0);
  const grup = new Map<string, { kategori: string | null; tipe: string; total: number }>();
  for (const f of dalam) {
    const k = `${f.kategori ?? ''}|${f.tipe}`;
    const cur = grup.get(k);
    if (cur) cur.total += f.jumlah;
    else grup.set(k, { kategori: f.kategori, tipe: f.tipe, total: f.jumlah });
  }
  const byKategori = [...grup.values()].sort(
    (a, b) => b.total - a.total || (a.kategori ?? '').localeCompare(b.kategori ?? ''),
  );
  return {
    from,
    to,
    masuk,
    keluar,
    saldo: masuk - keluar,
    saldo_awal: saldoAwal,
    saldo_akhir: saldoAwal + masuk - keluar,
    by_kategori: byKategori,
  };
}

export async function simpanCashFlowLokal(
  id: number | null,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const user = sesiPengguna();
  if (id === null) {
    const tipe = teks(body.tipe);
    const kategori = teks(body.kategori);
    const jumlah = bulat(body.jumlah);
    if (tipe !== 'masuk' && tipe !== 'keluar') gagal(422, "tipe harus 'masuk' atau 'keluar'");
    if (!kategori) gagal(422, 'kategori wajib diisi');
    if (jumlah === null || jumlah <= 0) gagal(422, 'jumlah harus bilangan bulat lebih dari 0');
    const tanggal =
      body.tanggal === undefined || body.tanggal === null || body.tanggal === ''
        ? todayLokal()
        : dateOrNull(body.tanggal);
    if (!tanggal) gagal(422, 'tanggal tidak valid (YYYY-MM-DD)');
    const now = new Date().toISOString();
    const baruId = await db.cashFlows.add({
      tanggal: tanggal!,
      tipe: tipe as 'masuk' | 'keluar',
      kategori: kategori!,
      jumlah: jumlah!,
      keterangan: teks(body.keterangan),
      ref_type: null,
      ref_id: null,
      shift_id: null,
      user_id: user.id,
      user_name: user.name,
      created_at: now,
    });
    await catatAudit('cashflows.create', 'cash_flows', Number(baruId), {
      tipe,
      kategori,
      jumlah,
      tanggal,
    });
    const row = await db.cashFlows.get(baruId);
    return barisCashFlow(row!);
  }

  const found = await db.cashFlows.get(id);
  if (!found) gagal(404, 'Baris kas tidak ditemukan');
  if (found!.ref_type) {
    gagal(422, `Baris kas otomatis (${found!.ref_type}) tidak bisa diubah; ubah transaksinya`);
  }
  const tipe = body.tipe === undefined ? null : teks(body.tipe);
  if (tipe !== null && tipe !== 'masuk' && tipe !== 'keluar') gagal(422, "tipe harus 'masuk' atau 'keluar'");
  const jumlah = body.jumlah === undefined ? null : bulat(body.jumlah);
  if (jumlah !== null && jumlah <= 0) gagal(422, 'jumlah harus bulat >= 1');
  const tanggal = body.tanggal === undefined ? null : dateOrNull(body.tanggal);
  if (body.tanggal !== undefined && !tanggal) gagal(422, 'tanggal tidak valid (YYYY-MM-DD)');
  const next: DbCashFlow = {
    ...found!,
    tipe: (tipe as 'masuk' | 'keluar') ?? found!.tipe,
    kategori: body.kategori === undefined ? found!.kategori : teks(body.kategori),
    jumlah: jumlah ?? found!.jumlah,
    tanggal: tanggal ?? found!.tanggal,
    keterangan: body.keterangan === undefined ? found!.keterangan : teks(body.keterangan),
  };
  await db.cashFlows.put(next);
  await catatAudit('cashflows.update', 'cash_flows', id, {
    tipe: next.tipe,
    jumlah: next.jumlah,
    tanggal: next.tanggal,
  });
  const row = await db.cashFlows.get(id);
  return barisCashFlow(row!);
}

export async function hapusCashFlowLokal(id: number): Promise<{ ok: true }> {
  const found = await db.cashFlows.get(id);
  if (!found) gagal(404, 'Baris kas tidak ditemukan');
  await db.cashFlows.delete(id);
  await catatAudit('cashflows.delete', 'cash_flows', id);
  return { ok: true };
}

/* ======================================================================
 * Audit logs
 * ==================================================================== */

export async function listAuditLogsLokal(params: URLSearchParams): Promise<Record<string, unknown>[]> {
  const from = dateOrNull(params.get('from'));
  const to = dateOrNull(params.get('to'));
  const aksi = teks(params.get('aksi'));
  const entitas = teks(params.get('entitas'));
  const q = teks(params.get('q'))?.toLowerCase() ?? null;
  const limit = limitOf(params.get('limit'), 200, 1000);
  let rows = await db.auditLogs.toArray();
  if (from) rows = rows.filter((r) => (tanggalLokalDari(r.created_at) ?? '') >= from);
  if (to) rows = rows.filter((r) => (tanggalLokalDari(r.created_at) ?? '') <= to);
  if (aksi) rows = rows.filter((r) => r.aksi.toLowerCase().includes(aksi.toLowerCase()));
  if (entitas) rows = rows.filter((r) => r.entitas === entitas);
  if (q) {
    rows = rows.filter((r) =>
      [r.user_name, r.aksi, r.entitas, JSON.stringify(r.detail ?? '')]
        .some((t) => (t ?? '').toLowerCase().includes(q)),
    );
  }
  rows.sort((a, b) => b.created_at.localeCompare(a.created_at) || Number(b.id) - Number(a.id));
  return rows.slice(0, limit).map((r) => ({
    id: Number(r.id),
    created_at: r.created_at,
    user_id: r.user_id,
    user_name: r.user_name,
    aksi: r.aksi,
    entitas: r.entitas,
    entitas_id: r.entitas_id,
    detail: r.detail,
    ip: r.ip,
  }));
}

/* ======================================================================
 * Users (API) — memakai ulang usersLocal agar hash & aturan tetap satu pintu
 * ==================================================================== */

async function userAman(): Promise<UserRow[]> {
  const rows = await db.users.toArray();
  return rows
    .map(kePengguna)
    .sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

function bungkusErrorUser(err: unknown): never {
  if (err instanceof LocalError) throw err;
  throw new LocalError(422, err instanceof Error ? err.message : 'Gagal menyimpan pengguna');
}

const POLA_USERNAME = /^[a-z0-9._-]{3,32}$/;

async function ubahUserAman(
  id: number,
  input: {
    name: string;
    username: string;
    role: 'kasir' | 'superadmin';
    is_active: boolean;
    password?: string;
    passwordLama?: string;
  },
  currentUserId: number,
): Promise<UserRow> {
  const name = input.name.trim();
  if (!name) gagal(422, 'Nama lengkap wajib diisi.');
  if (name.length > 80) gagal(422, 'Nama lengkap maksimal 80 karakter.');
  const username = input.username.trim().toLowerCase();
  if (!POLA_USERNAME.test(username)) {
    gagal(422, 'Username 3–32 karakter, hanya huruf kecil, angka, titik, garis bawah, atau strip.');
  }
  if (input.role !== 'superadmin' && input.role !== 'kasir') gagal(422, 'Role tidak dikenali.');

  const target = await db.users.get(id);
  if (!target) gagal(404, 'Akun tidak ditemukan.');
  const semua = await db.users.toArray();
  if (semua.some((u) => u.id !== id && u.username.toLowerCase() === username)) {
    gagal(422, 'Username sudah dipakai akun lain.');
  }
  const sendiri = id === currentUserId;
  if (sendiri) {
    if (input.role !== target!.role) gagal(422, 'Role akun sendiri tidak bisa diubah.');
    if (!input.is_active) gagal(422, 'Akun sendiri tidak bisa dinonaktifkan.');
  }
  const superadminLain = semua.filter(
    (u) => u.id !== id && u.role === 'superadmin' && u.is_active,
  ).length;
  if (!(input.role === 'superadmin' && input.is_active) && superadminLain === 0) {
    gagal(422, 'Minimal harus ada satu akun Superadmin aktif.');
  }

  // Hash & verifikasi password di LUAR transaksi Dexie (crypto.subtle bukan promise Dexie).
  let hashBaru: { hash: string; salt: string; iterations: number } | null = null;
  if (input.password) {
    const salah = validasiPassword(input.password);
    if (salah) gagal(422, salah);
    if (sendiri) {
      if (!input.passwordLama) {
        gagal(422, 'Password lama wajib diisi untuk mengganti password sendiri.');
      }
      const cocok = await cocokPassword(input.passwordLama!, target!);
      if (!cocok) gagal(422, 'Password lama salah.');
      if (input.password === input.passwordLama) {
        gagal(422, 'Password baru harus berbeda dari password lama.');
      }
    }
    hashBaru = await hashPassword(input.password);
  }

  const perubahan: Partial<DbUser> = {
    name,
    username,
    role: input.role,
    is_active: input.is_active,
    updated_at: new Date().toISOString(),
  };
  if (hashBaru) {
    Object.assign(perubahan, {
      password_hash: hashBaru.hash,
      password_salt: hashBaru.salt,
      password_iterations: hashBaru.iterations,
    });
  }
  await db.users.update(id, perubahan);
  const hasil = await db.users.get(id);
  if (!hasil) gagal(404, 'Akun tidak ditemukan.');
  return kePengguna(hasil!);
}

export async function listUsersLokal(): Promise<UserRow[]> {
  return userAman();
}

export async function simpanUserLokal(
  id: number | null,
  body: Record<string, unknown>,
): Promise<UserRow> {
  try {
    if (id === null) {
      const hasil = await tambahPengguna({
        name: String(body.name ?? ''),
        username: String(body.username ?? ''),
        password: String(body.password ?? ''),
        role: body.role === 'superadmin' ? 'superadmin' : 'kasir',
        is_active: boole(body.is_active),
      });
      await catatAudit('users.create', 'users', hasil.id, { username: hasil.username, role: hasil.role });
      return hasil;
    }
    const target = await db.users.get(id);
    if (!target) gagal(404, 'User tidak ditemukan');
    const sesi = sesiPengguna();
    const sendiri = id === sesi.id;
    const password = body.password === undefined || body.password === null ? '' : String(body.password);
    // Kasir hanya boleh mengganti passwordnya sendiri; data akun milik superadmin.
    if (sendiri && sesi.role !== 'superadmin') {
      const ubahLain =
        (teks(body.role) !== null && teks(body.role) !== target!.role) ||
        (body.is_active !== undefined && boole(body.is_active, target!.is_active) !== target!.is_active) ||
        (teks(body.username) !== null && teks(body.username) !== target!.username) ||
        (teks(body.name) !== null && teks(body.name) !== target!.name);
      if (ubahLain) gagal(403, 'Hanya superadmin yang boleh mengubah data akun');
    }
    const hasil = await ubahUserAman(
      id,
      {
        name: teks(body.name) ?? target!.name,
        username: teks(body.username) ?? target!.username,
        role: (teks(body.role) as 'kasir' | 'superadmin' | null) ?? target!.role,
        is_active: boole(body.is_active, target!.is_active),
        password: password || undefined,
        passwordLama:
          body.password_lama === undefined || body.password_lama === null
            ? undefined
            : String(body.password_lama),
      },
      sesi.id,
    );
    await catatAudit('users.update', 'users', id, {
      username: hasil.username,
      role: hasil.role,
      is_active: hasil.is_active,
      ...(password ? { password_diganti: true, oleh_sendiri: sendiri } : {}),
    });
    return hasil;
  } catch (err) {
    return bungkusErrorUser(err);
  }
}

export async function hapusUserLokal(id: number): Promise<{ ok: true }> {
  try {
    const sesi = sesiPengguna();
    const target = await db.users.get(id);
    if (!target) gagal(404, 'User tidak ditemukan');
    if (id === sesi.id) gagal(422, 'Tidak bisa menghapus akun sendiri');
    await hapusPengguna(id, sesi.id);
    await catatAudit('users.delete', 'users', id, { username: target!.username });
    return { ok: true };
  } catch (err) {
    return bungkusErrorUser(err);
  }
}

/* ======================================================================
 * Settings
 * ==================================================================== */

export async function ambilSettingsLokal(): Promise<Record<string, unknown>> {
  return (await bacaSettings()) as unknown as Record<string, unknown>;
}

export async function simpanSettingsApiLokal(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const nama = teks(body.toko_nama);
  if (!nama) gagal(422, 'toko_nama wajib diisi');
  await simpanSettingsLokal(body);
  const hasil = await bacaSettings();
  await catatAudit('settings.update', 'settings', null, hasil);
  return hasil as unknown as Record<string, unknown>;
}
