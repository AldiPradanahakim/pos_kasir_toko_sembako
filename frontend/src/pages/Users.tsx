import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { Alert, Button, Card, Input, InputPassword, Kosong, Label, Modal, Select } from '../components/ui';
import { useAuth } from '../store';
import type { UserRow } from '../types';

export default function Users() {
  const saya = useAuth((s) => s.user);

  const [rows, setRows] = useState<UserRow[]>([]);
  const [cari, setCari] = useState('');
  const [error, setError] = useState('');
  const [buka, setBuka] = useState(false);
  const [edit, setEdit] = useState<UserRow | null>(null);
  const [loading, setLoading] = useState(false);

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  /** Hanya dipakai saat mengubah akun sendiri: server mewajibkan konfirmasi password lama. */
  const [passwordLama, setPasswordLama] = useState('');
  const [role, setRole] = useState<'kasir' | 'superadmin'>('kasir');
  const [aktif, setAktif] = useState(true);

  const muat = useCallback(async () => {
    setError('');
    try {
      const data = await api.get<UserRow[] | { data: UserRow[] }>('/users');
      setRows(Array.isArray(data) ? data : (data.data ?? []));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat pengguna');
    }
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  const kata = cari.trim().toLowerCase();
  const tampil = kata
    ? rows.filter((u) =>
        [u.name, u.username, u.role === 'superadmin' ? 'superadmin' : 'kasir'].some((t) =>
          t.toLowerCase().includes(kata),
        ),
      )
    : rows;

  /** Mengubah akun sendiri: server menuntut "password lama" bila password ikut diganti. */
  const ubahSandiSendiri = !!edit && edit.id === saya?.id;

  function bukaTambah() {
    setEdit(null);
    setName('');
    setUsername('');
    setPassword('');
    setPasswordLama('');
    setRole('kasir');
    setAktif(true);
    setError('');
    setBuka(true);
  }

  function bukaEdit(row: UserRow) {
    setEdit(row);
    setName(row.name);
    setUsername(row.username);
    setPassword('');
    setPasswordLama('');
    setRole(row.role);
    setAktif(row.is_active);
    setError('');
    setBuka(true);
  }

  async function simpan(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!name.trim() || !username.trim()) {
      setError('Nama dan username wajib diisi.');
      return;
    }
    if (!edit && password.length < 6) {
      setError('Password minimal 6 karakter.');
      return;
    }
    // master.js:477: mengganti password sendiri wajib menyebut password lama. Divalidasi di
    // sini supaya pesannya muncul sebelum request, bukan sebagai 422 dari server.
    if (ubahSandiSendiri && password && !passwordLama) {
      setError('Password lama wajib diisi untuk mengganti password sendiri.');
      return;
    }
    setLoading(true);
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        username: username.trim(),
        role,
        is_active: aktif,
      };
      if (password) {
        payload.password = password;
        if (ubahSandiSendiri) payload.password_lama = passwordLama;
      }
      if (edit) await api.put(`/users/${edit.id}`, payload);
      else await api.post('/users', payload);
      await muat();
      setBuka(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengguna');
    } finally {
      setLoading(false);
    }
  }

  async function hapus(row: UserRow) {
    if (!window.confirm(`Hapus pengguna "${row.name}"?`)) return;
    setError('');
    try {
      await api.del(`/users/${row.id}`);
      await muat();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menghapus pengguna');
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-teal-700">Sistem</p>
          <h1 className="text-xl font-semibold leading-7 tracking-[-0.01em] text-slate-900 sm:text-2xl">Pengguna</h1>
          <p className="mt-1 max-w-2xl text-sm leading-5 text-slate-600">Kelola akun kasir dan superadmin.</p>
        </div>
        <Button onClick={bukaTambah}>+ Tambah Pengguna</Button>
      </div>

      {error && <Alert>{error}</Alert>}

      <Card
        padat
        title={
          <span className="flex items-center gap-2">
            <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
            Daftar Pengguna
            <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600">
              {tampil.length}
            </span>
          </span>
        }
      >
        <div className="border-b border-slate-100 px-3 py-2.5">
          <Input
            type="search"
            value={cari}
            onChange={(e) => setCari(e.target.value)}
            placeholder="Nama atau username…"
            aria-label="Cari pengguna"
            className="max-w-sm py-1.5 text-xs sm:text-sm"
          />
        </div>

        {/* Di HP dibaca sebagai kartu; tabelnya hanya muncul dari md ke atas. */}
        <ul className="space-y-1.5 p-2.5 md:hidden">
          {tampil.map((u) => (
            <li
              key={u.id}
              className={`min-w-0 rounded-lg border border-slate-200 border-l-[3px] bg-white p-2.5 ${
                u.is_active ? 'border-l-teal-700/70' : 'border-l-slate-300'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words font-medium">
                  {u.name}
                  {u.id === saya?.id && <span className="ml-2 text-xs text-slate-500">(Anda)</span>}
                </span>
                <span
                  className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium ${
                    u.is_active
                      ? 'border-teal-200 bg-teal-50 text-teal-800'
                      : 'border-slate-200 bg-slate-100 text-slate-600'
                  }`}
                >
                  {u.is_active ? 'Aktif' : 'Nonaktif'}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {u.username} · {u.role === 'superadmin' ? 'Superadmin' : 'Kasir'}
              </p>
              <div className="mt-2 flex justify-end gap-2">
                <Button variant="ghost" onClick={() => bukaEdit(u)}>
                  Ubah
                </Button>
                <Button
                  variant="ghost"
                  className="text-red-700 hover:bg-red-50 hover:text-red-800"
                  onClick={() => hapus(u)}
                  disabled={u.id === saya?.id}
                  title={u.id === saya?.id ? 'Tidak dapat menghapus akun sendiri' : ''}
                >
                  Hapus
                </Button>
              </div>
            </li>
          ))}
        </ul>

        <div className="tabel-scroll hidden md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-600">
                <th className="px-3 py-2 font-semibold">Nama</th>
                <th className="px-3 py-2 font-semibold">Username</th>
                <th className="px-3 py-2 font-semibold">Role</th>
                <th className="px-3 py-2 font-semibold">Status</th>
                <th className="px-3 py-2 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {tampil.map((u) => (
                <tr key={u.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                  <td className="min-w-0 break-words px-3 py-2 font-medium text-slate-800">
                    {u.name}
                    {u.id === saya?.id && <span className="ml-2 text-[11px] text-slate-500">(Anda)</span>}
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-600">{u.username}</td>
                  <td className="px-3 py-2 text-xs text-slate-600">{u.role === 'superadmin' ? 'Superadmin' : 'Kasir'}</td>
                  <td className="px-3 py-2">
                    <span
                      className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
                        u.is_active
                          ? 'border-teal-200 bg-teal-50 text-teal-800'
                          : 'border-slate-200 bg-slate-100 text-slate-600'
                      }`}
                    >
                      {u.is_active ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <Button variant="ghost" onClick={() => bukaEdit(u)}>
                      Ubah
                    </Button>
                    <Button
                      variant="ghost"
                      className="text-red-700 hover:bg-red-50 hover:text-red-800"
                      onClick={() => hapus(u)}
                      disabled={u.id === saya?.id}
                      title={u.id === saya?.id ? 'Tidak dapat menghapus akun sendiri' : ''}
                    >
                      Hapus
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <Kosong>Belum ada pengguna.</Kosong>}
        {!!rows.length && !tampil.length && (
          <Kosong>Tidak ada pengguna yang cocok dengan pencarian "{cari.trim()}".</Kosong>
        )}
      </Card>

      <Modal open={buka} title={edit ? `Ubah Pengguna: ${edit.name}` : 'Tambah Pengguna'} onClose={() => setBuka(false)}>
        <form onSubmit={simpan} className="space-y-3">
          <div>
            <Label>Nama lengkap</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
          </div>
          <div>
            <Label>Username</Label>
            <Input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
            />
          </div>
          <div>
            <Label>{edit ? 'Password baru (kosongkan bila tidak diganti)' : 'Password'}</Label>
            <InputPassword
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required={!edit}
              autoComplete="new-password"
            />
          </div>
          {ubahSandiSendiri && !!password && (
            <div>
              <Label>Password lama</Label>
              <InputPassword
                value={passwordLama}
                onChange={(e) => setPasswordLama(e.target.value)}
                autoComplete="current-password"
              />
              <p className="mt-1 text-xs text-slate-600">
                Wajib diisi karena Anda mengganti password akun sendiri.
              </p>
            </div>
          )}
          <div>
            <Label>Role</Label>
            <Select value={role} onChange={(e) => setRole(e.target.value as 'kasir' | 'superadmin')}>
              <option value="kasir">Kasir</option>
              <option value="superadmin">Superadmin</option>
            </Select>
          </div>
          {/* Baris checkbox setinggi 44px supaya nyaman dipencet di HP. */}
          <label className="flex min-h-sentuh cursor-pointer items-center gap-2.5 text-sm text-slate-700">
            <input
              type="checkbox"
              className="centang"
              checked={aktif}
              onChange={(e) => setAktif(e.target.checked)}
            />
            <span>{aktif ? 'Aktif' : 'Nonaktif'}</span>
          </label>

          {error && <Alert>{error}</Alert>}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setBuka(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? 'Menyimpan…' : 'Simpan'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
