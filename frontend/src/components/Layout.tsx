import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Alert, Button, Input, InputUang, Label, Modal } from './ui';
import { halamanAwal } from '../lib/beranda';
import { parseUang, rupiah } from '../lib/format';
import { useKasTerbuka, useShift } from '../lib/shift';
import { useAuth, useUi } from '../store';

declare global {
  interface Window {
    /**
     * Dipanggil tombol kembali perangkat Android. Mengembalikan `true` bila aplikasi
     * menangani tombol tersebut; `false` membuat Android keluar dari aplikasi.
     */
    __tanganiKembaliAndroid?: () => boolean;
  }
}

interface Menu {
  to: string;
  label: string;
  superadminSaja: boolean;
}

const GRUP: { judul: string; menu: Menu[] }[] = [
  {
    judul: 'Transaksi',
    menu: [
      { to: '/kasir', label: 'Kasir', superadminSaja: false },
      { to: '/riwayat', label: 'Riwayat', superadminSaja: false },
      { to: '/kas', label: 'Riwayat Kas', superadminSaja: true },
      { to: '/retur', label: 'Retur', superadminSaja: false },
      { to: '/pelanggan', label: 'Pelanggan', superadminSaja: true },
    ],
  },
  {
    judul: 'Barang',
    menu: [
      { to: '/stok', label: 'Stok', superadminSaja: false },
      { to: '/stok/scan', label: 'Stok Scan', superadminSaja: false },
      { to: '/pembelian', label: 'Pembelian', superadminSaja: false },
      { to: '/produk', label: 'Produk', superadminSaja: true },
      { to: '/kategori', label: 'Kategori', superadminSaja: true },
      { to: '/satuan', label: 'Satuan', superadminSaja: true },
    ],
  },
  {
    judul: 'Uang & Laporan',
    menu: [
      { to: '/dashboard', label: 'Dashboard', superadminSaja: true },
      { to: '/keuangan', label: 'Arus Keuangan', superadminSaja: true },
      { to: '/laporan', label: 'Laporan', superadminSaja: true },
    ],
  },
  {
    judul: 'Sistem',
    menu: [
      { to: '/pengaturan', label: 'Pengaturan', superadminSaja: true },
      { to: '/users', label: 'Pengguna', superadminSaja: true },
      { to: '/audit', label: 'Jejak Audit', superadminSaja: true },
    ],
  },
];

function LogoMark({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <img
      src="/logo-toko-hakim.svg"
      alt="Logo Toko Hakim"
      className={`${className} shrink-0 object-contain`}
    />
  );
}

export default function Layout() {
  const user = useAuth((s) => s.user);
  const keluar = useAuth((s) => s.keluar);
  const menuTersembunyi = useUi((s) => s.menuTersembunyi);
  const setLaporanTutup = useUi((s) => s.setLaporanTutup);
  const kasTerbuka = useKasTerbuka();
  const { shift, tutup: tutupKas } = useShift();
  const navigate = useNavigate();
  const lokasi = useLocation();
  const [drawer, setDrawer] = useState(false);
  const [dialogTutup, setDialogTutup] = useState(false);
  const [uangFisik, setUangFisik] = useState('');
  const [catatanKas, setCatatanKas] = useState('');
  const [errorKas, setErrorKas] = useState('');
  const [sedangKas, setSedangKas] = useState(false);

  const superadmin = user?.role === 'superadmin';
  /** Di kasir, halaman harus muat satu layar penuh (tanpa scroll halaman) sejak tablet. */
  const kasirPenuh = lokasi.pathname === '/kasir';
  /** Halaman utama aplikasi: layar Kasir (beranda), tujuan tombol kembali. */
  const home = halamanAwal(user);

  async function simpanTutupKas() {
    const fisik = parseUang(uangFisik);
    if (!Number.isInteger(fisik) || fisik < 0) {
      setErrorKas('Uang fisik harus angka, boleh 0.');
      return;
    }
    setSedangKas(true);
    setErrorKas('');
    try {
      const hasil = await tutupKas(fisik, catatanKas);
      setLaporanTutup(hasil);
      setDialogTutup(false);
      setUangFisik('');
      setCatatanKas('');
    } catch (e) {
      setErrorKas(e instanceof Error ? e.message : 'Gagal menutup kas');
    } finally {
      setSedangKas(false);
    }
  }

  // Pindah halaman = tutup drawer supaya kontennya langsung terlihat.
  useEffect(() => setDrawer(false), [lokasi.pathname]);

  /**
   * Kembali satu langkah: tutup drawer bila terbuka. Di halaman lain, kembali ke halaman
   * sebelumnya dalam riwayat aplikasi; hanya bila tidak ada riwayat (mis. dibuka langsung
   * dari bookmark/APK) jatuh ke halaman utama (Kasir). Di halaman utama, APK keluar aplikasi
   * dan browser kembali ke riwayat sebelumnya tanpa logout.
   *
   * Penanda riwayat dibaca dari `history.state.idx` milik React Router (0 = halaman pertama
   * sesi ini), bukan dari `history.length` yang ikut menghitung halaman sebelum aplikasi.
   */
  function kembaliSatuLangkah(): boolean {
    if (drawer) {
      setDrawer(false);
      return true;
    }
    const state = window.history.state as { idx?: number } | null;
    const idx = typeof state?.idx === 'number' ? state.idx : 0;
    if (idx > 0) {
      navigate(-1);
      return true;
    }
    return false;
  }

  function kembali() {
    if (kembaliSatuLangkah()) return;
    if (lokasi.pathname === home) {
      if (typeof window.AndroidShare?.keluarAplikasi === 'function') {
        window.AndroidShare.keluarAplikasi();
      } else {
        window.history.back();
      }
      return;
    }
    // Dibuka langsung di halaman dalam (tanpa riwayat): kembali ke Kasir.
    navigate(home, { replace: true });
  }

  // Tombol kembali perangkat Android (dijembatani native ke `window.__tanganiKembaliAndroid`).
  useEffect(() => {
    window.__tanganiKembaliAndroid = () => {
      if (kembaliSatuLangkah()) return true;
      // Path dibaca saat tombol ditekan (bukan dari render terakhir): navigasi React bisa
      // belum selesai saat tombol kembali ditekan dua kali beruntun.
      const path = window.location.pathname;
      if (path === home || path === '/' || path === '/login') return false;
      navigate(home, { replace: true });
      return true;
    };
    return () => {
      delete window.__tanganiKembaliAndroid;
    };
  }, [drawer, home, navigate]);

  /**
   * Kasir tidak boleh keluar selama kasnya masih terbuka. Tombolnya sudah dinonaktifkan,
   * penjagaan di sini menutup jalur lain (mis. papan ketik yang memicu klik programatik).
   */
  const keluarTerkunci = !superadmin && kasTerbuka;

  async function doKeluar() {
    if (keluarTerkunci) return;
    await keluar();
    navigate('/login', { replace: true });
  }

  const isiMenu = (
    <nav className="tanpa-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto px-2.5 py-2.5">
      {GRUP.map((g) => {
        const daftar = g.menu.filter((m) => superadmin || !m.superadminSaja);
        if (!daftar.length) return null;
        return (
          <div key={g.judul}>
            <p className="mb-1 px-2 text-[11px] font-semibold leading-4 text-slate-500">{g.judul}</p>
            <div className="space-y-0.5">
              {daftar.map((m) => (
                <NavLink
                  key={m.to}
                  to={m.to}
                  end={m.to === '/stok' || m.to === '/kasir'}
                  // Menutup drawer saat menunya disentuh. Perpindahan halaman juga menutupnya,
                  // tetapi mengetuk menu halaman yang sedang dibuka tidak mengubah rute ,
                  // drawer-nya akan tertinggal terbuka menutupi layar.
                  onClick={() => setDrawer(false)}
                  className={({ isActive }) =>
                    `flex min-h-[44px] items-center rounded-lg border-l-[3px] px-2.5 py-1.5 text-sm transition-colors ${
                      isActive
                        ? 'border-teal-700 bg-teal-700 font-semibold text-white'
                        : 'border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-800'
                    }`
                  }
                >
                  <span className="truncate">{m.label}</span>
                </NavLink>
              ))}
            </div>
          </div>
        );
      })}
    </nav>
  );

  const identitas = (
    <div className="border-t border-slate-200 bg-slate-50 p-3">
      <div className="mb-2 flex items-center gap-2">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-700 text-xs font-semibold text-white">
          {(user?.name ?? '?').slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold leading-5 text-slate-800">{user?.name ?? '-'}</p>
          <p className="text-[11px] leading-4 text-slate-600">{superadmin ? 'Superadmin' : 'Kasir'}</p>
        </div>
      </div>
      {/* Hanya superadmin: tombol Keluar-nya tinggal di sini (sidebar desktop / drawer HP).
          Kasir memakai tombol di header, dan tombol kedua di drawer hanya membingungkan. */}
      {superadmin ? (
        <button
          type="button"
          onClick={() => void doKeluar()}
          className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100"
        >
          Keluar
        </button>
      ) : (
        // Kasir: tombolnya cuma satu, di header. Di sini hanya alasannya — tombol abu-abu di
        // header tidak bisa menjelaskan apa pun di layar sentuh (tooltip butuh kursor).
        keluarTerkunci && <p className="text-xs font-medium leading-4 text-slate-600">Tutup kas dulu sebelum keluar.</p>
      )}
    </div>
  );

  const kasDiMenu = kasTerbuka && shift ? (
    <div className="shrink-0 border-b border-slate-200 px-3 py-2">
      <KasDiDrawer onTutup={() => { setDialogTutup(true); setDrawer(false); }} />
    </div>
  ) : null;

  return (
    <div className="layar-aplikasi flex overflow-hidden">
      {/* Sidebar: menempel (fixed) di layar desktop, dengan scroll sendiri di bagian menu
          supaya daftar menu yang panjang tidak ikut menggeser halaman. */}
      {superadmin && (
        <aside className="no-print aman-atas fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-slate-200 bg-white desktop:flex">
          <div className="flex shrink-0 items-center gap-2.5 border-b border-slate-200 px-3.5 py-3">
            <LogoMark className="h-9 w-9" />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold leading-5 text-teal-800">Toko Hakim</p>
              <p className="truncate text-[11px] leading-4 text-slate-600">POS Grosir Sembako</p>
            </div>
          </div>
          {kasDiMenu}
          {isiMenu}
          <div className="shrink-0">{identitas}</div>
        </aside>
      )}

      {/* Drawer HP/tablet (dipakai selama sidebar belum tampil). */}
      {drawer && (
        <div className={`no-print fixed inset-0 z-40 ${superadmin ? 'desktop:hidden' : ''}`}>
          <button
            type="button"
            aria-label="Tutup menu"
            onClick={() => setDrawer(false)}
            className="absolute inset-0 h-full w-full bg-slate-950/45"
          />
          <div className="aman-atas aman-bawah absolute inset-y-0 left-0 flex w-[85%] max-w-xs flex-col border-r border-slate-200 bg-white">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <LogoMark className="h-8 w-8" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold leading-5 text-teal-800">Toko Hakim</p>
                  <p className="truncate text-[11px] leading-4 text-slate-600">POS Grosir Sembako</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawer(false)}
                aria-label="Tutup menu"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-lg text-slate-500 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>
            {kasDiMenu}
            {isiMenu}
            <div className="shrink-0">{identitas}</div>
          </div>
        </div>
      )}

      <div className={`flex min-h-0 min-w-0 flex-1 flex-col ${superadmin ? 'desktop:pl-60' : ''}`}>
        <header className="no-print header-aman z-30 flex shrink-0 items-center gap-1.5 border-b border-teal-800 bg-teal-700 pb-1.5 text-white sm:gap-2">
          {menuTersembunyi ? (
            // Shift sudah ditutup (lihat Kasir): yang dibutuhkan tinggal keluar, bukan menu.
            <button
              type="button"
              onClick={() => void doKeluar()}
              disabled={keluarTerkunci}
              className="flex min-h-[44px] items-center rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/5 disabled:text-white/50"
            >
              Keluar
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setDrawer(true)}
              aria-label="Buka menu"
              aria-expanded={drawer}
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-2.5 py-1.5 text-sm font-medium text-white transition-colors hover:bg-white/20 ${
                superadmin ? 'desktop:hidden' : ''
              }`}
            >
              <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
              <span className="hidden sm:inline">Menu</span>
            </button>
          )}

          {/* Tombol kembali selalu terlihat; di layar sempit brand cukup logo agar tidak meluber. */}
          <button
            type="button"
            onClick={kembali}
            aria-label="Kembali ke halaman sebelumnya"
            title="Kembali ke halaman sebelumnya"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-white/25 bg-white/10 p-1.5 text-white transition-colors hover:bg-white/20"
          >
            <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5M11 18l-6-6 6-6" />
            </svg>
          </button>

          {/* Brand di mobile (sidebar hanya muncul di desktop). */}
          <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white p-0.5 ${
                superadmin ? 'desktop:hidden' : ''
              }`}
            >
              <LogoMark className={`h-full w-full ${superadmin ? 'desktop:hidden' : ''}`} />
            </span>
            <span
              className={`hidden truncate text-sm font-bold leading-5 text-white sm:inline ${
                superadmin ? 'desktop:hidden' : ''
              }`}
            >
              Toko Hakim
            </span>
          </div>

          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-accent-400 bg-accent-500 px-1.5 py-1 text-[11px] font-semibold leading-4 text-slate-900 sm:gap-1.5 sm:px-2">
            <span className="h-1.5 w-1.5 rounded-full bg-slate-900" />
            Mode lokal
          </span>

          {/* Kasir tidak punya sidebar, jadi "Keluar" ditaruh langsung di header; selama kas
              masih terbuka tombolnya mati, bukan hilang — supaya jelas kenapa. */}
          {!superadmin && !menuTersembunyi && (
            <button
              type="button"
              onClick={() => void doKeluar()}
              disabled={keluarTerkunci}
              title={keluarTerkunci ? 'Tutup kas dulu sebelum keluar' : undefined}
              className={`flex min-h-[44px] shrink-0 items-center rounded-lg border px-2.5 py-1.5 text-sm font-medium transition-colors sm:px-3 ${
                keluarTerkunci
                  ? 'cursor-not-allowed border-white/10 bg-white/5 text-white/50'
                  : 'border-white/25 bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              Keluar
            </button>
          )}
        </header>

        {/* `pb-4` di HP/tablet: baris aksi lengket sudah membawa jarak aman sendiri. */}
        <main
          className={`min-h-0 min-w-0 flex-1 overflow-y-auto ${
            kasirPenuh
              ? 'p-3 pb-0 sm:p-4 sm:pb-0 md:flex md:flex-col md:overflow-hidden md:p-4 md:pb-4'
              : 'p-3 pb-4 sm:p-4'
          }`}
        >
          <Outlet />
        </main>
      </div>

      {dialogTutup && (
        <Modal open title="Tutup Kas" onClose={() => setDialogTutup(false)} width="max-w-md">
          <div className="space-y-3">
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
              <p className="flex justify-between">
                <span className="text-slate-600">Modal awal</span>
                <span className="tabular-nums">{rupiah(shift?.modal_awal ?? 0)}</span>
              </p>
              <p className="mt-1 flex justify-between">
                <span className="text-slate-600">Uang masuk (tunai)</span>
                <span className="tabular-nums text-teal-800">+ {rupiah(shift?.kas_masuk ?? 0)}</span>
              </p>
              <p className="mt-1 flex justify-between border-t border-slate-200 pt-1 font-semibold">
                <span>Seharusnya di laci</span>
                <span className="tabular-nums">{rupiah(shift?.kas_seharusnya ?? 0)}</span>
              </p>
            </div>
            <div>
              <Label>Uang fisik dihitung</Label>
              <InputUang
                nilai={uangFisik}
                onNilai={setUangFisik}
                placeholder="0"
                className="text-right text-lg font-semibold"
              />
              {uangFisik !== '' && (
                <p
                  className={`mt-1 text-xs font-semibold ${
                    parseUang(uangFisik) - (shift?.kas_seharusnya ?? 0) < 0 ? 'text-red-700' : 'text-teal-800'
                  }`}
                >
                  Selisih {rupiah(parseUang(uangFisik) - (shift?.kas_seharusnya ?? 0))}
                </p>
              )}
            </div>
            <div>
              <Label>Catatan (opsional)</Label>
              <Input
                value={catatanKas}
                onChange={(e) => setCatatanKas(e.target.value)}
                placeholder="mis. uang kembalian kurang"
              />
            </div>
            {errorKas && <Alert>{errorKas}</Alert>}
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <Button variant="secondary" ukuran="lg" onClick={() => setDialogTutup(false)}>
                Batal
              </Button>
              <Button ukuran="lg" disabled={sedangKas} onClick={() => void simpanTutupKas()}>
                {sedangKas ? 'Menutup…' : 'Tutup Kas'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function KasDiDrawer({ onTutup }: { onTutup: () => void }) {
  const { shift } = useShift();
  if (!shift) return null;
  return (
    <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs">
      <div className="min-w-0">
        <p className="truncate font-semibold text-slate-800">Kas · modal {rupiah(shift.modal_awal)}</p>
        <p className="truncate text-[11px] text-slate-600">
          {new Date(shift.dibuka_pada).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
          {shift.kas_seharusnya !== undefined ? ` · laci ${rupiah(shift.kas_seharusnya)}` : ''}
        </p>
      </div>
      <Button
        variant="secondary"
        ukuran="sm"
        className="shrink-0 px-2.5 text-xs"
        onClick={onTutup}
      >
        Tutup Kas
      </Button>
    </div>
  );
}
