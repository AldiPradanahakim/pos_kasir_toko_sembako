import { create } from 'zustand';
import { api, ApiError, INGAT_KEY, TERBUKA_KEY, TOKEN_KEY, USER_KEY } from './api';
import type { AuthUser } from './types';

function bacaUserTersimpan(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

interface AuthState {
  token: string | null;
  user: AuthUser | null;
  /** true setelah percobaan /me pertama selesai (online maupun offline). */
  siap: boolean;
  masuk: (username: string, password: string, ingat?: boolean) => Promise<void>;
  keluar: () => Promise<void>;
  muatUlangUser: () => Promise<void>;
}

export const useAuth = create<AuthState>((set, get) => ({
  token: localStorage.getItem(TOKEN_KEY),
  user: bacaUserTersimpan(),
  siap: false,

  async masuk(username, password, ingat = false) {
    const res = await api.post<{ token: string; user: AuthUser }>('/login', { username, password });
    localStorage.setItem(TOKEN_KEY, res.token);
    localStorage.setItem(USER_KEY, JSON.stringify(res.user));
    sessionStorage.setItem(TERBUKA_KEY, '1');
    // "Ingat saya" dihapus saat tidak dicentang: pilihan terakhir pengguna harus menang,
    // bukan centang lama yang tertinggal dari login sebelumnya.
    if (ingat) localStorage.setItem(INGAT_KEY, '1');
    else localStorage.removeItem(INGAT_KEY);
    set({ token: res.token, user: res.user, siap: true });
  },

  async keluar() {
    try {
      await api.post('/logout');
    } catch {
      // Offline / token sudah mati: tetap keluar secara lokal.
    }
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(INGAT_KEY);
    sessionStorage.removeItem(TERBUKA_KEY);
    set({ token: null, user: null });
  },

  async muatUlangUser() {
    if (!get().token) {
      set({ siap: true });
      return;
    }
    const lupakanSesi = () => {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
      set({ token: null, user: null, siap: true });
    };

    // Aplikasi baru dibuka (tab/PWA baru): kredensial wajib diketik lagi walau token tersimpan
    // masih sah, supaya siapa pun yang memegang perangkat tidak memakai sesi orang sebelumnya.
    // Pengecualian: pengguna mencentang "Ingat saya" saat login, atau perangkat tidak bisa
    // menjangkau server sama sekali (login mustahil, kasir tetap harus bisa berjualan offline).
    const sudahDibuka =
      sessionStorage.getItem(TERBUKA_KEY) === '1' || localStorage.getItem(INGAT_KEY) === '1';

    try {
      // Batas waktu: VPS yang mati / internet yang hanya setengah jalan tidak boleh membuat
      // layar "Memuat…" menggantung dan menahan seluruh aplikasi.
      const res = await api.getSilent<{ user: AuthUser }>('/me', 5000);
      localStorage.setItem(USER_KEY, JSON.stringify(res.user));
      if (!sudahDibuka) {
        lupakanSesi();
        return;
      }
      set({ user: res.user, siap: true });
    } catch (err) {
      // Server MENOLAK token (kedaluwarsa, dicabut, atau akun dinonaktifkan): sesi benar-benar
      // berakhir. Tanpa cabang ini, token mati yang masih tersimpan di localStorage tetap
      // membuka aplikasi lewat URL apa pun, hanya dengan API yang gagal 401 di belakangnya.
      if (err instanceof ApiError && err.status === 401) {
        lupakanSesi();
        return;
      }
      // Server tidak menjawab (tidak ada jaringan, atau VPS mati). Sesi tersimpan dipakai dan
      // tab ditandai sudah terbuka, supaya perangkat ini tetap bisa berjualan offline; semua
      // transaksinya masuk antrean dan dikirim saat server terjangkau lagi. Hanya berlaku bila
      // perangkat ini pernah login (token ada) — perangkat baru tetap harus login online sekali.
      sessionStorage.setItem(TERBUKA_KEY, '1');
      set({ siap: true });
    }
  },
}));

interface UiState {
  /**
   * true = header menyembunyikan tombol "Menu" dan menampilkan "Keluar".
   *
   * Dipakai layar kasir setelah "Tutup Kas": shift sudah selesai, jadi tidak ada lagi yang
   * perlu dijelajahi — kasir mencetak laporan lalu keluar, bukan membuka menu.
   */
  menuTersembunyi: boolean;
  setMenuTersembunyi: (v: boolean) => void;
}

export const useUi = create<UiState>((set) => ({
  menuTersembunyi: false,
  setMenuTersembunyi: (v) => set({ menuTersembunyi: v }),
}));

interface SyncState {
  menarik: boolean;
  lastSyncAt: number | null;
  error: string | null;
  set: (p: Partial<Omit<SyncState, 'set'>>) => void;
}

export const useSync = create<SyncState>((set) => ({
  menarik: false,
  lastSyncAt: null,
  error: null,
  set: (p) => set(p),
}));
