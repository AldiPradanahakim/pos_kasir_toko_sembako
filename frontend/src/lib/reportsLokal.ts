import {
  db,
  type DbCashFlow,
  type DbDebt,
  type DbPurchase,
  type DbPurchaseItem,
  type DbReturn,
  type DbReturnItem,
  type DbSale,
  type DbSaleItem,
  type DbShift,
  type DbStockMovement,
} from '../db';
import { displayStok } from './format';
import {
  buildCsv,
  dateOrNull,
  gagal,
  monthStartLokal,
  todayLokal,
  tanggalLokalDari,
} from './lokalUtil';
import type { Product, StockRow } from '../types';

const kanvas = () => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });
const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const angkaAtau = (v: unknown, dflt: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : dflt;
};

function range(params: URLSearchParams): { from: string; to: string } {
  return {
    from: dateOrNull(params.get('from')) ?? monthStartLokal(),
    to: dateOrNull(params.get('to')) ?? todayLokal(),
  };
}

function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const akhir = Date.parse(`${to}T00:00:00Z`);
  let mulai = Date.parse(`${from}T00:00:00Z`);
  if (Number.isNaN(mulai) || Number.isNaN(akhir) || mulai > akhir) return out;
  let batas = 3700;
  while (mulai <= akhir && batas-- > 0) {
    out.push(new Date(mulai).toISOString().slice(0, 10));
    mulai += 86400000;
  }
  return out;
}

function dayBefore(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
}

interface DataLaporan {
  sales: DbSale[];
  saleItems: DbSaleItem[];
  cashFlows: DbCashFlow[];
  debts: DbDebt[];
  shifts: DbShift[];
  products: Product[];
  stock: StockRow[];
  stockMovements: DbStockMovement[];
  purchases: DbPurchase[];
  purchaseItems: DbPurchaseItem[];
  returns: DbReturn[];
  returnItems: DbReturnItem[];
}

async function muatData(): Promise<DataLaporan> {
  const [
    sales,
    saleItems,
    cashFlows,
    debts,
    shifts,
    products,
    stock,
    stockMovements,
    purchases,
    purchaseItems,
    returns,
    returnItems,
  ] = await Promise.all([
    db.sales.toArray(),
    db.saleItems.toArray(),
    db.cashFlows.toArray(),
    db.debts.toArray(),
    db.shifts.toArray(),
    db.products.toArray(),
    db.cachedStock.toArray(),
    db.stockMovements.toArray(),
    db.purchases.toArray(),
    db.purchaseItems.toArray(),
    db.returns.toArray(),
    db.returnItems.toArray(),
  ]);
  return {
    sales,
    saleItems,
    cashFlows,
    debts,
    shifts,
    products,
    stock,
    stockMovements,
    purchases,
    purchaseItems,
    returns,
    returnItems,
  };
}

function saleSelesai(s: DbSale): boolean {
  return s.status === 'selesai';
}

function tanggalSale(s: DbSale): string {
  return tanggalLokalDari(s.created_at) ?? '';
}

function saleIdsDalam(data: DataLaporan, from: string, to: string): Set<number> {
  const ids = new Set<number>();
  for (const s of data.sales) {
    if (!saleSelesai(s)) continue;
    const tgl = tanggalSale(s);
    if (tgl >= from && tgl <= to) ids.add(Number(s.id));
  }
  return ids;
}

function namaKategoriProduk(
  data: DataLaporan,
  productId: number,
): { id: number | null; nama: string } {
  const p = data.products.find((x) => x.id === productId);
  if (!p) return { id: null, nama: 'Tanpa kategori' };
  return { id: p.category_id ?? null, nama: p.category_name ?? 'Tanpa kategori' };
}

function nilaiStok(data: DataLaporan): { modal: number; jual: number; produk: number } {
  let modal = 0;
  let jual = 0;
  let produk = 0;
  for (const s of data.stock) {
    if (s.stok_base <= 0) continue;
    const p = data.products.find((x) => x.id === s.product_id);
    if (!p || !p.units.length) continue;
    const perBase = [...p.units].sort((a, b) => a.isi - b.isi || a.unit_id - b.unit_id)[0];
    if (!perBase || perBase.isi <= 0) continue;
    modal += Math.round((s.stok_base * (perBase.harga_modal ?? 0)) / perBase.isi);
    jual += Math.round((s.stok_base * perBase.harga_jual) / perBase.isi);
    produk += 1;
  }
  return { modal, jual, produk };
}

function ringkasPenjualan(
  data: DataLaporan,
  from: string,
  to: string,
): { omzet: number; transaksi: number; laba_kotor: number; jumlah_item: number } {
  const ids = saleIdsDalam(data, from, to);
  let omzet = 0;
  let transaksi = 0;
  for (const s of data.sales) {
    if (!ids.has(Number(s.id))) continue;
    omzet += s.total;
    transaksi += 1;
  }
  let laba = 0;
  let jumlahItem = 0;
  for (const it of data.saleItems) {
    if (!ids.has(it.sale_id)) continue;
    laba += (it.harga_snapshot - it.harga_modal_snapshot) * it.qty;
    jumlahItem += it.qty;
  }
  return { omzet, transaksi, laba_kotor: laba, jumlah_item: jumlahItem };
}

function kasKeluarOperasional(f: DbCashFlow): boolean {
  return f.tipe === 'keluar' && f.kategori !== 'pembelian' && f.kategori !== 'pembatalan';
}

/* ======================================================================
 * Endpoint laporan
 * ==================================================================== */

export async function laporanLokal(pathname: string, params: URLSearchParams): Promise<unknown> {
  const data = await muatData();

  if (pathname === '/reports/omzet') {
    const hariIni = todayLokal();
    const awalBulan = hariIni.slice(0, 7) + '-01';
    const awalTahun = hariIni.slice(0, 4) + '-01-01';
    const pick = (from: string, to: string) => {
      const r = ringkasPenjualan(data, from, to);
      return { total: r.omzet, transaksi: r.transaksi };
    };
    const idsHari = saleIdsDalam(data, hariIni, hariIni);
    const items = data.saleItems.filter((it) => idsHari.has(it.sale_id)).reduce((a, it) => a + it.qty, 0);
    return {
      hari_ini: pick(hariIni, hariIni),
      bulan_ini: pick(awalBulan, hariIni),
      tahun_ini: pick(awalTahun, hariIni),
      hari_ini_items: items,
    };
  }

  if (pathname === '/reports/dashboard') {
    const { from, to } = range(params);
    const hariIni = todayLokal();
    const hari = ringkasPenjualan(data, hariIni, hariIni);
    const ringkas = ringkasPenjualan(data, from, to);
    const ids = saleIdsDalam(data, from, to);

    const dailyMap = new Map<string, { transaksi: number; omzet: number; laba: number }>();
    for (const s of data.sales) {
      if (!ids.has(Number(s.id))) continue;
      const tgl = tanggalSale(s);
      const cur = dailyMap.get(tgl) ?? { transaksi: 0, omzet: 0, laba: 0 };
      cur.transaksi += 1;
      cur.omzet += s.total;
      dailyMap.set(tgl, cur);
    }
    for (const it of data.saleItems) {
      if (!ids.has(it.sale_id)) continue;
      const s = data.sales.find((x) => Number(x.id) === it.sale_id);
      if (!s) continue;
      const tgl = tanggalSale(s);
      const cur = dailyMap.get(tgl) ?? { transaksi: 0, omzet: 0, laba: 0 };
      cur.laba += (it.harga_snapshot - it.harga_modal_snapshot) * it.qty;
      dailyMap.set(tgl, cur);
    }
    const harian = datesBetween(from, to).map((tanggal) => ({
      tanggal,
      omzet: dailyMap.get(tanggal)?.omzet ?? 0,
      transaksi: dailyMap.get(tanggal)?.transaksi ?? 0,
      laba: dailyMap.get(tanggal)?.laba ?? 0,
    }));

    const topMap = new Map<number, { nama: string; qty: number; omzet: number }>();
    for (const it of data.saleItems) {
      if (!ids.has(it.sale_id)) continue;
      const cur = topMap.get(it.product_id) ?? { nama: it.product_name, qty: 0, omzet: 0 };
      cur.qty += it.qty;
      cur.omzet += it.harga_snapshot * it.qty;
      topMap.set(it.product_id, cur);
    }
    const terlaris = [...topMap.entries()]
      .map(([product_id, v]) => ({ product_id, nama: v.nama, qty: v.qty, omzet: v.omzet }))
      .sort((a, b) => b.qty - a.qty || b.omzet - a.omzet)
      .slice(0, 10);

    const stok_menipis = data.stock
      .filter((s) => s.stok_base <= 0)
      .sort((a, b) => a.stok_base - b.stok_base || a.name.localeCompare(b.name, 'id'))
      .slice(0, 20)
      .map((s) => ({
        product_id: s.product_id,
        nama: s.name,
        stok_base: s.stok_base,
        display: s.display,
        izin_minus: s.izin_minus === true,
      }));

    const nilai = nilaiStok(data);
    const kasDalam = data.cashFlows.filter((f) => f.tanggal >= from && f.tanggal <= to);
    const kas = {
      masuk: kasDalam.filter((f) => f.tipe === 'masuk').reduce((a, f) => a + f.jumlah, 0),
      keluar: kasDalam.filter((f) => f.tipe === 'keluar').reduce((a, f) => a + f.jumlah, 0),
      saldo: data.cashFlows
        .filter((f) => f.tanggal <= to)
        .reduce((a, f) => a + (f.tipe === 'masuk' ? f.jumlah : -f.jumlah), 0),
    };
    const operasional = kasDalam.filter(kasKeluarOperasional).reduce((a, f) => a + f.jumlah, 0);

    const hutang = data.debts
      .filter((d) => d.status === 'belum')
      .reduce(
        (acc, d) => {
          const sisa = Math.max(0, d.jumlah - d.dibayar);
          if (d.tipe === 'piutang') acc.piutang_belum_lunas += sisa;
          else acc.utang_belum_lunas += sisa;
          return acc;
        },
        { piutang_belum_lunas: 0, utang_belum_lunas: 0 },
      );

    const katMap = new Map<string, { kategori: string; omzet: number; laba: number }>();
    for (const it of data.saleItems) {
      if (!ids.has(it.sale_id)) continue;
      const kat = namaKategoriProduk(data, it.product_id).nama;
      const cur = katMap.get(kat) ?? { kategori: kat, omzet: 0, laba: 0 };
      cur.omzet += it.harga_snapshot * it.qty;
      cur.laba += (it.harga_snapshot - it.harga_modal_snapshot) * it.qty;
      katMap.set(kat, cur);
    }
    const per_kategori = [...katMap.values()].sort(
      (a, b) => b.omzet - a.omzet || a.kategori.localeCompare(b.kategori, 'id'),
    );

    const kasirMap = new Map<string, { kasir: string; transaksi: number; omzet: number }>();
    for (const s of data.sales) {
      if (!ids.has(Number(s.id))) continue;
      const nama = s.user_name || 'Tanpa nama';
      const cur = kasirMap.get(nama) ?? { kasir: nama, transaksi: 0, omzet: 0 };
      cur.transaksi += 1;
      cur.omzet += s.total;
      kasirMap.set(nama, cur);
    }
    const per_kasir = [...kasirMap.values()].sort(
      (a, b) => b.omzet - a.omzet || a.kasir.localeCompare(b.kasir, 'id'),
    );

    return {
      from,
      to,
      hari_ini: { omzet: hari.omzet, transaksi: hari.transaksi, laba_kotor: hari.laba_kotor },
      ringkasan: {
        omzet: ringkas.omzet,
        transaksi: ringkas.transaksi,
        laba_kotor: ringkas.laba_kotor,
        pengeluaran: operasional,
        laba_bersih: ringkas.laba_kotor - operasional,
        jumlah_item: ringkas.jumlah_item,
      },
      harian,
      terlaris,
      stok_menipis,
      nilai_stok: { modal: nilai.modal, jual: nilai.jual },
      kas,
      hutang_piutang: hutang,
      per_kategori,
      per_kasir,
    };
  }

  if (pathname === '/reports/umum') {
    const { from, to } = range(params);
    const ids = saleIdsDalam(data, from, to);
    let omzet = 0;
    let transaksi = 0;
    for (const s of data.sales) {
      if (!ids.has(Number(s.id))) continue;
      omzet += s.total;
      transaksi += 1;
    }
    let modal = 0;
    let jumlahItem = 0;
    const topMap = new Map<number, { product_name: string; category_name: string; qty: number; omzet: number; laba: number }>();
    for (const it of data.saleItems) {
      if (!ids.has(it.sale_id)) continue;
      modal += it.harga_modal_snapshot * it.qty;
      jumlahItem += it.qty;
      const kat = namaKategoriProduk(data, it.product_id).nama;
      const cur = topMap.get(it.product_id) ?? {
        product_name: it.product_name,
        category_name: kat,
        qty: 0,
        omzet: 0,
        laba: 0,
      };
      cur.qty += it.qty;
      cur.omzet += it.harga_snapshot * it.qty;
      cur.laba += (it.harga_snapshot - it.harga_modal_snapshot) * it.qty;
      topMap.set(it.product_id, cur);
    }
    const produk_terlaris = [...topMap.entries()]
      .map(([product_id, v]) => ({ product_id, ...v }))
      .sort((a, b) => b.qty - a.qty || b.omzet - a.omzet)
      .slice(0, 5);
    const purchases = data.purchases.filter((p) => p.tanggal >= from && p.tanggal <= to);
    const flows = data.cashFlows.filter((f) => f.tanggal >= from && f.tanggal <= to);
    return {
      from,
      to,
      omzet,
      modal,
      laba_kotor: omzet - modal,
      jumlah_transaksi: transaksi,
      jumlah_item: jumlahItem,
      pembelian: purchases.reduce((a, p) => a + (p.total ?? 0), 0),
      pembelian_transaksi: purchases.length,
      pemasukan: flows.filter((f) => f.tipe === 'masuk').reduce((a, f) => a + f.jumlah, 0),
      pengeluaran: flows.filter((f) => f.tipe === 'keluar').reduce((a, f) => a + f.jumlah, 0),
      saldo_kas: data.cashFlows
        .filter((f) => f.tanggal <= to)
        .reduce((a, f) => a + (f.tipe === 'masuk' ? f.jumlah : -f.jumlah), 0),
      produk_terlaris,
    };
  }

  if (pathname === '/reports/transactions') {
    const { from, to } = range(params);
    const status = params.get('status')?.trim() || null;
    if (status && status !== 'selesai' && status !== 'dibatalkan') {
      gagal(422, "status harus 'selesai' atau 'dibatalkan'");
    }
    const q = params.get('q')?.trim().toLowerCase() ?? null;
    const limit = clamp(Number(params.get('limit')) || 1000, 1, 5000);
    const sales = data.sales
      .filter((s) => {
        const tgl = tanggalSale(s);
        if (tgl < from || tgl > to) return false;
        if (status && s.status !== status) return false;
        if (q) {
          const teksCari = `${s.no_struk ?? ''} ${s.nama_pelanggan ?? ''}`.toLowerCase();
          if (!teksCari.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || Number(b.id) - Number(a.id));
    const rows: Record<string, unknown>[] = [];
    for (const s of sales) {
      const items = data.saleItems
        .filter((it) => it.sale_id === Number(s.id))
        .sort((a, b) => Number(a.id ?? 0) - Number(b.id ?? 0));
      for (const it of items) {
        rows.push({
          sale_id: Number(s.id),
          no_struk: s.no_struk,
          tanggal: tanggalSale(s),
          created_at: s.created_at,
          status: s.status,
          metode_bayar: s.metode_bayar,
          total: s.total,
          dibayar: s.dibayar,
          kembalian: s.kembalian,
          nama_pelanggan: s.nama_pelanggan,
          alasan_batal: s.alasan_batal ?? null,
          kasir: s.user_name,
          item_id: it.id,
          product_id: it.product_id,
          product_name: it.product_name,
          unit_name: it.unit_name,
          qty: it.qty,
          isi_snapshot: it.isi_snapshot,
          harga_snapshot: it.harga_snapshot,
          harga_modal_snapshot: it.harga_modal_snapshot,
          subtotal: it.harga_snapshot * it.qty,
          laba: (it.harga_snapshot - it.harga_modal_snapshot) * it.qty,
          harga_diubah: it.harga_diubah,
          alasan_ubah_harga: it.alasan_ubah_harga,
        });
        if (rows.length >= limit) break;
      }
      if (rows.length >= limit) break;
    }
    return rows;
  }

  if (pathname === '/reports/cash-flow') {
    const { from, to } = range(params);
    const flows = data.cashFlows;
    const opening = flows
      .filter((f) => f.tanggal < from)
      .reduce((a, f) => a + (f.tipe === 'masuk' ? f.jumlah : -f.jumlah), 0);
    const harianMap = new Map<string, { masuk: number; keluar: number }>();
    for (const f of flows) {
      if (f.tanggal < from || f.tanggal > to) continue;
      const cur = harianMap.get(f.tanggal) ?? { masuk: 0, keluar: 0 };
      if (f.tipe === 'masuk') cur.masuk += f.jumlah;
      else cur.keluar += f.jumlah;
      harianMap.set(f.tanggal, cur);
    }
    const rows: Record<string, unknown>[] = [];
    let saldo = opening;
    let totalMasuk = 0;
    let totalKeluar = 0;
    for (const tanggal of [...harianMap.keys()].sort()) {
      const v = harianMap.get(tanggal)!;
      totalMasuk += v.masuk;
      totalKeluar += v.keluar;
      saldo += v.masuk - v.keluar;
      rows.push({ tanggal, masuk: v.masuk, keluar: v.keluar, saldo });
    }
    const katMap = new Map<
      string,
      { kategori: string | null; tipe: string; total: number; baris: number }
    >();
    for (const f of flows) {
      if (f.tanggal < from || f.tanggal > to) continue;
      const k = `${f.kategori ?? ''}|${f.tipe}`;
      const cur = katMap.get(k) ?? { kategori: f.kategori, tipe: f.tipe, total: 0, baris: 0 };
      cur.total += f.jumlah;
      cur.baris += 1;
      katMap.set(k, cur);
    }
    const by_kategori = [...katMap.values()].sort(
      (a, b) => b.total - a.total || (a.kategori ?? '').localeCompare(b.kategori ?? ''),
    );
    return {
      from,
      to,
      saldo_awal: opening,
      saldo_akhir: saldo,
      total_masuk: totalMasuk,
      total_keluar: totalKeluar,
      rows,
      by_kategori,
    };
  }

  if (pathname === '/reports/sales') {
    const { from, to } = range(params);
    const ids = saleIdsDalam(data, from, to);
    const map = new Map<string, { transactions: number; total: number }>();
    for (const s of data.sales) {
      if (!ids.has(Number(s.id))) continue;
      const tgl = tanggalSale(s);
      const cur = map.get(tgl) ?? { transactions: 0, total: 0 };
      cur.transactions += 1;
      cur.total += s.total;
      map.set(tgl, cur);
    }
    const rows = [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({ date, transactions: v.transactions, total: v.total }));
    return {
      from,
      to,
      total: rows.reduce((a, r) => a + r.total, 0),
      rows,
    };
  }

  if (pathname === '/reports/sales-by-category') {
    const { from, to } = range(params);
    const ids = saleIdsDalam(data, from, to);
    const map = new Map<
      string,
      { category_id: number | null; category_name: string; qty: number; omzet: number; modal: number; laba: number }
    >();
    for (const it of data.saleItems) {
      if (!ids.has(it.sale_id)) continue;
      const kat = namaKategoriProduk(data, it.product_id);
      const k = `${kat.id ?? 'x'}|${kat.nama}`;
      const cur = map.get(k) ?? {
        category_id: kat.id,
        category_name: kat.nama,
        qty: 0,
        omzet: 0,
        modal: 0,
        laba: 0,
      };
      cur.qty += it.qty;
      cur.omzet += it.harga_snapshot * it.qty;
      cur.modal += it.harga_modal_snapshot * it.qty;
      cur.laba += (it.harga_snapshot - it.harga_modal_snapshot) * it.qty;
      map.set(k, cur);
    }
    const rows = [...map.values()].sort(
      (a, b) => b.omzet - a.omzet || a.category_name.localeCompare(b.category_name, 'id'),
    );
    return {
      from,
      to,
      total_omzet: rows.reduce((a, r) => a + r.omzet, 0),
      total_laba: rows.reduce((a, r) => a + r.laba, 0),
      rows,
    };
  }

  if (pathname === '/reports/purchases') {
    const { from, to } = range(params);
    const purchases = data.purchases.filter((p) => p.tanggal >= from && p.tanggal <= to);
    const ids = new Set(purchases.map((p) => Number(p.id)));
    const items = data.purchaseItems.filter((it) => ids.has(it.purchase_id));
    const perPurchase = new Map<number, { qty: number; qtyBase: number; total: number }>();
    const perProduct = new Map<
      number,
      { product_id: number; product_name: string; qty: number; qty_base: number; total: number }
    >();
    for (const it of items) {
      const p = perPurchase.get(it.purchase_id) ?? { qty: 0, qtyBase: 0, total: 0 };
      p.qty += it.qty;
      p.qtyBase += it.isi_snapshot * it.qty;
      p.total += it.subtotal ?? 0;
      perPurchase.set(it.purchase_id, p);
      const pr = perProduct.get(it.product_id) ?? {
        product_id: it.product_id,
        product_name: it.product_name,
        qty: 0,
        qty_base: 0,
        total: 0,
      };
      pr.qty += it.qty;
      pr.qty_base += it.isi_snapshot * it.qty;
      pr.total += it.subtotal ?? 0;
      perProduct.set(it.product_id, pr);
    }
    const supplierMap = new Map<
      string,
      { supplier: string; transaksi: number; qty: number; qty_base: number; total: number }
    >();
    for (const pu of purchases) {
      const nama = (pu.supplier ?? '').trim() || 'Tanpa supplier';
      const cur = supplierMap.get(nama) ?? { supplier: nama, transaksi: 0, qty: 0, qty_base: 0, total: 0 };
      const r = perPurchase.get(Number(pu.id)) ?? { qty: 0, qtyBase: 0, total: 0 };
      cur.transaksi += 1;
      cur.qty += r.qty;
      cur.qty_base += r.qtyBase;
      cur.total += pu.total ?? 0;
      supplierMap.set(nama, cur);
    }
    const by_supplier = [...supplierMap.values()].sort(
      (a, b) => b.qty_base - a.qty_base || a.supplier.localeCompare(b.supplier, 'id'),
    );
    const by_product = [...perProduct.values()].sort(
      (a, b) => b.qty_base - a.qty_base || a.product_name.localeCompare(b.product_name, 'id'),
    );
    return {
      from,
      to,
      qty: purchases.reduce((a, p) => a + (perPurchase.get(Number(p.id))?.qty ?? 0), 0),
      qty_base: purchases.reduce((a, p) => a + (perPurchase.get(Number(p.id))?.qtyBase ?? 0), 0),
      jumlah_transaksi: purchases.length,
      total: purchases.reduce((a, p) => a + (p.total ?? 0), 0),
      by_supplier,
      by_product,
    };
  }

  if (pathname === '/reports/modal') {
    const { from, to } = range(params);
    const ids = saleIdsDalam(data, from, to);
    let modalTerjual = 0;
    let omzet = 0;
    for (const it of data.saleItems) {
      if (!ids.has(it.sale_id)) continue;
      modalTerjual += it.harga_modal_snapshot * it.qty;
      omzet += it.harga_snapshot * it.qty;
    }
    const nilai = nilaiStok(data);
    return {
      from,
      to,
      modal_tersimpan: nilai.modal,
      produk_bersaldo: nilai.produk,
      modal_terjual: modalTerjual,
      omzet_periode: omzet,
    };
  }

  if (pathname === '/reports/profit-loss') {
    const { from, to } = range(params);
    const ids = saleIdsDalam(data, from, to);
    let omzet = 0;
    let hpp = 0;
    for (const it of data.saleItems) {
      if (!ids.has(it.sale_id)) continue;
      omzet += it.harga_snapshot * it.qty;
      hpp += it.harga_modal_snapshot * it.qty;
    }
    const flows = data.cashFlows.filter((f) => f.tanggal >= from && f.tanggal <= to);
    const operasional = flows.filter(kasKeluarOperasional).reduce((a, f) => a + f.jumlah, 0);
    return {
      from,
      to,
      omzet,
      hpp,
      laba_kotor: omzet - hpp,
      pengeluaran_operasional: operasional,
      pembelian: flows
        .filter((f) => f.tipe === 'keluar' && f.kategori === 'pembelian')
        .reduce((a, f) => a + f.jumlah, 0),
      pembatalan: flows
        .filter((f) => f.tipe === 'keluar' && f.kategori === 'pembatalan')
        .reduce((a, f) => a + f.jumlah, 0),
      pemasukan_lain: flows
        .filter((f) => f.tipe === 'masuk' && f.kategori !== 'penjualan')
        .reduce((a, f) => a + f.jumlah, 0),
      laba_bersih: omzet - hpp - operasional,
    };
  }

  if (pathname === '/reports/returns') {
    const { from, to } = range(params);
    const rows: Record<string, unknown>[] = [];
    const rekap = {
      penjualan: { baris: 0, qty: 0, jumlah: 0 },
      pembelian: { baris: 0, qty: 0, jumlah: 0 },
    };
    const daftar = data.returns
      .filter((r) => {
        const tgl = tanggalLokalDari(r.created_at) ?? r.tanggal;
        return tgl >= from && tgl <= to;
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || Number(b.id) - Number(a.id));
    for (const r of daftar) {
      const items = data.returnItems.filter((it) => it.return_id === Number(r.id));
      for (const it of items) {
        rows.push({
          id: Number(r.id),
          tipe: r.tipe,
          ref_id: r.ref_id,
          product_id: it.product_id,
          product_name: it.product_name,
          unit_id: it.unit_id,
          qty: it.qty,
          jumlah: it.jumlah,
          alasan: it.alasan,
          created_at: r.created_at,
          user_name: r.user_name,
        });
        if (r.tipe === 'pembelian') {
          rekap.pembelian.baris += 1;
          rekap.pembelian.qty += it.qty;
          rekap.pembelian.jumlah += it.jumlah;
        } else {
          rekap.penjualan.baris += 1;
          rekap.penjualan.qty += it.qty;
          rekap.penjualan.jumlah += it.jumlah;
        }
      }
    }
    return {
      from,
      to,
      penjualan: rekap.penjualan,
      pembelian: rekap.pembelian,
      rows,
    };
  }

  if (pathname === '/reports/daily') {
    const date = dateOrNull(params.get('date')) ?? todayLokal();
    const ids = saleIdsDalam(data, date, date);
    let total = 0;
    let transactions = 0;
    for (const s of data.sales) {
      if (!ids.has(Number(s.id))) continue;
      total += s.total;
      transactions += 1;
    }
    const items_count = data.saleItems
      .filter((it) => ids.has(it.sale_id))
      .reduce((a, it) => a + it.qty, 0);
    return { date, transactions, total, items_count };
  }

  if (pathname === '/reports/profit') {
    const { from, to } = range(params);
    const ids = saleIdsDalam(data, from, to);
    const map = new Map<string, { omzet: number; modal: number; laba: number }>();
    for (const it of data.saleItems) {
      if (!ids.has(it.sale_id)) continue;
      const s = data.sales.find((x) => Number(x.id) === it.sale_id);
      if (!s) continue;
      const tgl = tanggalSale(s);
      const cur = map.get(tgl) ?? { omzet: 0, modal: 0, laba: 0 };
      const omzet = it.harga_snapshot * it.qty;
      const modal = it.harga_modal_snapshot * it.qty;
      cur.omzet += omzet;
      cur.modal += modal;
      cur.laba += omzet - modal;
      map.set(tgl, cur);
    }
    const rows = [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({ date, omzet: v.omzet, modal: v.modal, laba: v.laba }));
    const totalOmzet = rows.reduce((a, r) => a + r.omzet, 0);
    const totalModal = rows.reduce((a, r) => a + r.modal, 0);
    return {
      from,
      to,
      total_omzet: totalOmzet,
      total_modal: totalModal,
      laba_kotor: totalOmzet - totalModal,
      rows,
    };
  }

  if (pathname === '/reports/per-kasir') {
    const { from, to } = range(params);
    const rows = laporanPerKasir(data, from, to);
    return { from, to, total: rows.reduce((a, r) => a + angkaAtau(r.omzet, 0), 0), rows };
  }

  if (pathname === '/reports/per-jam') {
    const { from, to } = range(params);
    const rows = laporanPerJam(data, from, to);
    return { from, to, total: rows.reduce((a, r) => a + r.omzet, 0), rows };
  }

  if (pathname === '/reports/price-changes') {
    const { from, to } = range(params);
    return laporanPerubahanHarga(data, from, to);
  }

  if (pathname === '/reports/stock-flow') {
    const { from, to } = range(params);
    return { from, to, rows: laporanArusStok(data, from, to) };
  }

  if (pathname === '/reports/purchase-suggestions') {
    const hari = clamp(bulatAtau(params.get('hari'), 30), 1, 365);
    const ambang = clamp(bulatAtau(params.get('ambang'), 7), 1, 90);
    const items = saranPembelian(data, hari, ambang, 50);
    return { hari, ambang, items };
  }

  gagal(404, 'Laporan tidak dikenal: ' + pathname);
}

function bulatAtau(v: unknown, dflt: number): number {
  const n = Number(v);
  return Number.isInteger(n) ? n : dflt;
}

function tanggalJamLokal(iso: string | null): string | null {
  if (!iso) return null;
  const tgl = tanggalLokalDari(iso);
  if (!tgl) return null;
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${tgl} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function laporanPerKasir(
  data: DataLaporan,
  from: string,
  to: string,
): Record<string, unknown>[] {
  const shifts = data.shifts
    .filter((sh) => {
      const tgl = tanggalLokalDari(sh.dibuka_pada) ?? '';
      return tgl >= from && tgl <= to;
    })
    .sort((a, b) => b.dibuka_pada.localeCompare(a.dibuka_pada));
  const rows: Record<string, unknown>[] = shifts.map((sh) => {
    const id = Number(sh.id);
    const flows = data.cashFlows.filter((f) => f.shift_id === id);
    const arus = flows.reduce((a, f) => a + (f.tipe === 'masuk' ? f.jumlah : -f.jumlah), 0);
    const sales = data.sales.filter((s) => s.shift_id === id && saleSelesai(s));
    const saleIds = new Set(sales.map((s) => Number(s.id)));
    const items = data.saleItems
      .filter((it) => saleIds.has(it.sale_id))
      .reduce((a, it) => a + it.qty, 0);
    return {
      kasir: sh.user_name,
      user_id: sh.user_id,
      shift_mulai: tanggalJamLokal(sh.dibuka_pada),
      shift_selesai: tanggalJamLokal(sh.ditutup_pada),
      modal_awal: sh.modal_awal,
      kas_seharusnya: sh.modal_awal + arus,
      uang_fisik: sh.uang_fisik,
      selisih: sh.selisih,
      transaksi: sales.length,
      omzet: sales.reduce((a, s) => a + s.total, 0),
      items,
    };
  });
  const tanpaShiftMap = new Map<
    string,
    { kasir: string; user_id: number; transaksi: number; omzet: number; items: number }
  >();
  for (const s of data.sales) {
    if (!saleSelesai(s) || s.shift_id !== null) continue;
    const tgl = tanggalSale(s);
    if (tgl < from || tgl > to) continue;
    const kunci = `${s.user_id}|${s.user_name}`;
    const cur = tanpaShiftMap.get(kunci) ?? {
      kasir: s.user_name,
      user_id: s.user_id,
      transaksi: 0,
      omzet: 0,
      items: 0,
    };
    cur.transaksi += 1;
    cur.omzet += s.total;
    cur.items += data.saleItems
      .filter((it) => it.sale_id === Number(s.id))
      .reduce((a, it) => a + it.qty, 0);
    tanpaShiftMap.set(kunci, cur);
  }
  for (const r of [...tanpaShiftMap.values()].sort((a, b) => b.omzet - a.omzet)) {
    rows.push({
      kasir: r.kasir,
      user_id: r.user_id,
      shift_mulai: null,
      shift_selesai: null,
      modal_awal: null,
      kas_seharusnya: null,
      uang_fisik: null,
      selisih: null,
      transaksi: r.transaksi,
      omzet: r.omzet,
      items: r.items,
    });
  }
  return rows;
}

function laporanPerJam(
  data: DataLaporan,
  from: string,
  to: string,
): { jam: string; transaksi: number; omzet: number; items: number }[] {
  const ids = saleIdsDalam(data, from, to);
  const map = new Map<number, { transaksi: number; omzet: number; saleIds: Set<number> }>();
  for (const s of data.sales) {
    if (!ids.has(Number(s.id))) continue;
    const d = new Date(s.created_at);
    const jam = Number.isNaN(d.getTime()) ? 0 : d.getHours();
    const cur = map.get(jam) ?? { transaksi: 0, omzet: 0, saleIds: new Set<number>() };
    cur.transaksi += 1;
    cur.omzet += s.total;
    cur.saleIds.add(Number(s.id));
    map.set(jam, cur);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a - b)
    .map(([jam, v]) => ({
      jam: `${String(jam).padStart(2, '0')}:00`,
      transaksi: v.transaksi,
      omzet: v.omzet,
      items: data.saleItems
        .filter((it) => v.saleIds.has(it.sale_id))
        .reduce((a, it) => a + it.qty, 0),
    }));
}

function laporanPerubahanHarga(
  data: DataLaporan,
  from: string,
  to: string,
): Record<string, unknown>[] {
  const ids = saleIdsDalam(data, from, to);
  const out: Record<string, unknown>[] = [];
  for (const it of data.saleItems) {
    if (!it.harga_diubah || !ids.has(it.sale_id)) continue;
    const s = data.sales.find((x) => Number(x.id) === it.sale_id);
    if (!s) continue;
    const p = data.products.find((x) => x.id === it.product_id);
    const unit = p?.units.find((u) => u.unit_id === it.unit_id);
    out.push({
      sale_id: it.sale_id,
      no_struk: s.no_struk,
      created_at: s.created_at,
      product_name: it.product_name,
      unit_name: it.unit_name,
      qty: it.qty,
      harga_snapshot: it.harga_snapshot,
      harga_normal: unit?.harga_jual ?? it.harga_snapshot,
      alasan_ubah_harga: it.alasan_ubah_harga,
      kasir: s.user_name,
    });
  }
  return out.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
}

function laporanArusStok(
  data: DataLaporan,
  from: string,
  to: string,
): Record<string, unknown>[] {
  const kategoriByProduct = new Map<number, string>();
  const kategoriById = new Map<number, string>();
  for (const p of data.products) {
    kategoriByProduct.set(p.id, p.category_name ?? 'Tanpa kategori');
    if (p.category_id !== null) kategoriById.set(p.category_id, p.category_name ?? 'Tanpa kategori');
  }
  return [...data.products]
    .sort((a, b) => a.name.localeCompare(b.name, 'id'))
    .map((p) => {
      const mov = data.stockMovements.filter((m) => m.product_id === p.id);
      let masuk = 0;
      let keluar = 0;
      let penyesuaian = 0;
      let pembatalan = 0;
      let saldoAkhir = 0;
      for (const m of mov) {
        const tgl = tanggalLokalDari(m.created_at) ?? '';
        if (tgl <= to) saldoAkhir += m.qty_base;
        if (tgl < from || tgl > to) continue;
        if (m.type === 'masuk') masuk += m.qty_base;
        else if (m.type === 'keluar') keluar += -m.qty_base;
        else if (m.type === 'penyesuaian') penyesuaian += m.qty_base;
        else if (m.type === 'pembatalan') pembatalan += m.qty_base;
      }
      return {
        product_id: p.id,
        product_name: p.name,
        category_name: kategoriByProduct.get(p.id) ?? 'Tanpa kategori',
        base_unit: p.base_unit,
        masuk,
        keluar,
        penyesuaian,
        pembatalan,
        saldo_akhir: saldoAkhir,
      };
    });
}

interface SaranItem {
  product_id: number;
  nama: string;
  stok_base: number;
  stok_display: string;
  satuan_hitung: string;
  satuan_hitung_isi: number;
  stok_hitung: number;
  terjual: number;
  rata_per_hari: number;
  hari_tersisa: number | null;
  saran_qty: number;
  alasan: string;
}

function saranPembelian(
  data: DataLaporan,
  hari: number,
  ambang: number,
  batas: number,
): SaranItem[] {
  const to = todayLokal();
  const from = dayBefore(to, hari - 1);
  const salesSelesai = new Map<number, DbSale>();
  for (const s of data.sales) {
    if (saleSelesai(s)) salesSelesai.set(Number(s.id), s);
  }
  const terjualMap = new Map<number, number>();
  for (const m of data.stockMovements) {
    if (m.type !== 'keluar' || m.reference_type !== 'sale' || m.reference_id === null) continue;
    if (!salesSelesai.has(m.reference_id)) continue;
    const tgl = tanggalLokalDari(m.created_at) ?? '';
    if (tgl < from || tgl > to) continue;
    terjualMap.set(m.product_id, (terjualMap.get(m.product_id) ?? 0) - m.qty_base);
  }
  const stokMap = new Map(data.stock.map((s) => [s.product_id, s.stok_base]));
  const nf = kanvas();
  const hasil: { urutan: number; item: SaranItem }[] = [];
  for (const p of data.products) {
    const stokBase = stokMap.get(p.id) ?? 0;
    const terjual = Math.max(0, terjualMap.get(p.id) ?? 0);
    const hariTersisa = terjual > 0 ? round2((stokBase * hari) / terjual) : null;
    const kandidat = (terjual > 0 && hariTersisa !== null && hariTersisa <= ambang) || stokBase <= 0;
    if (!kandidat) continue;
    const unitsDesc = [...p.units].sort((a, b) => b.isi - a.isi || a.unit_name.localeCompare(b.unit_name));
    const terpilih =
      unitsDesc.find((u) => u.unit_id === p.base_unit_id) ??
      unitsDesc.find((u) => u.isi > 1) ??
      null;
    const isi = terpilih && terpilih.isi > 1 ? terpilih.isi : 1;
    const satuanHitung = terpilih ? terpilih.unit_name : p.base_unit;
    const rata = round2(terjual / hari);
    const saranQty = Math.max(1, Math.ceil(Math.max(0, rata * ambang - stokBase) / isi));
    const stokDisplay = displayStok(stokBase, unitsDesc, p.base_unit);
    const item: SaranItem = {
      product_id: p.id,
      nama: p.name,
      stok_base: stokBase,
      stok_display: stokDisplay,
      satuan_hitung: satuanHitung,
      satuan_hitung_isi: isi,
      stok_hitung: round2(stokBase / isi),
      terjual,
      rata_per_hari: rata,
      hari_tersisa: hariTersisa,
      saran_qty: saranQty,
      alasan:
        hariTersisa === null
          ? `Belum ada penjualan dalam ${hari} hari terakhir dan stok ${stokBase < 0 ? 'sudah minus' : 'kosong'} (${stokDisplay}).`
          : `Terjual ${nf.format(terjual)} ${p.base_unit} dalam ${hari} hari, sisa ${nf.format(stokBase)} ${p.base_unit} (${nf.format(hariTersisa)} hari lagi).`,
    };
    hasil.push({ urutan: hariTersisa === null ? Number.POSITIVE_INFINITY : hariTersisa, item });
  }
  hasil.sort((a, b) => a.urutan - b.urutan || a.item.stok_base - b.item.stok_base);
  return hasil.slice(0, batas).map((r) => r.item);
}

/* ======================================================================
 * CSV
 * ==================================================================== */

export async function csvLaporanLokal(
  pathname: string,
  params: URLSearchParams,
): Promise<{ filename: string; content: string }> {
  const data = await muatData();
  const { from, to } = range(params);

  if (pathname === '/reports/per-kasir.csv') {
    const rows = laporanPerKasir(data, from, to);
    const jumlah = (k: string) =>
      rows.reduce((a, r) => a + angkaAtau(r[k], 0), 0);
    const isi = rows.map((r) => [
      r.kasir,
      r.shift_mulai ?? '',
      r.shift_selesai ?? '',
      r.modal_awal ?? '',
      r.kas_seharusnya ?? '',
      r.uang_fisik ?? '',
      r.selisih ?? '',
      r.transaksi,
      r.omzet,
      r.items,
    ]);
    isi.push([
      'TOTAL',
      '',
      '',
      jumlah('modal_awal'),
      jumlah('kas_seharusnya'),
      jumlah('uang_fisik'),
      jumlah('selisih'),
      jumlah('transaksi'),
      jumlah('omzet'),
      jumlah('items'),
    ]);
    return {
      filename: `laporan-per-kasir-${from}-${to}.csv`,
      content: buildCsv(
        [
          'Kasir',
          'Shift Mulai',
          'Shift Selesai',
          'Modal Awal',
          'Kas Seharusnya',
          'Uang Fisik',
          'Selisih Kas',
          'Transaksi',
          'Omzet',
          'Item Terjual',
        ],
        isi,
      ),
    };
  }

  if (pathname === '/reports/per-jam.csv') {
    const rows = laporanPerJam(data, from, to);
    const jumlah = (k: 'transaksi' | 'omzet' | 'items') => rows.reduce((a, r) => a + r[k], 0);
    const isi: unknown[][] = rows.map((r) => [r.jam, r.transaksi, r.omzet, r.items]);
    isi.push(['TOTAL', jumlah('transaksi'), jumlah('omzet'), jumlah('items')]);
    return {
      filename: `laporan-per-jam-${from}-${to}.csv`,
      content: buildCsv(['Jam', 'Transaksi', 'Omzet', 'Item Terjual'], isi),
    };
  }

  if (pathname === '/reports/stock-flow.csv') {
    const rows = laporanArusStok(data, from, to);
    const jumlah = (k: string) => rows.reduce((a, r) => a + angkaAtau(r[k], 0), 0);
    const isi: unknown[][] = rows.map((r) => [
      r.product_name,
      r.category_name,
      r.base_unit,
      r.masuk,
      r.keluar,
      r.penyesuaian,
      r.pembatalan,
      r.saldo_akhir,
    ]);
    isi.push([
      'TOTAL',
      '',
      '',
      jumlah('masuk'),
      jumlah('keluar'),
      jumlah('penyesuaian'),
      jumlah('pembatalan'),
      jumlah('saldo_akhir'),
    ]);
    return {
      filename: `arus-stok-${from}-${to}.csv`,
      content: buildCsv(
        [
          'Produk',
          'Kategori',
          'Satuan Dasar',
          'Masuk',
          'Keluar',
          'Penyesuaian',
          'Pembatalan',
          'Saldo Akhir',
        ],
        isi,
      ),
    };
  }

  if (pathname === '/reports/cash-flow.csv') {
    const flows = data.cashFlows;
    const opening = flows
      .filter((f) => f.tanggal < from)
      .reduce((a, f) => a + (f.tipe === 'masuk' ? f.jumlah : -f.jumlah), 0);
    const map = new Map<string, { masuk: number; keluar: number }>();
    for (const f of flows) {
      if (f.tanggal < from || f.tanggal > to) continue;
      const cur = map.get(f.tanggal) ?? { masuk: 0, keluar: 0 };
      if (f.tipe === 'masuk') cur.masuk += f.jumlah;
      else cur.keluar += f.jumlah;
      map.set(f.tanggal, cur);
    }
    let saldo = opening;
    let totalMasuk = 0;
    let totalKeluar = 0;
    const rows: unknown[][] = [['Saldo Awal', '', '', '', '', opening, '']];
    for (const tanggal of [...map.keys()].sort()) {
      const v = map.get(tanggal)!;
      totalMasuk += v.masuk;
      totalKeluar += v.keluar;
      saldo += v.masuk - v.keluar;
      rows.push(['Harian', tanggal, '', v.masuk, v.keluar, saldo, '']);
    }
    rows.push(['TOTAL', '', '', totalMasuk, totalKeluar, saldo, '']);
    const katMap = new Map<
      string,
      { kategori: string | null; tipe: string; total: number; baris: number }
    >();
    for (const f of flows) {
      if (f.tanggal < from || f.tanggal > to) continue;
      const k = `${f.kategori ?? ''}|${f.tipe}`;
      const cur = katMap.get(k) ?? { kategori: f.kategori, tipe: f.tipe, total: 0, baris: 0 };
      cur.total += f.jumlah;
      cur.baris += 1;
      katMap.set(k, cur);
    }
    for (const k of katMap.values()) {
      rows.push([
        'Kategori',
        '',
        k.kategori,
        k.tipe === 'masuk' ? k.total : '',
        k.tipe === 'keluar' ? k.total : '',
        '',
        k.baris,
      ]);
    }
    return {
      filename: `arus-kas-${from}-${to}.csv`,
      content: buildCsv(
        ['Bagian', 'Tanggal', 'Kategori', 'Masuk', 'Keluar', 'Saldo', 'Baris'],
        rows,
      ),
    };
  }

  if (pathname === '/reports/purchase-suggestions.csv') {
    const hari = clamp(bulatAtau(params.get('hari'), 30), 1, 365);
    const ambang = clamp(bulatAtau(params.get('ambang'), 7), 1, 90);
    const items = saranPembelian(data, hari, ambang, 5000);
    return {
      filename: `saran-pembelian-${todayLokal()}.csv`,
      content: buildCsv(
        ['Nama Barang', 'Saran', 'Satuan', 'Stok Sekarang', `Terjual (${hari} hari)`],
        items.map((it) => [it.nama, it.saran_qty, it.satuan_hitung, it.stok_display, it.terjual]),
      ),
    };
  }

  return gagal(404, 'Berkas CSV tidak tersedia: ' + pathname);
}
