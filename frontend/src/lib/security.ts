/**
 * Keamanan lokal Toko Hakim:
 * - password admin di-hash PBKDF2-SHA256 (210.000 iterasi, salt acak 16 byte)
 * - backup dienkripsi AES-256-GCM dengan kunci turunan PBKDF2 dari password backup
 * - tidak ada password, kunci, atau token yang disimpan dalam bentuk asli
 */

const ITERASI_PASSWORD = 210_000;
const ITERASI_BACKUP = 210_000;
const PANJANG_SALT = 16;
const PANJANG_IV = 12;
const FORMAT_BACKUP = 'pos-hakim-backup';
const VERSI_BACKUP = 1;

const encoder = new TextEncoder();

export function keBase64(data: ArrayBuffer | Uint8Array): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  let biner = '';
  for (let i = 0; i < bytes.length; i++) biner += String.fromCharCode(bytes[i]);
  return btoa(biner);
}

export function dariBase64(teks: string): Uint8Array {
  const biner = atob(teks);
  const out = new Uint8Array(biner.length);
  for (let i = 0; i < biner.length; i++) out[i] = biner.charCodeAt(i);
  return out;
}

export function acak(bytes = 32): Uint8Array {
  const out = new Uint8Array(bytes);
  crypto.getRandomValues(out);
  return out;
}

export function tokenAcak(): string {
  return keBase64(acak(32));
}

function samaWaktu(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let hasil = 0;
  for (let i = 0; i < a.length; i++) hasil |= a[i] ^ b[i];
  return hasil === 0;
}

async function kunciDariPassword(
  password: string,
  salt: Uint8Array,
  iterasi: number,
): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: iterasi, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export function validasiPassword(password: string): string | null {
  if (password.length < 10) return 'Password minimal 10 karakter.';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return 'Password harus mengandung huruf dan angka.';
  }
  return null;
}

export async function hashPassword(
  password: string,
  iterasi = ITERASI_PASSWORD,
): Promise<{ hash: string; salt: string; iterations: number }> {
  const salt = acak(PANJANG_SALT);
  const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: iterasi, hash: 'SHA-256' },
    keyMaterial,
    256,
  );
  return {
    hash: keBase64(bits),
    salt: keBase64(salt),
    iterations: iterasi,
  };
}

export async function cocokPassword(
  password: string,
  tersimpan: { password_hash: string; password_salt: string; password_iterations: number },
): Promise<boolean> {
  const salt = dariBase64(tersimpan.password_salt);
  const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: tersimpan.password_iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  return samaWaktu(new Uint8Array(bits), dariBase64(tersimpan.password_hash));
}

/** Hash dummy untuk menyamakan waktu respons saat username tidak ditemukan. */
export async function hashDummy(password: string): Promise<void> {
  await hashPassword(password, ITERASI_PASSWORD);
}

export interface AmplopBackup {
  format: typeof FORMAT_BACKUP;
  version: number;
  created_at: string;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

export async function enkripsiBackup(data: unknown, password: string): Promise<string> {
  const salt = acak(PANJANG_SALT);
  const iv = acak(PANJANG_IV);
  const key = await kunciDariPassword(password, salt, ITERASI_BACKUP);
  const plaintext = encoder.encode(JSON.stringify(data));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, tagLength: 128 },
    key,
    plaintext,
  );
  const amplop: AmplopBackup = {
    format: FORMAT_BACKUP,
    version: VERSI_BACKUP,
    created_at: new Date().toISOString(),
    kdf: 'PBKDF2-SHA256',
    iterations: ITERASI_BACKUP,
    salt: keBase64(salt),
    iv: keBase64(iv),
    ciphertext: keBase64(cipher),
  };
  return JSON.stringify(amplop);
}

export async function dekripsiBackup(teks: string, password: string): Promise<unknown> {
  let amplop: Partial<AmplopBackup>;
  try {
    amplop = JSON.parse(teks) as Partial<AmplopBackup>;
  } catch {
    throw new Error('Berkas backup tidak dikenali.');
  }
  if (amplop.format !== FORMAT_BACKUP || amplop.version !== VERSI_BACKUP) {
    throw new Error('Format atau versi backup tidak didukung.');
  }
  if (!amplop.salt || !amplop.iv || !amplop.ciphertext || !amplop.iterations) {
    throw new Error('Berkas backup rusak atau tidak lengkap.');
  }
  try {
    const salt = dariBase64(amplop.salt);
    const iv = dariBase64(amplop.iv);
    const key = await kunciDariPassword(password, salt, Number(amplop.iterations));
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource, tagLength: 128 },
      key,
      dariBase64(amplop.ciphertext) as BufferSource,
    );
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new Error('Password backup salah atau berkas sudah diubah.');
  }
}
