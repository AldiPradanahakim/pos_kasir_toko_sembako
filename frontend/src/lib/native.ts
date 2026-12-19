/**
 * `true` bila halaman berjalan di dalam aplikasi Android/iOS (Capacitor), bukan browser.
 *
 * Bedanya penting di satu tempat: di browser, halaman dan API selalu satu origin sehingga
 * alamat server tidak pernah ditanyakan. Di APK, aset dibungkus di dalam aplikasi dan server
 * harus ditulis sekali per perangkat.
 */
declare global {
  interface Window {
    /** Disuntikkan Capacitor sebelum skrip aplikasi berjalan; tidak ada di browser biasa. */
    Capacitor?: { isNativePlatform?: () => boolean };
  }
}

export function diAplikasiNative(): boolean {
  return typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.() === true;
}
