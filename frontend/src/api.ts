export const TOKEN_KEY = 'th_token';
export const USER_KEY = 'th_user';
/**
 * Penanda di sessionStorage: sesi sudah dibuka di browser/tab ini.
 * sessionStorage sengaja dipakai (bukan localStorage) supaya menutup browser/PWA = keluar,
 * sementara muat ulang halaman tidak memaksa mengetik kredensial lagi. Lihat store.ts.
 */
export const TERBUKA_KEY = 'th_terbuka';
/**
 * Penanda di localStorage: pengguna mencentang "Ingat saya" saat login terakhir.
 * Bedanya dengan TERBUKA_KEY hanya soal umur: sessionStorage hilang saat browser/PWA ditutup,
 * localStorage bertahan. Artinya perangkat ini boleh membuka sesi tersimpan tanpa mengetik
 * password lagi — kenyamanan yang justru dibutuhkan perangkat kasir milik toko sendiri.
 */
export const INGAT_KEY = 'th_ingat';
/**
 * Alamat server POS di aplikasi Android/iOS (Capacitor). Di browser web selalu kosong:
 * halaman dan API satu origin, jadi cukup path relatif. Di APK, aset ikut dibungkus
 * sehingga server harus ditulis lengkap dan disimpan per perangkat — toko bisa memakai
 * domain (https://pos.tokohakim.id) atau IP LAN (http://192.168.1.10:3000).
 */
export const SERVER_KEY = 'th_server';

/** Alamat server yang dipakai sekarang: pilihan pengguna, lalu bawaan saat build, lalu ''. */
export function alamatServer(): string {
  const disimpan = localStorage.getItem(SERVER_KEY)?.trim();
  const bawaan = (import.meta.env.VITE_API_BASE as string | undefined)?.trim() ?? '';
  // Garis miring di ujung akan membuat "/api/…" jadi "//api/…"; beberapa server proxy menolaknya.
  return (disimpan || bawaan).replace(/\/+$/, '');
}

export function simpanAlamatServer(url: string): void {
  const bersih = url.trim().replace(/\/+$/, '');
  if (bersih) localStorage.setItem(SERVER_KEY, bersih);
  else localStorage.removeItem(SERVER_KEY);
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

type Options = {
  method?: string;
  body?: unknown;
  /** lewati redirect otomatis ke /login saat 401 (dipakai proses sync background). */
  silent?: boolean;
  /**
   * Batas waktu permintaan. Tanpa ini, server yang tidak menjawab (mis. VPS mati saat internet
   * toko masih tersambung) membuat fetch menggantung bermenit-menit sebelum menyerah.
   */
  timeoutMs?: number;
};

async function request<T>(path: string, opts: Options = {}): Promise<T> {
  const token = localStorage.getItem(TOKEN_KEY);
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  let body: BodyInit | undefined;
  if (opts.body !== undefined) {
    body = JSON.stringify(opts.body);
    headers['Content-Type'] = 'application/json';
  }

  let res: Response;
  const ctrl = opts.timeoutMs ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), opts.timeoutMs) : null;
  try {
    res = await fetch(`${alamatServer()}/api${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body,
      signal: ctrl?.signal,
    });
  } catch {
    throw new ApiError(0, 'Tidak dapat menghubungi server. Periksa koneksi.');
  } finally {
    clearTimeout(timer!);
  }

  // 401 hanya berarti "sesi berakhir" kalau permintaan ini memang membawa token.
  // Tanpa syarat itu, 401 dari POST /login (password salah) ikut menghapus sesi dan
  // menutupi pesan asli server dengan "Sesi berakhir, silakan masuk ulang."
  if (res.status === 401 && token) {
    if (!opts.silent) {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
      if (window.location.pathname !== '/login') window.location.replace('/login');
    }
    throw new ApiError(401, 'Sesi berakhir, silakan masuk ulang.');
  }

  const teks = await res.text();
  let data: unknown = null;
  if (teks) {
    try {
      data = JSON.parse(teks);
    } catch {
      data = teks;
    }
  }

  if (!res.ok) {
    const pesan =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error: unknown }).error)
        : typeof data === 'string' && data
          ? data
          : `Gagal (${res.status})`;
    throw new ApiError(res.status, pesan);
  }

  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body: body ?? {} }),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body: body ?? {} }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body: body ?? {} }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
  /** Varian untuk proses background: tidak memaksa logout saat 401. */
  postSilent: <T>(path: string, body: unknown, timeoutMs?: number) =>
    request<T>(path, { method: 'POST', body, silent: true, timeoutMs }),
  getSilent: <T>(path: string, timeoutMs?: number) => request<T>(path, { silent: true, timeoutMs }),
  /**
   * PUT tanpa auto-logout. Dipakai mengganti password sendiri: salah ketik password lama
   * TIDAK boleh membuang sesi dan melempar kasir ke halaman login.
   */
  putSilent: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body: body ?? {}, silent: true }),
  /** Unduh berkas (CSV) lewat fetch supaya header Authorization tetap terkirim. */
  unduh: (path: string, namaBerkas: string) => unduhBerkas(path, namaBerkas),
};

async function unduhBerkas(path: string, namaBerkas: string): Promise<void> {
  const token = localStorage.getItem(TOKEN_KEY);
  const res = await fetch(`${alamatServer()}/api${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    const teks = await res.text();
    throw new ApiError(res.status, teks || `Gagal mengunduh (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = namaBerkas;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
