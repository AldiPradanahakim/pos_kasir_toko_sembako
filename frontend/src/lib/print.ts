/**
 * Cetak dokumen: di APK Android memakai dialog cetak sistem (printer atau Save PDF)
 * lewat jembatan JavaScript `AndroidPrint`; di browser biasa memakai `window.print()`.
 */
declare global {
  interface Window {
    AndroidPrint?: {
      cetak?: () => void;
    };
  }
}

export async function cetakHalaman(): Promise<void> {
  const androidPrint = window.AndroidPrint;
  if (androidPrint && typeof androidPrint.cetak === 'function') {
    androidPrint.cetak();
    return;
  }
  window.print();
}
