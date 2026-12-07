import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';

export function Card({
  title,
  actions,
  children,
  className = '',
  isiClassName = '',
  padat = false,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Kelas tambahan untuk badan kartu (mis. `min-h-0 flex-1 overflow-y-auto` di kasir). */
  isiClassName?: string;
  /** true = isi kartu tanpa padding (mis. daftar kartu yang mengatur paddingnya sendiri). */
  padat?: boolean;
}) {
  return (
    <section className={`min-w-0 rounded-lg border border-slate-200 bg-white shadow-sm ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-2.5 sm:px-4 sm:py-3">
          <h2 className="text-sm font-semibold text-slate-700">{title}</h2>
          {actions}
        </header>
      )}
      <div className={`min-w-0 ${padat ? '' : 'p-3 sm:p-4'} ${isiClassName}`}>{children}</div>
    </section>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  /** 'lg' untuk tombol aksi utama di kasir (lebih tinggi, teks lebih besar). */
  ukuran?: 'sm' | 'md' | 'lg';
};

const VARIAN = {
  primary: 'bg-teal-700 text-white hover:bg-teal-800 active:bg-teal-900 disabled:bg-slate-300',
  secondary: 'bg-slate-100 text-slate-700 hover:bg-slate-200 active:bg-slate-300 disabled:text-slate-500',
  danger: 'bg-red-600 text-white hover:bg-red-700 active:bg-red-800 disabled:bg-slate-300',
  ghost: 'text-slate-600 hover:bg-slate-100 active:bg-slate-200 disabled:text-slate-300',
};

const UKURAN = {
  sm: 'min-h-sentuh px-3 py-2 text-sm',
  md: 'min-h-sentuh px-4 py-2.5 text-sm',
  lg: 'min-h-[52px] px-4 py-3 text-base',
};

/** Semua tombol minimal 44×44px supaya nyaman disentuh jari. */
export function Button({ variant = 'primary', ukuran = 'md', className = '', ...props }: ButtonProps) {
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 rounded-md font-medium transition disabled:cursor-not-allowed ${VARIAN[variant]} ${UKURAN[ukuran]} ${className}`}
    />
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className = '', ...props },
  ref,
) {
  return (
    <input
      {...props}
      ref={ref}
      className={`min-h-sentuh w-full rounded-md border border-slate-300 px-3 py-2 text-base outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600 disabled:bg-slate-100 ${className}`}
    />
  );
});

/**
 * Input password dengan tombol mata untuk melihat isi yang sedang diketik.
 *
 * Satu komponen untuk semua kolom password di aplikasi (masuk, ganti password wajib, ubah
 * pengguna) supaya perilakunya sama. Tombolnya `type="button"` — tanpa itu ia ikut mengirim
 * form saat disentuh. Area sentuh 44px (`min-h-sentuh`) sesuai aturan tombol di aplikasi ini,
 * dan `aria-pressed` memberi tahu pembaca layar keadaan kolomnya.
 *
 * Nilai `type` dari pemanggil sengaja ditimpa: kolom ini yang menentukan antara `password`
 * dan `text`, jadi tidak boleh ada dua sumber kebenaran.
 */
export const InputPassword = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function InputPassword({ className = '', ...props }, ref) {
    const [tampil, setTampil] = useState(false);
    const label = tampil ? 'Sembunyikan password' : 'Tampilkan password';
    return (
      <div className="relative">
        <Input
          {...props}
          ref={ref}
          type={tampil ? 'text' : 'password'}
          // pr-12: ruang untuk tombol mata agar teks panjang tidak tertutup ikon.
          className={`pr-12 ${className}`}
        />
        <button
          type="button"
          onClick={() => setTampil((v) => !v)}
          aria-label={label}
          aria-pressed={tampil}
          title={label}
          className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-md text-slate-500 hover:text-slate-700 focus:outline-none focus-visible:ring-1 focus-visible:ring-teal-600"
        >
          {tampil ? (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-5 w-5"
            >
              <path d="M3 3l18 18" />
              <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
              <path d="M9.4 5.4A9.7 9.7 0 0 1 12 5c5 0 8.5 4.5 9.5 7a12.4 12.4 0 0 1-2.2 3" />
              <path d="M6.3 6.8C4.6 8.1 3.4 9.8 2.5 12c1 2.5 4.5 7 9.5 7 1.6 0 3-.4 4.2-1.1" />
            </svg>
          ) : (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-5 w-5"
            >
              <path d="M2.5 12c1-2.5 4.5-7 9.5-7s8.5 4.5 9.5 7c-1 2.5-4.5 7-9.5 7s-8.5-4.5-9.5-7Z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          )}
        </button>
      </div>
    );
  },
);

/**
 * Input rupiah: yang TERBACA selalu bertitik ribuan ("10.000", "1.000", "100.000").
 *
 * Pemanggil tetap memegang digit mentah ("10000") supaya nilai yang dikirim ke server tidak
 * perlu diurai lagi, dan `parseUang` memang sudah membuang titik. Nol di depan dibuang saat
 * diketik agar "010.000" tidak pernah tampil.
 *
 * Satu komponen untuk semua halaman: kalau setiap layar menulis ulang `toLocaleString`
 * sendiri, cepat atau lambat ada kolom uang yang kembali menampilkan "10000".
 */
type PropsInputUang = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'inputMode'> & {
  /** Digit tanpa pemisah, mis. "10000". */
  nilai: string;
  onNilai: (digit: string) => void;
};

const digitSaja = (teks: string) => teks.replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '');

export function InputUang({ nilai, onNilai, className = '', ...props }: PropsInputUang) {
  const digit = digitSaja(nilai);
  return (
    <Input
      {...props}
      inputMode="numeric"
      autoComplete="off"
      value={digit ? Number(digit).toLocaleString('id-ID') : ''}
      onChange={(e) => onNilai(digitSaja(e.target.value))}
      className={className}
    />
  );
}

export function Select({ className = '', ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={`min-h-sentuh w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600 disabled:bg-slate-100 ${className}`}
    />
  );
}

export function Label({ children }: { children: ReactNode }) {
  return <span className="mb-1 block text-xs font-medium text-slate-600">{children}</span>;
}

export function Alert({ children, tone = 'error' }: { children: ReactNode; tone?: 'error' | 'info' | 'sukses' }) {
  if (!children) return null;
  const gaya =
    tone === 'error' ? 'bg-red-50 text-red-700' : tone === 'sukses' ? 'bg-teal-50 text-teal-800' : 'bg-sky-50 text-sky-800';
  return <div className={`rounded-md px-3 py-2 text-sm ${gaya}`}>{children}</div>;
}

export function Modal({
  open,
  title,
  onClose,
  children,
  width = 'max-w-lg',
  tinggiPenuh = false,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  width?: string;
  /** true = modal selalu memakai seluruh layar (untuk form panjang seperti OCR). */
  tinggiPenuh?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const judulId = useId();
  /**
   * `onClose` disimpan di ref, TIDAK masuk daftar dependensi efek di bawah.
   * Pemanggil selalu mengirim arrow baru (`() => setBuka(false)`), jadi kalau masuk
   * dependensi efeknya jalan ulang tiap render; bagian pembersihnya lalu mengembalikan
   * fokus ke tombol pembuka modal — akibatnya kolom isian kehilangan fokus setiap kali
   * satu huruf diketik, dan kasir hanya bisa mengetik SATU huruf per kolom.
   */
  const tutupRef = useRef(onClose);
  tutupRef.current = onClose;

  /**
   * Tiga hal yang membuat modal bisa dipakai tanpa mouse (R-32):
   * Escape menutup, Tab berputar di dalam modal, dan fokus kembali ke elemen
   * yang membuka modal setelahnya. Tanpa jebakan fokus, Tab membawa pengguna
   * ke menu sidebar di belakang modal yang tidak terlihat.
   */
  useEffect(() => {
    if (!open) return;
    const sebelumnya = document.activeElement as HTMLElement | null;

    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        tutupRef.current();
        return;
      }
      if (e.key !== 'Tab' || !panel.current) return;
      const bisa = [...panel.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )].filter((el) => el.offsetParent !== null);
      if (!bisa.length) return;
      const pertama = bisa[0];
      const terakhir = bisa[bisa.length - 1];
      const aktif = document.activeElement as HTMLElement | null;
      if (!aktif || !panel.current.contains(aktif)) {
        e.preventDefault();
        pertama.focus();
        return;
      }
      if (e.shiftKey && aktif === pertama) {
        e.preventDefault();
        terakhir.focus();
      } else if (!e.shiftKey && aktif === terakhir) {
        e.preventDefault();
        pertama.focus();
      }
    }

    document.addEventListener('keydown', onKey);
    // Isi modal yang sudah punya autoFocus dibiarkan; kalau tidak, fokus masuk ke kolom pertama.
    if (!panel.current?.contains(document.activeElement)) {
      const sasaran =
        panel.current?.querySelector<HTMLElement>('[autofocus], input:not([disabled]), textarea:not([disabled]), select:not([disabled])') ??
        panel.current?.querySelector<HTMLElement>('button, a[href]');
      sasaran?.focus();
    }
    return () => {
      document.removeEventListener('keydown', onKey);
      sebelumnya?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/40 sm:items-start sm:overflow-y-auto sm:p-4">
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={judulId}
        className={`flex h-full w-full flex-col bg-white shadow-xl sm:mt-8 sm:rounded-lg ${
          tinggiPenuh ? 'sm:h-[calc(100vh-4rem)]' : 'sm:h-auto'
        } ${width}`}
      >
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 sm:px-4 sm:py-3">
          <h3 id={judulId} className="min-w-0 truncate text-sm font-semibold text-slate-700">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-xl text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Tutup"
          >
            ✕
          </button>
        </header>
        {/* Selalu bisa digeser: di HP isi modal sering lebih tinggi dari layar, dan tombol
            di bagian bawah tidak boleh terpotong tanpa cara menjangkaunya. */}
        <div className={`min-w-0 flex-1 overflow-y-auto p-3 sm:p-4 ${tinggiPenuh ? 'sm:overflow-y-auto' : ''}`}>
          {children}
        </div>
      </div>
    </div>
  );
}

export function Kosong({ children }: { children: ReactNode }) {
  // slate-600, bukan slate-500: pesan kosong juga muncul di atas latar slate-100
  // (mis. kotak unggah di Scan Struk) tempat slate-500 hanya mencapai 4,34:1.
  return <p className="py-6 text-center text-sm text-slate-600">{children}</p>;
}

/** Tab yang bisa digeser ke samping di HP, bukan menumpuk jadi dua baris. */
export function Tabs<T extends string>({
  items,
  nilai,
  onChange,
  className = '',
}: {
  items: { id: T; label: string }[];
  nilai: T;
  onChange: (id: T) => void;
  className?: string;
}) {
  return (
    <div className={`tab-strip ${className}`} role="tablist">
      {items.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={nilai === t.id}
          onClick={() => onChange(t.id)}
          className={`min-h-sentuh whitespace-nowrap rounded-md border px-3 py-2 text-sm ${
            nilai === t.id
              ? 'border-teal-600 bg-teal-50 font-semibold text-teal-800'
              : 'border-slate-200 bg-white text-slate-600'
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Kartu angka ringkas (omset, saldo, total). */
export function Stat({
  label,
  nilai,
  hint,
  tone = 'netral',
  className = '',
}: {
  label: string;
  nilai: ReactNode;
  hint?: ReactNode;
  tone?: 'netral' | 'hijau' | 'merah' | 'kuning';
  className?: string;
}) {
  const warna = {
    netral: 'border-slate-200 bg-white',
    hijau: 'border-teal-200 bg-teal-50',
    merah: 'border-red-200 bg-red-50',
    kuning: 'border-amber-200 bg-amber-50',
  }[tone];
  return (
    <div className={`min-w-0 rounded-lg border px-3 py-2 ${warna} ${className}`}>
      {/* Label dan hint memakai slate-600, bukan slate-500: di atas latar berwarna
          (red-50, amber-50, teal-50) slate-500 hanya mencapai 4,35:1 dan gagal WCAG AA. */}
      <p className="truncate text-xs text-slate-600">{label}</p>
      <p className="truncate text-base font-bold text-slate-800 sm:text-lg">{nilai}</p>
      {hint && <p className="truncate text-xs text-slate-600">{hint}</p>}
    </div>
  );
}

/**
 * Baris aksi yang selalu terjangkau: menempel di dasar layar pada HP/tablet,
 * dan mengalir biasa di dalam kartu pada layar besar.
 */
export function ActionBar({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`no-print bar-aksi-lengket -mx-3 border-t border-slate-200 bg-white/95 px-3 py-2.5 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] backdrop-blur sm:-mx-4 sm:px-4 desktop:mx-0 ${className}`}
    >
      {children}
    </div>
  );
}
