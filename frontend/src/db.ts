import Dexie, { type Table } from 'dexie';
import type {
  Category,
  MetodeBayar,
  Product,
  SaleItemPayload,
  SettingsMap,
  StockRow,
  Unit,
} from './types';

/** Baris satuan produk yang diratakan, untuk pencarian barcode super cepat. */
export interface DbProductUnit {
  product_id: number;
  unit_id: number;
  unit_name: string;
  isi: number;
  harga_jual: number;
  harga_modal?: number;
  barcode: string | null;
}

export interface DbSetting {
  key: string;
  value: string;
}

/**
 * Tabel lama tetap dipertahankan agar berkas lama tetap bisa dikompilasi.
 * Sejak mode lokal penuh, antrean ini selalu kosong dan tidak dipakai lagi.
 */
export interface DbPendingSale {
  uuid: string;
  created_at: string;
  status: 'pending' | 'gagal';
  error?: string;
  payload: {
    uuid: string;
    items: SaleItemPayload[];
    metode_bayar: MetodeBayar;
    dibayar: number;
    created_at: string;
    nama_pelanggan?: string | null;
    bon?: boolean;
  };
}

/** Salinan struk lokal; struk selalu tersedia tanpa server. */
export interface DbReceipt {
  uuid: string;
  no_struk: string;
  sale_id: number | null;
  created_at: string;
  kasir_name: string;
  metode_bayar: MetodeBayar;
  dibayar: number;
  kembalian: number;
  total: number;
  pending: boolean;
  nama_pelanggan?: string | null;
  bon?: boolean;
  items: {
    product_id: number;
    name: string;
    unit_name: string;
    qty: number;
    harga: number;
    subtotal: number;
    alasan_ubah_harga?: string | null;
  }[];
}

export interface DbSaleItem {
  id?: number;
  sale_id: number;
  product_id: number;
  product_name: string;
  unit_id: number;
  unit_name: string;
  qty: number;
  isi_snapshot: number;
  harga_snapshot: number;
  harga_modal_snapshot: number;
  subtotal: number;
  harga_diubah: boolean;
  alasan_ubah_harga: string | null;
}

export interface DbSale {
  id?: number;
  uuid: string;
  no_struk: string;
  created_at: string;
  user_id: number;
  user_name: string;
  total: number;
  metode_bayar: MetodeBayar;
  dibayar: number;
  kembalian: number;
  status: 'selesai';
  nama_pelanggan: string | null;
  bon: boolean;
  shift_id: number | null;
  customer_id?: number | null;
  customer_nama?: string | null;
  alasan_batal?: string | null;
}

export interface DbStockMovement {
  id?: number;
  product_id: number;
  product_name: string;
  type: 'masuk' | 'keluar' | 'penyesuaian' | 'pembatalan';
  qty_base: number;
  note: string | null;
  user_id: number | null;
  user_name: string | null;
  created_at: string;
  reference_type: string | null;
  reference_id: number | null;
}

export interface DbShift {
  id?: number;
  status: 'buka' | 'tutup';
  user_id: number;
  user_name: string;
  dibuka_pada: string;
  ditutup_pada: string | null;
  modal_awal: number;
  uang_fisik: number | null;
  selisih: number | null;
  catatan: string | null;
}

export interface DbUser {
  id?: number;
  username: string;
  name: string;
  role: 'superadmin' | 'kasir';
  is_active: boolean;
  password_hash: string;
  password_salt: string;
  password_iterations: number;
  created_at: string;
  updated_at: string;
}

export interface DbProductAlias {
  alias: string;
  product_id: number;
  updated_at: string;
}

export interface DbStockOpname {
  id?: number;
  product_id: number;
  product_name: string;
  stok_sistem: number;
  stok_fisik: number;
  selisih: number;
  catatan: string | null;
  user_id: number | null;
  user_name: string | null;
  created_at: string;
}

export interface DbCustomer {
  id?: number;
  nama: string;
  telepon: string | null;
  catatan: string | null;
  is_active: boolean;
  created_at: string;
  updated_at?: string;
}

export interface DbCashFlow {
  id?: number;
  tanggal: string;
  tipe: 'masuk' | 'keluar';
  kategori: string | null;
  jumlah: number;
  keterangan: string | null;
  ref_type: string | null;
  ref_id: number | null;
  shift_id: number | null;
  user_id: number | null;
  user_name: string | null;
  created_at: string;
}

export interface DbDebtPayment {
  id: number;
  jumlah: number;
  catatan: string | null;
  user_id: number | null;
  user_name: string | null;
  created_at: string;
}

export interface DbDebt {
  id?: number;
  tipe: 'utang' | 'piutang';
  pihak: string;
  jumlah: number;
  dibayar: number;
  jatuh_tempo: string | null;
  keterangan: string | null;
  status: 'belum' | 'lunas';
  customer_id: number | null;
  sale_id: number | null;
  user_id: number | null;
  user_name: string | null;
  created_at: string;
  payments?: DbDebtPayment[];
}

export interface DbPurchase {
  id?: number;
  tanggal: string;
  supplier: string | null;
  note: string | null;
  total: number;
  void: boolean;
  user_id: number | null;
  user_name: string | null;
  created_at: string;
}

export interface DbPurchaseItem {
  id?: number;
  purchase_id: number;
  product_id: number;
  product_name: string;
  unit_id: number;
  unit_name: string;
  qty: number;
  isi_snapshot: number;
  harga_beli: number | null;
  subtotal: number | null;
}

export interface DbReturn {
  id?: number;
  tipe: 'penjualan' | 'pembelian';
  ref_id: number | null;
  sale_id: number | null;
  purchase_id: number | null;
  no_struk: string | null;
  tanggal: string;
  total: number;
  note: string | null;
  user_id: number | null;
  user_name: string | null;
  created_at: string;
}

export interface DbReturnItem {
  id?: number;
  return_id: number;
  product_id: number;
  product_name: string;
  unit_id: number | null;
  unit_name: string | null;
  qty: number;
  isi_snapshot: number;
  jumlah: number;
  alasan: string | null;
}

export interface DbAuditLog {
  id?: number;
  created_at: string;
  user_id: number | null;
  user_name: string | null;
  aksi: string;
  entitas: string;
  entitas_id: number | null;
  detail: unknown;
  ip: string | null;
}

class PosDatabase extends Dexie {
  categories!: Table<Category, number>;
  units!: Table<Unit, number>;
  products!: Table<Product, number>;
  productUnits!: Table<DbProductUnit, [number, number]>;
  settings!: Table<DbSetting, string>;
  pendingSales!: Table<DbPendingSale, string>;
  cachedStock!: Table<StockRow, number>;
  receipts!: Table<DbReceipt, string>;
  sales!: Table<DbSale, number>;
  saleItems!: Table<DbSaleItem, number>;
  stockMovements!: Table<DbStockMovement, number>;
  shifts!: Table<DbShift, number>;
  users!: Table<DbUser, number>;
  productAliases!: Table<DbProductAlias, string>;
  stockOpnames!: Table<DbStockOpname, number>;
  customers!: Table<DbCustomer, number>;
  cashFlows!: Table<DbCashFlow, number>;
  debts!: Table<DbDebt, number>;
  purchases!: Table<DbPurchase, number>;
  purchaseItems!: Table<DbPurchaseItem, number>;
  returns!: Table<DbReturn, number>;
  returnItems!: Table<DbReturnItem, number>;
  auditLogs!: Table<DbAuditLog, number>;

  constructor() {
    super('toko-hakim-pos');
    this.version(1).stores({
      categories: 'id, name',
      units: 'id, name',
      products: 'id, name, barcode, category_id',
      productUnits: '[product_id+unit_id], barcode, product_id, unit_id',
      settings: 'key',
      pendingSales: 'uuid, status, created_at',
      cachedStock: 'product_id, name',
      receipts: 'uuid, created_at',
    });
    this.version(2).stores({
      categories: 'id, name',
      units: 'id, name',
      products: 'id, name, barcode, category_id',
      productUnits: '[product_id+unit_id], barcode, product_id, unit_id',
      settings: 'key',
      pendingSales: 'uuid, status, created_at',
      cachedStock: 'product_id, name',
      receipts: 'uuid, created_at',
      sales: '++id, uuid, no_struk, created_at, shift_id, status',
      saleItems: '++id, sale_id, product_id',
      stockMovements: '++id, product_id, created_at, type',
      shifts: '++id, status, dibuka_pada, ditutup_pada',
      users: '++id, &username, role, is_active',
      productAliases: '&alias, product_id',
      stockOpnames: '++id, product_id, created_at',
    });
    // Versi 3: seluruh tabel transaksi & laporan lokal. Blok versi 1/2 sengaja tidak disentuh
    // supaya data lama tetap utuh; tabel baru hanya ditambahkan di sini.
    this.version(3).stores({
      categories: 'id, name',
      units: 'id, name',
      products: 'id, name, barcode, category_id',
      productUnits: '[product_id+unit_id], barcode, product_id, unit_id',
      settings: 'key',
      pendingSales: 'uuid, status, created_at',
      cachedStock: 'product_id, name',
      receipts: 'uuid, created_at',
      sales: '++id, uuid, no_struk, created_at, shift_id, status',
      saleItems: '++id, sale_id, product_id',
      stockMovements: '++id, product_id, created_at, type',
      shifts: '++id, status, dibuka_pada, ditutup_pada',
      users: '++id, &username, role, is_active',
      productAliases: '&alias, product_id',
      stockOpnames: '++id, product_id, created_at',
      customers: '++id, nama, is_active',
      cashFlows: '++id, tanggal, tipe, kategori, ref_type, ref_id, shift_id, created_at',
      debts: '++id, tipe, status, customer_id, sale_id, created_at, jatuh_tempo',
      purchases: '++id, tanggal, supplier, created_at',
      purchaseItems: '++id, purchase_id, product_id',
      returns: '++id, tipe, ref_id, created_at',
      returnItems: '++id, return_id, product_id',
      auditLogs: '++id, created_at, aksi, entitas, entitas_id',
    });
  }
}

export const db = new PosDatabase();

export const LAST_SYNC_KEY = '_last_sync_at';

const SETTING_DEFAULT: SettingsMap = {
  toko_nama: 'Toko Hakim',
  alamat: '',
  telepon: '',
};

export async function bacaSettings(): Promise<SettingsMap> {
  const rows = await db.settings.toArray();
  const out: Record<string, string> = { ...SETTING_DEFAULT };
  for (const r of rows) out[r.key] = r.value;
  return out as unknown as SettingsMap;
}
