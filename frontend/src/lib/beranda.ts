import type { AuthUser } from '../types';

/** Superadmin mendarat di Dashboard; Kasir langsung ke layar Kasir. */
export function halamanAwal(user?: AuthUser | null): string {
  return user?.role === 'superadmin' ? '/dashboard' : '/kasir';
}
