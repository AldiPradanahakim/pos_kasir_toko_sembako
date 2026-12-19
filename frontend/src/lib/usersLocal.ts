import { db, type DbUser } from '../db';
import { cocokPassword, hashPassword, validasiPassword } from './security';
import type { Role, UserRow } from '../types';

const POLA_USERNAME = /^[a-z0-9._-]{3,32}$/;

function rapikanUsername(teks: string): string {
  return teks.trim().toLowerCase();
}

function validasiNama(teks: string): string {
  const nama = teks.trim();
  if (!nama) throw new Error('Nama lengkap wajib diisi.');
  if (nama.length > 80) throw new Error('Nama lengkap maksimal 80 karakter.');
  return nama;
}

/** Data akun yang aman dikirim ke tampilan (tanpa hash/salt password). */
export function kePengguna(user: DbUser): UserRow {
  return {
    id: user.id!,
    name: user.name,
    username: user.username,
    role: user.role,
    is_active: user.is_active,
  };
}

async function pastikanUsernameUnik(username: string, kecualiId?: number): Promise<void> {
  const semua = await db.users.toArray();
  if (semua.some((u) => u.username.toLowerCase() === username && u.id !== kecualiId)) {
    throw new Error('Username sudah dipakai akun lain.');
  }
}

function validasiPeran(role: string): Role {
  if (role !== 'superadmin' && role !== 'kasir') throw new Error('Role tidak dikenali.');
  return role;
}

export async function tambahPengguna(input: {
  name: string;
  username: string;
  password: string;
  role: Role;
  is_active: boolean;
}): Promise<UserRow> {
  const name = validasiNama(input.name);
  const username = rapikanUsername(input.username);
  if (!POLA_USERNAME.test(username)) {
    throw new Error('Username 3–32 karakter, hanya huruf kecil, angka, titik, garis bawah, atau strip.');
  }
  const role = validasiPeran(input.role);
  if (!input.is_active && role === 'superadmin') {
    const adaAktif = (await db.users.filter((u) => u.role === 'superadmin' && u.is_active).count()) > 0;
    if (!adaAktif) throw new Error('Minimal harus ada satu akun Superadmin aktif.');
  }
  const salah = validasiPassword(input.password);
  if (salah) throw new Error(salah);
  const hasil = await hashPassword(input.password);

  return db.transaction('rw', db.users, async () => {
    await pastikanUsernameUnik(username);
    const id = await db.users.add({
      username,
      name,
      role,
      is_active: input.is_active,
      password_hash: hasil.hash,
      password_salt: hasil.salt,
      password_iterations: hasil.iterations,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    const user = await db.users.get(id);
    if (!user) throw new Error('Gagal membuat pengguna.');
    return kePengguna(user);
  });
}

export async function ubahPengguna(
  id: number,
  input: {
    name: string;
    username: string;
    role: Role;
    is_active: boolean;
    password?: string;
    passwordLama?: string;
  },
  currentUserId: number,
): Promise<UserRow> {
  const name = validasiNama(input.name);
  const username = rapikanUsername(input.username);
  if (!POLA_USERNAME.test(username)) {
    throw new Error('Username 3–32 karakter, hanya huruf kecil, angka, titik, garis bawah, atau strip.');
  }
  const role = validasiPeran(input.role);

  return db.transaction('rw', db.users, async () => {
    const target = await db.users.get(id);
    if (!target) throw new Error('Akun tidak ditemukan.');
    await pastikanUsernameUnik(username, id);

    if (id === currentUserId) {
      if (role !== target.role) throw new Error('Role akun sendiri tidak bisa diubah.');
      if (!input.is_active) throw new Error('Akun sendiri tidak bisa dinonaktifkan.');
    }

    const superadminLain = await db.users
      .filter((u) => u.id !== id && u.role === 'superadmin' && u.is_active)
      .count();
    const tetapSuperadminAktif = role === 'superadmin' && input.is_active;
    if (!tetapSuperadminAktif && superadminLain === 0) {
      throw new Error('Minimal harus ada satu akun Superadmin aktif.');
    }

    const password = input.password ?? '';
    let hashBaru: { hash: string; salt: string; iterations: number } | null = null;
    if (password) {
      const salah = validasiPassword(password);
      if (salah) throw new Error(salah);
      if (id === currentUserId) {
        if (!input.passwordLama) throw new Error('Password lama wajib diisi untuk mengganti password sendiri.');
        const cocok = await cocokPassword(input.passwordLama, target);
        if (!cocok) throw new Error('Password lama salah.');
        if (password === input.passwordLama) throw new Error('Password baru harus berbeda dari password lama.');
      }
      hashBaru = await hashPassword(password);
    }

    const perubahan: Partial<DbUser> = {
      name,
      username,
      role,
      is_active: input.is_active,
      updated_at: new Date().toISOString(),
    };
    if (hashBaru) {
      perubahan.password_hash = hashBaru.hash;
      perubahan.password_salt = hashBaru.salt;
      perubahan.password_iterations = hashBaru.iterations;
    }
    await db.users.update(id, perubahan);
    const hasil = await db.users.get(id);
    if (!hasil) throw new Error('Akun tidak ditemukan.');
    return kePengguna(hasil);
  });
}

export async function hapusPengguna(id: number, currentUserId: number): Promise<void> {
  if (id === currentUserId) throw new Error('Tidak dapat menghapus akun sendiri.');
  await db.transaction('rw', db.users, async () => {
    const target = await db.users.get(id);
    if (!target) throw new Error('Akun tidak ditemukan.');
    if (target.role === 'superadmin' && target.is_active) {
      const superadminLain = await db.users
        .filter((u) => u.id !== id && u.role === 'superadmin' && u.is_active)
        .count();
      if (superadminLain === 0) throw new Error('Minimal harus ada satu akun Superadmin aktif.');
    }
    await db.users.delete(id);
  });
}
