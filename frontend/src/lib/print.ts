/**
 * Cetak dokumen: di APK Android memakai dialog cetak sistem (printer atau Save PDF)
 * lewat jembatan JavaScript `AndroidPrint`; di browser biasa memakai `window.print()`.
 * Promise selesai setelah dialog cetak ditutup (selesai, simpan PDF, atau dibatalkan),
 * sehingga halaman struk bisa kembali ke kasir setelah pencetakan.
 */
declare global {
  interface Window {
    AndroidPrint?: {
      cetak?: () => void;
    };
    /** Dipanggil native setelah dialog cetak Android ditutup. */
    __setelahCetakSelesai?: () => void;
  }
}

/** Penunda satu kali pakai; ES2020 belum punya Promise.withResolvers di WebView lama. */
function buatPenunda(): { promise: Promise<void>; selesai: () => void } {
  let selesai!: () => void;
  const promise = new Promise<void>((resolve) => {
    selesai = resolve;
  });
  return { promise, selesai };
}

export async function cetakHalaman(): Promise<void> {
  const androidPrint = window.AndroidPrint;
  if (androidPrint && typeof androidPrint.cetak === 'function') {
    const { promise, selesai } = buatPenunda();
    let tuntas = false;
    const tuntaskan = () => {
      if (tuntas) return;
      tuntas = true;
      clearTimeout(pengaman);
      window.__setelahCetakSelesai = undefined;
      selesai();
    };
    // Jembatan native versi lama tidak memanggil balik: jangan sampai halaman menggantung.
    const pengaman = setTimeout(tuntaskan, 5 * 60 * 1000);
    window.__setelahCetakSelesai = tuntaskan;
    androidPrint.cetak();
    await promise;
    return;
  }
  const { promise, selesai } = buatPenunda();
  let tuntas = false;
  const tuntaskan = () => {
    if (tuntas) return;
    tuntas = true;
    clearTimeout(pengaman);
    window.removeEventListener('afterprint', tuntaskan);
    selesai();
  };
  const pengaman = setTimeout(tuntaskan, 60 * 1000);
  window.addEventListener('afterprint', tuntaskan);
  window.print();
  // Browser yang window.print()-nya tidak memblokir: beri kesempatan afterprint dulu.
  setTimeout(tuntaskan, 1000);
  await promise;
}
