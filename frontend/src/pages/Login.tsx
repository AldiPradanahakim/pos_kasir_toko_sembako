import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Input, InputPassword, Label } from '../components/ui';
import { db } from '../db';
import { halamanAwal } from '../lib/beranda';
import { buatAdminPertama } from '../lib/authLocal';
import { validasiPassword } from '../lib/security';
import { useAuth } from '../store';

export default function Login() {
  const masuk = useAuth((s) => s.masuk);
  const navigate = useNavigate();
  const jumlahUser = useLiveQuery(() => db.users.count(), [], undefined as number | undefined);

  const [username, setUsername] = useState('');
  const [nama, setNama] = useState('');
  const [password, setPassword] = useState('');
  const [konfirmasi, setKonfirmasi] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const modeAwal = jumlahUser === 0;

  async function kirim(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (modeAwal) {
        if (password !== konfirmasi) {
          setError('Konfirmasi password tidak sama.');
          return;
        }
        const salah = validasiPassword(password);
        if (salah) {
          setError(salah);
          return;
        }
        await buatAdminPertama({ username: username.trim(), name: nama.trim(), password });
        await masuk(username.trim(), password);
        navigate(halamanAwal(useAuth.getState().user), { replace: true });
      } else {
        await masuk(username.trim(), password);
        navigate(halamanAwal(useAuth.getState().user), { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk');
    } finally {
      setLoading(false);
    }
  }

  if (jumlahUser === undefined) {
    return <p className="p-8 text-center text-sm text-slate-600">Menyiapkan database lokal…</p>;
  }

  return (
    <div
      className="flex justify-center overflow-y-auto bg-paper px-4 py-5"
      style={{ height: 'var(--vv-height, 100dvh)' }}
    >
      <div className="my-auto w-full max-w-[400px]">
        <div className="mb-4 flex items-center gap-3">
          <img src="/logo-toko-hakim.svg" alt="Logo Toko Hakim" className="h-12 w-12 shrink-0 object-contain" />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-teal-700">POS Grosir Sembako</p>
            <h1 className="text-2xl font-bold leading-7 tracking-[-0.01em] text-teal-800">Toko Hakim</h1>
          </div>
        </div>

        <form
          onSubmit={kirim}
          className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
        >
          <div className="mb-4 border-b border-slate-100 pb-3">
            <h2 className="text-base font-semibold text-slate-900">
              {modeAwal ? 'Buat akun Superadmin' : 'Masuk ke aplikasi'}
            </h2>
            <p className="mt-0.5 text-sm leading-5 text-slate-600">
              {modeAwal
                ? 'Pertama kali dipakai di perangkat ini. Akun Superadmin lokal akan dibuat.'
                : 'Masukkan akun yang terdaftar di perangkat ini.'}
            </p>
          </div>

          {modeAwal && (
            <div className="mb-3">
              <Label>Nama admin</Label>
              <Input
                value={nama}
                onChange={(e) => setNama(e.target.value)}
                autoComplete="name"
                required
                autoFocus
              />
            </div>
          )}

          <div className="mb-3">
            <Label>Username</Label>
            <Input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoFocus={!modeAwal}
              required
              placeholder={modeAwal ? 'admin' : ''}
            />
          </div>

          <div className="mb-3">
            <Label>Password</Label>
            <InputPassword
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={modeAwal ? 'new-password' : 'current-password'}
              required
            />
            {modeAwal && (
              <p className="mt-1 text-xs leading-4 text-slate-500">
                Minimal 10 karakter, mengandung huruf dan angka. Tidak ada password bawaan.
              </p>
            )}
          </div>

          {modeAwal && (
            <div className="mb-3">
              <Label>Ulangi password</Label>
              <InputPassword
                value={konfirmasi}
                onChange={(e) => setKonfirmasi(e.target.value)}
                autoComplete="new-password"
                required
              />
            </div>
          )}

          {error && (
            <div className="mb-3">
              <Alert>{error}</Alert>
            </div>
          )}

          <Button type="submit" ukuran="lg" disabled={loading} className="w-full">
            {loading ? 'Memproses…' : modeAwal ? 'Buat Akun Superadmin & Masuk' : 'Masuk'}
          </Button>

          <p className="mt-3 text-center text-xs leading-4 text-slate-600">
            Data tersimpan hanya di perangkat ini.
          </p>
        </form>

        <p className="mt-3 text-center text-[11px] text-slate-500">Toko Hakim POS · Mode lokal</p>
      </div>
    </div>
  );
}
