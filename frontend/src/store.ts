import { create } from 'zustand';
import { TOKEN_KEY, USER_KEY, INGAT_KEY, TERBUKA_KEY } from './api';
import { loginLokal, userAktifDariId } from './lib/authLocal';
import { tokenAcak } from './lib/security';
import type { AuthUser, Sapaan } from './types';
import type { KeranjangItem } from './sync';
import type { Shift } from './types';

function bacaDariPenyimpanan(kunci: string): string | null {
  try {
    return localStorage.getItem(kunci) ?? sessionStorage.getItem(kunci);
  } catch {
    return null;
  }
}

function bacaUserSesi(): AuthUser | null {
  try {
    const raw = sessionStorage.getItem(USER_KEY) ?? localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

/** Simpan sesi di localStorage (bertahan setelah aplikasi ditutup) + salinan sessionStorage. */
function simpanSesi(token: string, user: AuthUser): void {
  const userTeks = JSON.stringify(user);
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, userTeks);
    localStorage.removeItem(INGAT_KEY);
  } catch {
    /* penyimpanan diblokir/penuh: sesi tetap berjalan selama aplikasi terbuka */
  }
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
    sessionStorage.setItem(USER_KEY, userTeks);
  } catch {
    /* abaikan */
  }
}

function hapusSesi(): void {
  for (const kunci of [TOKEN_KEY, USER_KEY, INGAT_KEY, TERBUKA_KEY]) {
    try {
      localStorage.removeItem(kunci);
      sessionStorage.removeItem(kunci);
    } catch {
      /* abaikan */
    }
  }
}

interface AuthState {
  token: string | null;
  user: AuthUser | null;
  siap: boolean;
  masuk: (username: string, password: string, ingat?: boolean) => Promise<void>;
  keluar: () => Promise<void>;
  muatUlangUser: () => Promise<void>;
}

export const useAuth = create<AuthState>((set) => ({
  token: bacaDariPenyimpanan(TOKEN_KEY),
  user: bacaUserSesi(),
  siap: false,

  async masuk(username, password, _ingat = false) {
    const user = await loginLokal(username, password);
    const token = tokenAcak();
    // Sesi bertahan setelah aplikasi/WebView ditutup: token & user disimpan di localStorage,
    // dengan salinan di sessionStorage untuk modul yang membaca sesi per-tab.
    simpanSesi(token, user);
    set({ token, user, siap: true });
  },

  async keluar() {
    hapusSesi();
    useUi.getState().aturDraftKasir(null);
    set({ token: null, user: null, siap: true });
  },

  async muatUlangUser() {
    const token = bacaDariPenyimpanan(TOKEN_KEY);
    const disimpan = bacaUserSesi();
    if (!token || !disimpan) {
      hapusSesi();
      set({ token: null, user: null, siap: true });
      return;
    }
    // Akun bisa saja dinonaktifkan/diubah perannya sejak sesi terakhir: validasi ke database.
    const user = await userAktifDariId(disimpan.id);
    if (!user) {
      hapusSesi();
      set({ token: null, user: null, siap: true });
      return;
    }
    // Segarkan salinan localStorage + sessionStorage dengan data user terbaru dari database.
    simpanSesi(token, user);
    set({ token, user, siap: true });
  },
}));

/** Keranjang kasir yang belum selesai; dipulihkan saat pindah menu atau kembali dari struk. */
export interface DraftKasir {
  items: KeranjangItem[];
  dibayar: string;
  nama_pelanggan: string;
  /** Sapaan pelanggan yang dipilih di struk; null/kosong = tanpa sapaan. */
  sapaan?: Sapaan | null;
  /** Struk dicetak hanya dengan TOTAL (pelanggan belum bayar). */
  tanpaBayar?: boolean;
  /** Struk lama yang dikembalikan ke kasir; transaksi ini diganti saat disimpan ulang. */
  dariSaleId?: number | null;
  dariUuid?: string | null;
}

const KUNCI_DRAFT_KASIR = 'th_draft_kasir';

/** Draf kasir bertahan setelah pindah menu maupun aplikasi ditutup. */
function bacaDraftKasir(): DraftKasir | null {
  try {
    const raw = localStorage.getItem(KUNCI_DRAFT_KASIR);
    if (!raw) return null;
    const draft = JSON.parse(raw) as DraftKasir | null;
    return draft && Array.isArray(draft.items) && draft.items.length ? draft : null;
  } catch {
    return null;
  }
}

function simpanDraftKasir(draft: DraftKasir | null): void {
  try {
    if (draft && draft.items.length) localStorage.setItem(KUNCI_DRAFT_KASIR, JSON.stringify(draft));
    else localStorage.removeItem(KUNCI_DRAFT_KASIR);
  } catch {
    /* abaikan */
  }
}

interface UiState {
  menuTersembunyi: boolean;
  setMenuTersembunyi: (v: boolean) => void;
  draftKasir: DraftKasir | null;
  aturDraftKasir: (draft: DraftKasir | null) => void;
  /** Laporan tutup kas terakhir; ditampilkan sekali di layar Kasir setelah kas ditutup. */
  laporanTutup: Shift | null;
  setLaporanTutup: (s: Shift | null) => void;
}

export const useUi = create<UiState>((set) => ({
  menuTersembunyi: false,
  setMenuTersembunyi: (v) => set({ menuTersembunyi: v }),
  draftKasir: bacaDraftKasir(),
  aturDraftKasir: (draft) => {
    simpanDraftKasir(draft);
    set({ draftKasir: draft });
  },
  laporanTutup: null,
  setLaporanTutup: (laporanTutup) => set({ laporanTutup }),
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
