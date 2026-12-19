import {
  hapusMasterLokal,
  hapusProdukLokal,
  listAliasesLokal,
  listMovementsLokal,
  listProductsLokal,
  listStockOpnamesLokal,
  LocalError,
  patchProdukLokal,
  simpanMasterLokal,
  simpanPenjualanLokal,
  simpanProdukLokal,
  simpanStockOpnameLokal,
  tambahStokBulkLokal,
  tambahStokLokal,
} from './lib/localRepo';
import {
  ambilSettingsLokal,
  bayarDebtLokal,
  detailPurchaseLokal,
  detailSaleByUuidLokal,
  detailSaleLokal,
  detailShiftLokal,
  hapusCashFlowLokal,
  hapusDebtLokal,
  hapusPurchaseLokal,
  hapusReturnLokal,
  hapusSaleLokal,
  hapusUserLokal,
  listAuditLogsLokal,
  listCashFlowsLokal,
  listCustomersLokal,
  listDebtsLokal,
  listPurchasesLokal,
  listReturnsLokal,
  listSalesLokal,
  listShiftsLokal,
  listUsersLokal,
  nonaktifkanCustomerLokal,
  purgeSalesLokal,
  saldoDebtPelangganLokal,
  siapkanDataLokal,
  simpanCashFlowLokal,
  simpanCustomerLokal,
  simpanDebtLokal,
  simpanPurchaseLokal,
  simpanReturnLokal,
  simpanSettingsApiLokal,
  simpanUserLokal,
  summaryCashFlowsLokal,
} from './lib/transaksiLokal';
import { csvLaporanLokal, laporanLokal } from './lib/reportsLokal';
import { simpanTeks } from './lib/berkas';
import { boole } from './lib/lokalUtil';
import { db } from './db';

export const TOKEN_KEY = 'th_token';
export const USER_KEY = 'th_user';
export const TERBUKA_KEY = 'th_terbuka';
export const INGAT_KEY = 'th_ingat';
export const SERVER_KEY = 'th_server';

/**
 * Alamat server opsional untuk fitur yang butuh backend (hanya Scan Nota AI). Data kasir
 * tetap tersimpan lokal; alamat ini tidak dipakai oleh API lokal. Di browser biasanya
 * kosong (satu origin / proxy Vite), di APK diisi lewat Pengaturan atau layar Scan Nota AI.
 */
export function alamatServer(): string {
  let disimpan = '';
  try {
    disimpan = localStorage.getItem(SERVER_KEY)?.trim() ?? '';
  } catch {
    /* penyimpanan diblokir: pakai bawaan build */
  }
  const bawaan = String(
    import.meta.env?.VITE_API_BASE ?? import.meta.env?.VITE_API_BASE_URL ?? '',
  ).trim();
  return (disimpan || bawaan).replace(/\/+$/, '');
}

export function simpanAlamatServer(url: string): void {
  const bersih = url.trim().replace(/\/+$/, '');
  try {
    if (bersih) localStorage.setItem(SERVER_KEY, bersih);
    else localStorage.removeItem(SERVER_KEY);
  } catch {
    /* abaikan: penyimpanan diblokir, UI tetap menampilkan alamat efektif */
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
  }
}

async function lokalRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  const [pathname, queryString = ''] = path.split('?');
  const query = new URLSearchParams(queryString);
  const parts = pathname.replace(/^\/+/, '').split('/').filter(Boolean);
  const root = parts[0];
  const numericId = parts[1] && /^\d+$/.test(parts[1]) ? Number(parts[1]) : null;
  const data = (body ?? {}) as Record<string, unknown>;

  try {
    await siapkanDataLokal();

    if (root === 'products') {
      if (method === 'GET') return (await listProductsLokal()) as T;
      if (method === 'POST') return (await simpanProdukLokal(null, data)) as T;
      if (method === 'PUT' && numericId !== null) return (await simpanProdukLokal(numericId, data)) as T;
      if (method === 'PATCH' && numericId !== null && parts[2] === 'pengaturan') {
        return (await patchProdukLokal(numericId, data)) as T;
      }
      if (method === 'DELETE' && numericId !== null) {
        await hapusProdukLokal(numericId);
        return { ok: true } as T;
      }
    }

    if (root === 'categories' || root === 'units') {
      const tabel = root as 'categories' | 'units';
      if (method === 'POST') return (await simpanMasterLokal(tabel, null, data)) as T;
      if (method === 'PUT' && numericId !== null) return (await simpanMasterLokal(tabel, numericId, data)) as T;
      if (method === 'DELETE' && numericId !== null) {
        await hapusMasterLokal(tabel, numericId);
        return { ok: true } as T;
      }
    }

    if (root === 'stock' && parts[1] === 'in' && parts[2] === 'bulk' && method === 'POST') {
      return (await tambahStokBulkLokal(data)) as T;
    }
    if (root === 'stock' && parts[1] === 'in' && method === 'POST') {
      return (await tambahStokLokal(data)) as T;
    }
    if (root === 'stock' && parts[1] === 'movements' && method === 'GET') {
      return (await listMovementsLokal(query)) as T;
    }
    if (root === 'product-aliases' && method === 'GET') {
      return (await listAliasesLokal()) as T;
    }
    if (root === 'stock-opnames') {
      if (method === 'GET') return (await listStockOpnamesLokal()) as T;
      if (method === 'POST') return (await simpanStockOpnameLokal(data)) as T;
    }

    if (root === 'customers') {
      if (method === 'GET') return (await listCustomersLokal(query)) as T;
      if (method === 'POST') return (await simpanCustomerLokal(null, data)) as T;
      if (method === 'PUT' && numericId !== null) return (await simpanCustomerLokal(numericId, data)) as T;
      if (method === 'DELETE' && numericId !== null) {
        await nonaktifkanCustomerLokal(numericId);
        return { ok: true } as T;
      }
    }

    if (root === 'sales') {
      if (parts[1] === 'purge' && method === 'POST') {
        return (await purgeSalesLokal(data)) as T;
      }
      if (parts[1] === 'by-uuid' && parts[2] && method === 'GET') {
        return (await detailSaleByUuidLokal(decodeURIComponent(parts[2]))) as T;
      }
      if (method === 'GET' && parts.length === 1) return (await listSalesLokal(query)) as T;
      if (method === 'GET' && numericId !== null) return (await detailSaleLokal(numericId)) as T;
      if (method === 'DELETE' && numericId !== null) {
        return (await hapusSaleLokal(numericId, boole(query.get('restore_stock'), true))) as T;
      }
      if (method === 'POST' && parts.length === 1) {
        return (await simpanPenjualanLokal(data as never)) as T;
      }
    }

    if (root === 'shifts' && method === 'GET') {
      if (parts.length === 1) return (await listShiftsLokal(query)) as T;
      if (numericId !== null) return (await detailShiftLokal(numericId)) as T;
    }

    if (root === 'purchases') {
      if (method === 'GET' && parts.length === 1) return (await listPurchasesLokal(query)) as T;
      if (method === 'GET' && numericId !== null) return (await detailPurchaseLokal(numericId)) as T;
      if (method === 'POST') return (await simpanPurchaseLokal(data)) as T;
      if (method === 'DELETE' && numericId !== null) return (await hapusPurchaseLokal(numericId)) as T;
    }

    if (root === 'returns') {
      if (method === 'GET') return (await listReturnsLokal(query)) as T;
      if (method === 'POST') return (await simpanReturnLokal(data)) as T;
      if (method === 'DELETE' && numericId !== null) return (await hapusReturnLokal(numericId)) as T;
    }

    if (root === 'debts') {
      if (parts[1] === 'pelanggan' && method === 'GET') {
        return (await saldoDebtPelangganLokal(query)) as T;
      }
      if (numericId !== null && parts[2] === 'bayar') {
        if (method === 'GET') {
          const d = await db.debts.get(numericId);
          if (!d) throw new LocalError(404, 'Hutang/piutang tidak ditemukan');
          return (d.payments ?? []).map((p) => ({
            id: p.id,
            jumlah: p.jumlah,
            catatan: p.catatan,
            created_at: p.created_at,
            user_name: p.user_name,
          })) as T;
        }
        if (method === 'POST') return (await bayarDebtLokal(numericId, data)) as T;
      }
      if (method === 'GET' && parts.length === 1) return (await listDebtsLokal(query)) as T;
      if (method === 'POST' && parts.length === 1) return (await simpanDebtLokal(null, data)) as T;
      if (method === 'PUT' && numericId !== null) return (await simpanDebtLokal(numericId, data)) as T;
      if (method === 'DELETE' && numericId !== null) return (await hapusDebtLokal(numericId)) as T;
    }

    if (root === 'cash-flows') {
      if (parts[1] === 'summary' && method === 'GET') {
        return (await summaryCashFlowsLokal(query)) as T;
      }
      if (method === 'GET' && parts.length === 1) return (await listCashFlowsLokal(query)) as T;
      if (method === 'POST') return (await simpanCashFlowLokal(null, data)) as T;
      if (method === 'PUT' && numericId !== null) return (await simpanCashFlowLokal(numericId, data)) as T;
      if (method === 'DELETE' && numericId !== null) return (await hapusCashFlowLokal(numericId)) as T;
    }

    if (root === 'users') {
      if (method === 'GET' && parts.length === 1) return (await listUsersLokal()) as T;
      if (method === 'POST') return (await simpanUserLokal(null, data)) as T;
      if (method === 'PUT' && numericId !== null) return (await simpanUserLokal(numericId, data)) as T;
      if (method === 'DELETE' && numericId !== null) return (await hapusUserLokal(numericId)) as T;
    }

    if (root === 'audit-logs' && method === 'GET') {
      if (parts[1] === 'aksi') {
        const rows = await listAuditLogsLokal(new URLSearchParams({ limit: '1000' }));
        const aksi = [...new Set(rows.map((r) => String(r.aksi)))].sort();
        return aksi as T;
      }
      return (await listAuditLogsLokal(query)) as T;
    }

    if (root === 'settings') {
      if (method === 'GET') return (await ambilSettingsLokal()) as T;
      if (method === 'PUT') return (await simpanSettingsApiLokal(data)) as T;
    }

    if (root === 'reports' && method === 'GET') {
      return (await laporanLokal(pathname, query)) as T;
    }
  } catch (err) {
    if (err instanceof LocalError) throw new ApiError(err.status, err.message);
    throw err;
  }

  throw new ApiError(404, 'Fitur ini tidak tersedia pada aplikasi offline.');
}

type Options = { timeoutMs?: number };

async function request<T>(method: string, path: string, body?: unknown, _opts: Options = {}): Promise<T> {
  return lokalRequest<T>(method, path, body);
}

export const api = {
  get<T = unknown>(path: string, opts?: Options): Promise<T> {
    return request<T>('GET', path, undefined, opts);
  },
  getSilent<T = unknown>(path: string, timeoutMs = 8000): Promise<T> {
    return request<T>('GET', path, undefined, { timeoutMs });
  },
  post<T = unknown>(path: string, body?: unknown, opts?: Options): Promise<T> {
    return request<T>('POST', path, body, opts);
  },
  postSilent<T = unknown>(path: string, body?: unknown, timeoutMs = 8000): Promise<T> {
    return request<T>('POST', path, body, { timeoutMs });
  },
  put<T = unknown>(path: string, body?: unknown, opts?: Options): Promise<T> {
    return request<T>('PUT', path, body, opts);
  },
  putSilent<T = unknown>(path: string, body?: unknown, timeoutMs = 8000): Promise<T> {
    return request<T>('PUT', path, body, { timeoutMs });
  },
  del<T = unknown>(path: string, opts?: Options): Promise<T> {
    return request<T>('DELETE', path, undefined, opts);
  },
  delSilent<T = unknown>(path: string, timeoutMs = 8000): Promise<T> {
    return request<T>('DELETE', path, undefined, { timeoutMs });
  },
  patch<T = unknown>(path: string, body?: unknown, opts?: Options): Promise<T> {
    return request<T>('PATCH', path, body, opts);
  },
  patchSilent<T = unknown>(path: string, body?: unknown, timeoutMs = 8000): Promise<T> {
    return request<T>('PATCH', path, body, { timeoutMs });
  },
  async unduh(path: string, namaBerkas: string): Promise<void> {
    const [pathname, queryString = ''] = path.split('?');
    const query = new URLSearchParams(queryString);
    let hasil: { filename: string; content: string };
    try {
      await siapkanDataLokal();
      hasil = await csvLaporanLokal(pathname, query);
    } catch (err) {
      if (err instanceof LocalError) throw new ApiError(err.status, err.message);
      throw err;
    }
    // Di APK tersimpan lewat jembatan native (Download + Toast); di browser lewat anchor.
    await simpanTeks(namaBerkas || hasil.filename, hasil.content, 'text/csv;charset=utf-8');
  },
};
