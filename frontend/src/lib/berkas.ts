/**
 * Jembatan simpan/bagikan berkas yang aman di APK Android maupun browser biasa.
 *
 * Di APK, `window.AndroidShare` disuntikkan kode native sebelum skrip aplikasi berjalan:
 * - `simpanBerkas(base64, nama, mime)` menyimpan ke folder Download dan mengembalikan path
 *   (string kosong bila gagal); Toast ditampilkan oleh native.
 * - `bagikanTeks/bagikanGambar/bagikanBerkas` membuka lembar berbagi Android.
 * - `keluarAplikasi()` menutup aplikasi dari tombol kembali di halaman utama.
 *
 * Di browser biasa fungsi-fungsi ini jatuh ke Web Share API / unduhan anchor biasa.
 */
declare global {
  interface Window {
    AndroidShare?: {
      simpanBerkas?: (base64: string, nama: string, mime: string) => string;
      bagikanTeks?: (teks: string, judul: string) => void;
      bagikanGambar?: (base64Png: string, nama: string, judul: string) => void;
      bagikanBerkas?: (base64: string, nama: string, mime: string, judul: string) => void;
      keluarAplikasi?: () => void;
    };
  }
}

const UKURAN_POTONGAN = 0x8000;

/** Encode teks UTF-8 menjadi base64 yang aman untuk karakter non-ASCII (emoji, dll.). */
export function teksKeBase64(teks: string): string {
  const bytes = new TextEncoder().encode(teks);
  let biner = '';
  for (let i = 0; i < bytes.length; i += UKURAN_POTONGAN) {
    biner += String.fromCharCode(...bytes.subarray(i, i + UKURAN_POTONGAN));
  }
  return btoa(biner);
}

/** Buang awalan `data:<mime>;base64,` bila ada. */
export function dataUrlKeBase64(dataUrl: string): string {
  if (!dataUrl.startsWith('data:')) return dataUrl;
  const koma = dataUrl.indexOf(',');
  return koma >= 0 ? dataUrl.slice(koma + 1) : dataUrl;
}

function base64KeBytes(base64: string): Uint8Array<ArrayBuffer> {
  const biner = atob(dataUrlKeBase64(base64));
  const bytes = new Uint8Array(new ArrayBuffer(biner.length));
  for (let i = 0; i < biner.length; i += 1) bytes[i] = biner.charCodeAt(i);
  return bytes;
}

function unduhDiBrowser(blob: Blob, nama: string): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nama;
  a.style.display = 'none';
  document.body.appendChild(a);
  try {
    a.click();
    return true;
  } finally {
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function jembatanNative(): Window['AndroidShare'] | undefined {
  return typeof window !== 'undefined' ? window.AndroidShare : undefined;
}

/** Simpan base64 (tanpa awalan `data:`) sebagai berkas. `true` bila tersimpan/terunduh. */
export async function simpanBerkas(base64: string, nama: string, mime: string): Promise<boolean> {
  const bersih = dataUrlKeBase64(base64);
  const native = jembatanNative();
  if (typeof native?.simpanBerkas === 'function') {
    try {
      const lokasi = native.simpanBerkas(bersih, nama, mime);
      return typeof lokasi === 'string' && lokasi.trim().length > 0;
    } catch {
      /* coba jalur browser di bawah */
    }
  }
  try {
    return unduhDiBrowser(new Blob([base64KeBytes(bersih)], { type: mime }), nama);
  } catch {
    return false;
  }
}

/** Simpan teks UTF-8 sebagai berkas (default CSV). */
export async function simpanTeks(
  nama: string,
  isi: string,
  mime = 'text/csv;charset=utf-8',
): Promise<boolean> {
  return simpanBerkas(teksKeBase64(isi), nama, mime);
}

/** Bagikan teks biasa lewat lembar berbagi native / Web Share API. */
export async function bagikanTeks(teks: string, judul = ''): Promise<boolean> {
  const native = jembatanNative();
  if (typeof native?.bagikanTeks === 'function') {
    try {
      native.bagikanTeks(teks, judul);
      return true;
    } catch {
      /* coba Web Share API */
    }
  }
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: judul, text: teks });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Bagikan gambar PNG (base64 atau data URL). Di browser memakai Web Share API bila bisa
 * membagikan berkas; bila tidak, gambar diunduh lewat anchor dan hasilnya `true`.
 */
export async function bagikanGambar(base64Png: string, nama: string, judul = ''): Promise<boolean> {
  const bersih = dataUrlKeBase64(base64Png);
  const native = jembatanNative();
  if (typeof native?.bagikanGambar === 'function') {
    try {
      native.bagikanGambar(bersih, nama, judul);
      return true;
    } catch {
      /* coba jalur browser di bawah */
    }
  }
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = base64KeBytes(bersih);
  } catch {
    return false;
  }
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    typeof File !== 'undefined'
  ) {
    try {
      const file = new File([bytes], nama, { type: 'image/png' });
      if (navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: judul });
          return true;
        } catch {
          // Pengguna membatalkan lembar berbagi atau share gagal: jangan unduh paksa.
          return false;
        }
      }
    } catch {
      /* canShare tidak didukung: lanjut ke unduhan */
    }
  }
  try {
    return unduhDiBrowser(new Blob([bytes], { type: 'image/png' }), nama);
  } catch {
    return false;
  }
}

/** Bagikan berkas apa pun; di browser jatuh ke unduhan anchor. */
export async function bagikanBerkas(
  base64: string,
  nama: string,
  mime: string,
  judul = '',
): Promise<boolean> {
  const bersih = dataUrlKeBase64(base64);
  const native = jembatanNative();
  if (typeof native?.bagikanBerkas === 'function') {
    try {
      native.bagikanBerkas(bersih, nama, mime, judul);
      return true;
    } catch {
      /* coba jalur browser di bawah */
    }
  }
  try {
    return unduhDiBrowser(new Blob([base64KeBytes(bersih)], { type: mime }), nama);
  } catch {
    return false;
  }
}
