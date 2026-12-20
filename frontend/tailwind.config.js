/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      /**
       * Token warna Toko Hakim sesuai logo baru (hijau #17603F, aksen #F2A93B).
       * `teal` ditimpa menjadi palet primary hijau agar kelas lama teal-* otomatis
       * mengikuti brand; `slate` menjadi abu-abu netral hangat untuk teks #1C211E.
       * Danger memakai merah murni (bukan aksen) hanya untuk hapus/batal/stok habis.
       */
      colors: {
        primary: {
          50: '#eef6f1',
          100: '#d7ebdf',
          200: '#b2d7c2',
          300: '#82ba9d',
          400: '#509476',
          500: '#2d7558',
          600: '#17603f',
          700: '#124d33',
          800: '#0f3e2a',
          900: '#0c3122',
          DEFAULT: '#17603f',
        },
        teal: {
          50: '#eef6f1',
          100: '#d7ebdf',
          200: '#b2d7c2',
          300: '#82ba9d',
          400: '#509476',
          500: '#2d7558',
          600: '#17603f',
          700: '#17603f',
          800: '#124d33',
          900: '#0c3122',
          950: '#082318',
        },
        slate: {
          50: '#f7f8f7',
          100: '#eef0ee',
          200: '#e2e6e2',
          300: '#cbd2cc',
          400: '#a4ada6',
          500: '#78827b',
          600: '#5c6660',
          700: '#434b46',
          800: '#2b322e',
          900: '#1c211e',
          950: '#111512',
        },
        accent: {
          50: '#fef8ec',
          100: '#fdefd1',
          200: '#fbe0a6',
          300: '#f8cf78',
          400: '#f5bc55',
          500: '#f2a93b',
          600: '#d98d24',
          700: '#b36d18',
          800: '#8c5315',
          900: '#6f4213',
          DEFAULT: '#f2a93b',
        },
        danger: {
          50: '#fef2f2',
          100: '#fee2e2',
          200: '#fecaca',
          500: '#ef4444',
          600: '#dc2626',
          700: '#b91c1c',
          800: '#991b1b',
          DEFAULT: '#dc2626',
        },
        background: '#f4f5f3',
        surface: '#ffffff',
        ink: '#1c211e',
        paper: '#f4f5f3',
      },
      /**
       * Skala font kompak untuk HP: xs 11px, sm 13px, base 14px, lg 17px, xl 19px,
       * 2xl 22px, 3xl 27px. Tetap nyaman dibaca kasir tanpa memakan layar.
       */
      fontSize: {
        xs: ['0.6875rem', { lineHeight: '1rem' }],
        sm: ['0.8125rem', { lineHeight: '1.125rem' }],
        base: ['0.875rem', { lineHeight: '1.375rem' }],
        lg: ['1.0625rem', { lineHeight: '1.5rem' }],
        xl: ['1.1875rem', { lineHeight: '1.625rem' }],
        '2xl': ['1.375rem', { lineHeight: '1.75rem' }],
        '3xl': ['1.6875rem', { lineHeight: '2rem' }],
      },
      fontFamily: {
        sans: [
          'Plus Jakarta Sans',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Roboto',
          'Helvetica Neue',
          'Arial',
          'sans-serif',
        ],
      },
      minHeight: {
        sentuh: '44px',
      },
      minWidth: {
        sentuh: '44px',
      },
      boxShadow: {
        kartu: '0 1px 2px rgba(28, 33, 30, 0.05)',
        lembut: '0 6px 18px rgba(23, 96, 63, 0.10)',
      },
      /**
       * Sidebar hanya untuk layar desktop sungguhan: lebar >=1280px DAN penunjuk presisi
       * (mouse/trackpad). Cek `pointer: fine` itu wajib, bukan hiasan: lebar saja tidak bisa
       * memisahkan iPad Pro 12,9" landscape (1366px) dari laptop 1366px, sedangkan pemilik
       * toko minta sidebar hilang di iPad Pro. iPad melaporkan pointer kasar (coarse),
       * jadi syarat ini menyembunyikan sidebar di tablet dan menampilkannya di laptop.
       * JANGAN disederhanakan jadi breakpoint lebar saja.
       */
      screens: {
        desktop: { raw: '(min-width: 1280px) and (pointer: fine)' },
      },
    },
  },
  plugins: [],
};
