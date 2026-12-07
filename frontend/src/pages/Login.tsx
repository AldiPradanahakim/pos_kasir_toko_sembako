import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { alamatServer, simpanAlamatServer } from '../api';
import { Alert, Button, Input, InputPassword, Label } from '../components/ui';
import { halamanAwal } from '../lib/beranda';
import { diAplikasiNative } from '../lib/native';
import { useAuth } from '../store';
import { pullSync } from '../sync';

export default function Login() {
  const masuk = useAuth((s) => s.masuk);
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  /** Default tidak dicentang: perangkat toko bisa dipakai bergantian antar kasir. */
  const [ingat, setIngat] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  /**
   * Hanya di APK: alamat server tidak bisa ditebak dari aset yang dibungkus, jadi kasir
   * mengetiknya sekali (https://pos.tokohakim.id atau http://192.168.1.10:3000).
   */
  const [server, setServer] = useState(alamatServer());
  const native = diAplikasiNative();

  async function kirim(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (native) {
      const alamat = server.trim().replace(/\/+$/, '');
      if (!/^https?:\/\/[^/]+/i.test(alamat)) {
        setError('Alamat server harus diawali http:// atau https://, contoh https://pos.tokohakim.id');
        return;
      }
      simpanAlamatServer(alamat);
    }
    setLoading(true);
    try {
      await masuk(username.trim(), password, ingat);
      // Akun yang wajib ganti password ditolak semua endpoint (403); jangan menarik master
      // data dulu. Layar ganti password yang muncul, lalu sinkronisasi berjalan sesudahnya.
      if (!useAuth.getState().user?.must_change_password) {
        // Perangkat baru: tarik master data segera, jangan tunggu siklus 30 detik.
        void pullSync();
      }
      navigate(halamanAwal(useAuth.getState().user), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk');
    } finally {
      setLoading(false);
    }
  }

  // dvh (bukan vh) supaya saat keyboard HP terbuka kartu tetap terlihat & bisa digeser.
  return (
    <div className="flex min-h-dvh justify-center overflow-y-auto bg-slate-100 p-4">
      <form
        onSubmit={kirim}
        className="my-auto w-full max-w-sm rounded-lg border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
      >
        <h1 className="text-xl font-bold text-teal-800">Toko Hakim</h1>
        <p className="mb-5 text-sm text-slate-500">Masuk ke aplikasi kasir</p>

        {native && (
          <div className="mb-3">
            <Label>Alamat server</Label>
            <Input
              value={server}
              onChange={(e) => setServer(e.target.value)}
              placeholder="https://pos.tokohakim.id"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="py-3"
            />
            <p className="mt-1 text-xs text-slate-500">
              Alamat server toko. Cukup diisi sekali di perangkat ini.
            </p>
          </div>
        )}

        <div className="mb-3">
          <Label>Username</Label>
          <Input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            // Keyboard HP mengapitalkan huruf pertama secara otomatis; "Superadmin" tidak
            // sama dengan akun "superadmin". Server sudah tidak peka besar/kecil, dan kolom
            // ini juga dimatikan kapitalisasinya supaya yang diketik sesuai yang terlihat.
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
            required
            className="py-3"
          />
        </div>
        <div className="mb-3">
          <Label>Password</Label>
          <InputPassword
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
            className="py-3"
          />
        </div>

        <label className="mb-1 flex min-h-sentuh cursor-pointer items-center gap-3 text-sm">
          <input
            type="checkbox"
            className="h-5 w-5 shrink-0"
            checked={ingat}
            onChange={(e) => setIngat(e.target.checked)}
          />
          Ingat saya di perangkat ini
        </label>
        <p className="mb-4 text-xs text-slate-500">
          Tanpa centang ini, password harus diketik ulang setiap aplikasi dibuka — lebih aman bila
          perangkat dipakai bergantian.
        </p>

        {error && (
          <div className="mb-3">
            <Alert>{error}</Alert>
          </div>
        )}

        <Button type="submit" ukuran="lg" disabled={loading} className="w-full">
          {loading ? 'Memproses…' : 'Masuk'}
        </Button>
      </form>
    </div>
  );
}
