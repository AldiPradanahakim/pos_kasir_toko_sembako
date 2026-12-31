import type { AuthUser } from '../types';

/**
 * Halaman pertama setelah masuk/membuka aplikasi: selalu layar Kasir, untuk semua peran.
 * Superadmin pun mendarat di Kasir; Dashboard tetap bisa dibuka lewat menu.
 */
export function halamanAwal(_user?: AuthUser | null): string {
  return '/kasir';
}
