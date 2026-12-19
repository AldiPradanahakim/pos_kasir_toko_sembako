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
  type TextareaHTMLAttributes,
} from 'react';

export function Card({
  title,
  description,
  actions,
  children,
  className = '',
  isiClassName = '',
  padat = false,
}: {
  title?: ReactNode;
  /** Kalimat pendukung singkat di bawah judul kartu. */
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Kelas tambahan untuk badan kartu (mis. `min-h-0 flex-1 overflow-y-auto` di kasir). */
  isiClassName?: string;
  /** true = isi kartu tanpa padding (mis. daftar kartu yang mengatur paddingnya sendiri). */
  padat?: boolean;
}) {
  return (
    <section className={`min-w-0 rounded-lg border border-slate-200 bg-white ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-2.5 sm:px-3.5">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold leading-5 text-slate-800">{title}</h2>}
            {description && <p className="mt-0.5 text-xs leading-4 text-slate-500">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-1.5">{actions}</div>}
        </header>
      )}
      <div className={`min-w-0 ${padat ? '' : 'p-3 sm:p-3.5'} ${isiClassName}`}>{children}</div>
    </section>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  /** 'lg' untuk tombol aksi utama di kasir (lebih tinggi, teks lebih besar). */
  ukuran?: 'sm' | 'md' | 'lg';
};

const VARIAN = {
  primary:
    'bg-teal-700 text-white hover:bg-teal-800 active:bg-teal-900 disabled:bg-slate-300 disabled:text-slate-500',
  secondary:
    'border border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50 active:bg-slate-100 disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400',
  danger:
    'bg-red-600 text-white hover:bg-red-700 active:bg-red-800 disabled:bg-slate-300 disabled:text-slate-500',
  ghost:
    'text-slate-600 hover:bg-slate-100 hover:text-slate-800 active:bg-slate-200 disabled:bg-transparent disabled:text-slate-300',
};

const UKURAN = {
  sm: 'min-h-[44px] px-3 py-1.5 text-sm',
  md: 'min-h-[44px] px-3.5 py-2 text-sm',
  lg: 'min-h-[48px] px-4 py-2.5 text-base',
};

/** Semua tombol minimal 44px supaya nyaman disentuh jari. */
export function Button({ variant = 'primary', ukuran = 'md', className = '', ...props }: ButtonProps) {
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold transition-colors duration-100 disabled:cursor-not-allowed ${VARIAN[variant]} ${UKURAN[ukuran]} ${className}`}
    />
  );
}

const GAYA_KONTROL =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 placeholder:text-slate-400 ' +
  'outline-none transition ' +
  'focus:border-teal-700 focus:ring-2 focus:ring-teal-700/20 ' +
  'disabled:bg-slate-100 disabled:text-slate-500';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className = '', ...props },
  ref,
) {
  return <input {...props} ref={ref} className={`min-h-sentuh ${GAYA_KONTROL} ${className}`} />;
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
          className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-lg text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-700/25"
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
  return <select {...props} className={`min-h-sentuh ${GAYA_KONTROL} pr-8 ${className}`} />;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className = '', ...props }, ref) {
    return <textarea {...props} ref={ref} className={`min-h-[84px] ${GAYA_KONTROL} ${className}`} />;
  },
);

export function Label({ children }: { children: ReactNode }) {
  return <span className="mb-1 block text-[12px] font-semibold leading-4 text-slate-600">{children}</span>;
}

export function Alert({ children, tone = 'error' }: { children: ReactNode; tone?: 'error' | 'info' | 'sukses' }) {
  if (!children) return null;
  const gaya =
    tone === 'error'
      ? 'border-red-200 bg-red-50 text-red-800'
      : tone === 'sukses'
        ? 'border-teal-200 bg-teal-50 text-teal-800'
        : 'border-slate-200 bg-white text-slate-700';
  return (
    <div role={tone === 'error' ? 'alert' : undefined} className={`rounded-lg border px-3 py-2 text-sm ${gaya}`}>
      {children}
    </div>
  );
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
    <div
      className="fixed inset-x-0 z-50 flex items-end justify-center bg-slate-950/45 sm:items-start sm:overflow-y-auto sm:p-4"
      style={{ top: 'var(--vv-top, 0px)', height: 'var(--vv-height, 100%)' }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={judulId}
        className={`flex max-h-full w-full flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-kartu sm:mt-6 sm:rounded-xl ${
          tinggiPenuh ? 'tinggi-modal-penuh' : 'sm:h-auto'
        } ${width}`}
      >
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 sm:px-3.5">
          <h3 id={judulId} className="min-w-0 truncate text-sm font-semibold text-slate-800">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="-mr-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
            aria-label="Tutup"
          >
            ✕
          </button>
        </header>
        {/* Selalu bisa digeser: di HP isi modal sering lebih tinggi dari layar, dan tombol
            di bagian bawah tidak boleh terpotong tanpa cara menjangkaunya. */}
        <div className={`min-w-0 flex-1 overflow-y-auto p-3 sm:p-3.5 ${tinggiPenuh ? 'sm:overflow-y-auto' : ''}`}>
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
          className={`min-h-[44px] whitespace-nowrap rounded-lg border px-3 py-1.5 text-sm transition-colors ${
            nilai === t.id
              ? 'border-teal-700 bg-teal-50 font-semibold text-teal-800'
              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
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
    hijau: 'border-teal-200 bg-teal-50/80',
    merah: 'border-red-200 bg-red-50/80',
    kuning: 'border-accent-300 bg-accent-50/80',
  }[tone];
  return (
    <div className={`min-w-0 rounded-lg border px-3 py-2.5 ${warna} ${className}`}>
      {/* Label dan hint memakai slate-600, bukan slate-500: di atas latar berwarna
          (red-50, amber-50, teal-50) slate-500 hanya mencapai 4,35:1 dan gagal WCAG AA. */}
      <p className="truncate text-xs font-medium text-slate-600">{label}</p>
      <p className="truncate text-lg font-semibold leading-6 tabular-nums text-slate-900">{nilai}</p>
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
      className={`no-print bar-aksi-lengket aman-bawah -mx-3 border-t border-slate-200 bg-white px-3 pt-2 sm:-mx-4 sm:px-4 desktop:mx-0 ${className}`}
    >
      {children}
    </div>
  );
}

/** Judul halaman seragam: eyebrow kecil, judul, deskripsi, dan aksi di kanan. */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className = '',
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={`flex flex-wrap items-end justify-between gap-3 ${className}`}>
      <div className="min-w-0">
        {eyebrow && (
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-teal-700">{eyebrow}</p>
        )}
        <h1 className="text-xl font-semibold leading-7 tracking-[-0.01em] text-slate-900 sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm leading-5 text-slate-600">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** Label status kecil yang konsisten (aktif/nonaktif, role, jumlah). */
export function Badge({
  children,
  tone = 'netral',
  className = '',
}: {
  children: ReactNode;
  tone?: 'netral' | 'biru' | 'hijau' | 'merah' | 'kuning';
  className?: string;
}) {
  const warna = {
    netral: 'border-slate-200 bg-slate-100 text-slate-700',
    biru: 'border-teal-200 bg-teal-50 text-teal-800',
    hijau: 'border-teal-200 bg-teal-50 text-teal-800',
    merah: 'border-red-200 bg-red-50 text-red-800',
    kuning: 'border-accent-300 bg-accent-100 text-slate-900',
  }[tone];
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 ${warna} ${className}`}
    >
      {children}
    </span>
  );
}
