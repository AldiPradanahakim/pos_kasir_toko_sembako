import { db, type DbUser } from '../db';
import type { AuthUser } from '../types';
import { cocokPassword, hashDummy, hashPassword, validasiPassword } from './security';

const KUNCI_GAGAL = 'th_login_gagal';
const KUNCI_KUNCI = 'th_login_kunci';
const MAKS_GAGAL = 5;
const LAMA_KUNCI_MS = 5 * 60 * 1000;

interface HitunganGagal {
  jumlah: number;
  sampai: number;
}

function bacaGagal(): HitunganGagal {
  try {
    const raw = localStorage.getItem(KUNCI_GAGAL);
    if (!raw) return { jumlah: 0, sampai: 0 };
    const data = JSON.parse(raw) as HitunganGagal;
    return {
      jumlah: Number.isFinite(data.jumlah) ? data.jumlah : 0,
      sampai: Number.isFinite(data.sampai) ? data.sampai : 0,
    };
  } catch {
    return { jumlah: 0, sampai: 0 };
  }
}

function tulisGagal(h: HitunganGagal): void {
  localStorage.setItem(KUNCI_GAGAL, JSON.stringify(h));
  localStorage.setItem(KUNCI_KUNCI, String(h.sampai));
}

function bersihkanGagal(): void {
  localStorage.removeItem(KUNCI_GAGAL);
  localStorage.removeItem(KUNCI_KUNCI);
}

function sisaKunci(): number {
  const h = bacaGagal();
  const sisa = h.sampai - Date.now();
  return sisa > 0 ? sisa : 0;
}

function metadataUser(user: DbUser): AuthUser {
  return {
    id: Number(user.id),
    name: user.name,
    username: user.username,
    role: user.role,
  };
}

export async function jumlahUser(): Promise<number> {
  return db.users.count();
}

export async function buatAdminPertama(input: {
  username: string;
  name: string;
  password: string;
}): Promise<AuthUser> {
  const username = input.username.trim().toLowerCase();
  const name = input.name.trim();
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    throw new Error('Username 3–32 karakter, hanya huruf kecil, angka, titik, garis bawah, atau strip.');
  }
  if (!name) throw new Error('Nama admin wajib diisi.');
  const salah = validasiPassword(input.password);
  if (salah) throw new Error(salah);

  const hasil = await hashPassword(input.password);
  const created = await db.transaction('rw', db.users, async () => {
    if ((await db.users.count()) > 0) throw new Error('Akun admin sudah dibuat. Silakan masuk.');
    const id = await db.users.add({
      username,
      name,
      role: 'superadmin',
      is_active: true,
      password_hash: hasil.hash,
      password_salt: hasil.salt,
      password_iterations: hasil.iterations,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    const user = await db.users.get(id);
    if (!user) throw new Error('Gagal membuat akun admin.');
    return user;
  });
  bersihkanGagal();
  return metadataUser(created);
}

export async function loginLokal(username: string, password: string): Promise<AuthUser> {
  const sisa = sisaKunci();
  if (sisa > 0) {
    const detik = Math.ceil(sisa / 1000);
    throw new Error(`Terlalu banyak percobaan gagal. Coba lagi dalam ${detik} detik.`);
  }

  const nama = username.trim().toLowerCase();
  const user = await db.users.where('username').equals(nama).first();

  if (!user) {
    // Samakan biaya komputasi agar username tidak bisa ditebak dari waktu respons.
    await hashDummy(password);
    catatGagal();
    throw new Error('Username atau password salah.');
  }
  if (!user.is_active) {
    throw new Error('Akun dinonaktifkan.');
  }
  const cocok = await cocokPassword(password, user);
  if (!cocok) {
    catatGagal();
    throw new Error('Username atau password salah.');
  }
  bersihkanGagal();
  return metadataUser(user);
}

function catatGagal(): void {
  const lama = bacaGagal();
  const jumlah = lama.jumlah + 1;
  if (jumlah >= MAKS_GAGAL) {
    tulisGagal({ jumlah: 0, sampai: Date.now() + LAMA_KUNCI_MS });
  } else {
    tulisGagal({ jumlah, sampai: 0 });
  }
}

export async function gantiPasswordSendiri(
  userId: number,
  passwordLama: string,
  passwordBaru: string,
): Promise<void> {
  const salah = validasiPassword(passwordBaru);
  if (salah) throw new Error(salah);
  if (passwordBaru === passwordLama) throw new Error('Password baru harus berbeda dari password lama.');

  const user = await db.users.get(userId);
  if (!user || !user.is_active) throw new Error('Akun tidak ditemukan.');
  const cocok = await cocokPassword(passwordLama, user);
  if (!cocok) throw new Error('Password lama salah.');

  const hasil = await hashPassword(passwordBaru);
  await db.users.update(userId, {
    password_hash: hasil.hash,
    password_salt: hasil.salt,
    password_iterations: hasil.iterations,
    updated_at: new Date().toISOString(),
  });
}

export async function userAktifDariId(userId: number): Promise<AuthUser | null> {
  const user = await db.users.get(userId);
  if (!user || !user.is_active) return null;
  return metadataUser(user);
}
