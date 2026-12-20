import { useState } from 'react';
import { api } from '../api';
import { Alert, Button, InputPassword, Label } from '../components/ui';
import { useAuth } from '../store';

/**
 * Layar yang muncul saat password akun masih password bawaan, atau baru direset superadmin.
 *
 * Password yang dipakai untuk masuk TIDAK salah — server hanya menolak semua endpoint lain
 * sampai passwordnya diganti. Karena itu teksnya menjelaskan hal itu, dan kolom pertama
 * memakai istilah "Password saat ini" (password yang baru saja diketik di halaman login).
 *
 * Salah ketik di kolom ini TIDAK mengeluarkan pengguna: permintaan dikirim sebagai `putSilent`
 * dan server menjawab 422, sehingga pesannya tampil di layar ini, bukan melempar ke /login.
 */
export default function GantiPasswordWajib() {
  const user = useAuth((s) => s.user);
  const muatUlangUser = useAuth((s) => s.muatUlangUser);
  const keluar = useAuth((s) => s.keluar);
  const [lama, setLama] = useState('');
  const [baru, setBaru] = useState('');
  const [ulangi, setUlangi] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function kirim(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (baru !== ulangi) {
      setError('Password baru dan ulangannya tidak sama.');
      return;
    }
    setLoading(true);
    try {
      await api.putSilent(`/users/${user?.id}`, { password: baru, password_lama: lama });
      await muatUlangUser();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengganti password');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-dvh justify-center overflow-y-auto bg-paper p-3">
      <form
        onSubmit={kirim}
        className="my-auto w-full max-w-sm rounded-xl border border-slate-200 border-t-4 border-t-teal-700 bg-white p-4 sm:p-5"
      >
        <div className="mb-3 flex items-center gap-3">
          <img
            src="/logo-toko-hakim.svg"
            alt="Logo Toko Hakim"
            className="h-10 w-10 shrink-0 object-contain"
          />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-teal-700">Toko Hakim</p>
            <h1 className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900">Buat Password Baru</h1>
          </div>
        </div>
        <p className="mb-3 mt-1 text-xs leading-5 text-slate-600">
          Akun <strong className="text-slate-800">{user?.username}</strong> masih memakai password bawaan atau
          hasil reset superadmin. Ganti password dulu sebelum aplikasi bisa dipakai.
        </p>
        <div className="mb-3 rounded-md border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-700">
          <p className="font-semibold text-slate-800">Aturan password baru</p>
          <ul className="mt-1 list-inside list-disc space-y-0.5 text-[11px] text-slate-600">
            <li>minimal 10 karakter</li>
            <li>berisi huruf dan angka</li>
            <li>tidak sama dengan username</li>
          </ul>
        </div>

        <div className="mb-2.5">
          <Label>Password saat ini</Label>
          <InputPassword
            value={lama}
            onChange={(e) => setLama(e.target.value)}
            autoComplete="current-password"
            required
          />
        </div>
        <div className="mb-2.5">
          <Label>Password baru</Label>
          <InputPassword
            value={baru}
            onChange={(e) => setBaru(e.target.value)}
            autoComplete="new-password"
            required
          />
        </div>
        <div className="mb-3">
          <Label>Ulangi password baru</Label>
          <InputPassword
            value={ulangi}
            onChange={(e) => setUlangi(e.target.value)}
            autoComplete="new-password"
            required
          />
        </div>

        {error && (
          <div className="mb-3">
            <Alert>{error}</Alert>
          </div>
        )}

        <Button type="submit" ukuran="lg" disabled={loading} className="w-full">
          {loading ? 'Menyimpan…' : 'Simpan Password'}
        </Button>
        <Button type="button" variant="ghost" ukuran="lg" className="mt-2 w-full" onClick={() => void keluar()}>
          Keluar
        </Button>
      </form>
    </div>
  );
}
