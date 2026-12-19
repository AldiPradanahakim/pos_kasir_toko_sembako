/**
 * Aplikasi produksi berjalan 100% lokal di perangkat. Tidak ada server yang perlu
 * dihubungi, jadi seluruh fitur selalu tersedia tanpa koneksi jaringan.
 */
export function useOnline(): boolean {
  return true;
}
