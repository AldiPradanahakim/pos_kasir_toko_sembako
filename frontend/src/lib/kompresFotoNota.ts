/**
 * Kompres foto nota di perangkat sebelum dikirim ke server.
 *
 * Foto kamera HP biasanya 3-10 MB (4000x3000). Lewat Tailscale/data seluler, upload
 * sebesar itu bisa puluhan detik sebelum Gemini mulai membaca. Menurunkan sisi terpanjang
 * ke 1600 px dan re-encode JPEG kualitas 0,8 membuat berkas ~150-500 KB tanpa menghilangkan
 * tulisan tangan yang perlu dibaca AI.
 *
 * Bila browser/WebView tidak bisa mendekode gambar (mis. HEIC lama), berkas asli dikembalikan
 * apa adanya supaya unggahan tetap bisa dicoba, bukan gagal total.
 */
export type OpsiKompresFoto = {
  /** Sisi terpanjang hasil, dalam piksel. */
  sisiMaks?: number;
  /** Kualitas JPEG 0..1. */
  kualitas?: number;
  /** Target ukuran berkas; bila hasil lebih besar, kualitas diturunkan sekali lagi. */
  targetByte?: number;
};

const SISI_MAKS_BAWAAN = 1600;
const KUALITAS_BAWAAN = 0.8;
const TARGET_BYTE_BAWAAN = 700 * 1024;

type SumberGambar = {
  gambar: CanvasImageSource;
  lebar: number;
  tinggi: number;
  lepas: () => void;
};

function kanvasKeBlob(kanvas: HTMLCanvasElement, tipe: string, kualitas: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    kanvas.toBlob((b) => resolve(b), tipe, kualitas);
  });
}

async function muatSumber(file: File): Promise<SumberGambar | null> {
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('gambar tidak bisa didekode'));
        el.src = url;
      });
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        return {
          gambar: img,
          lebar: img.naturalWidth,
          tinggi: img.naturalHeight,
          lepas: () => URL.revokeObjectURL(url),
        };
      }
    } catch {
      /* coba jalur createImageBitmap di bawah */
    }
    URL.revokeObjectURL(url);
  }

  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      return {
        gambar: bmp,
        lebar: bmp.width,
        tinggi: bmp.height,
        lepas: () => bmp.close(),
      };
    } catch {
      /* biarkan pemanggil memakai berkas asli */
    }
  }
  return null;
}

/** Kembalikan File JPEG yang lebih kecil; bila gagal/tidak perlu, kembalikan file asli. */
export async function kompresFotoNota(file: File, opsi: OpsiKompresFoto = {}): Promise<File> {
  if (typeof document === 'undefined') return file;

  const sisiMaks = opsi.sisiMaks ?? SISI_MAKS_BAWAAN;
  const kualitas = opsi.kualitas ?? KUALITAS_BAWAAN;
  const targetByte = opsi.targetByte ?? TARGET_BYTE_BAWAAN;

  const sumber = await muatSumber(file);
  if (!sumber) return file;

  try {
    const sisiTerpanjang = Math.max(sumber.lebar, sumber.tinggi);
    const tipe = (file.type || '').toLowerCase();
    const tipeSudahEfisien = tipe === 'image/jpeg' || tipe === 'image/jpg' || tipe === 'image/webp';

    // Foto yang sudah kecil dan resolusinya cukup: kirim apa adanya, tidak perlu re-encode.
    if (sisiTerpanjang <= sisiMaks && file.size <= targetByte && tipeSudahEfisien) return file;

    const skala = sisiTerpanjang > sisiMaks ? sisiMaks / sisiTerpanjang : 1;
    const lebar = Math.max(1, Math.round(sumber.lebar * skala));
    const tinggi = Math.max(1, Math.round(sumber.tinggi * skala));

    const kanvas = document.createElement('canvas');
    kanvas.width = lebar;
    kanvas.height = tinggi;
    const ctx = kanvas.getContext('2d', { alpha: false });
    if (!ctx) return file;

    // Latar putih: PNG transparan yang diubah ke JPEG tidak boleh berlatar hitam.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, lebar, tinggi);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sumber.gambar, 0, 0, lebar, tinggi);

    let blob = await kanvasKeBlob(kanvas, 'image/jpeg', kualitas);
    if (!blob) return file;

    if (blob.size > targetByte && kualitas > 0.55) {
      const lebihKecil = await kanvasKeBlob(kanvas, 'image/jpeg', 0.6);
      if (lebihKecil && lebihKecil.size < blob.size) blob = lebihKecil;
    }

    // JPEG/WebP asli yang sudah lebih kecil tidak perlu diganti hasil re-encode.
    if (tipeSudahEfisien && file.size <= blob.size) return file;

    const namaDasar = (file.name || 'nota.jpg').replace(/\.[^.]+$/, '') || 'nota';
    return new File([blob], `${namaDasar}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
  } catch {
    return file;
  } finally {
    sumber.lepas();
  }
}
