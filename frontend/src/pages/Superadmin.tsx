import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Input,
  InputPassword,
  Kosong,
  Label,
  Modal,
  PageHeader,
  Select,
} from '../components/ui';
import { db } from '../db';
import { hapusPengguna, kePengguna, tambahPengguna, ubahPengguna } from '../lib/usersLocal';
import { useAuth } from '../store';
import type { Role, UserRow } from '../types';

export default function Superadmin() {
  const saya = useAuth((s) => s.user);
  const muatUlangUser = useAuth((s) => s.muatUlangUser);

  const rows =
    useLiveQuery(async () => {
      const semua = await db.users.toArray();
      return semua
        .map(kePengguna)
        .sort((a, b) => {
          if (a.role !== b.role) return a.role === 'superadmin' ? -1 : 1;
          return a.name.localeCompare(b.name, 'id');
        });
    }, [], [] as UserRow[]) ?? [];

  const [cari, setCari] = useState('');
  const [error, setError] = useState('');
  const [buka, setBuka] = useState(false);
  const [edit, setEdit] = useState<UserRow | null>(null);
  const [loading, setLoading] = useState(false);

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [passwordLama, setPasswordLama] = useState('');
  const [role, setRole] = useState<Role>('kasir');
  const [aktif, setAktif] = useState(true);

  const kata = cari.trim().toLowerCase();
  const tampil = kata
    ? rows.filter((u) =>
        [u.name, u.username, u.role === 'superadmin' ? 'superadmin' : 'kasir'].some((t) =>
          t.toLowerCase().includes(kata),
        ),
      )
    : rows;

  const akunSendiri = !!edit && edit.id === saya?.id;
  const ubahPasswordSendiri = akunSendiri && !!password;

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
    if (!edit && !password) {
      setError('Password wajib diisi untuk akun baru.');
      return;
    }
    setLoading(true);
    try {
      if (edit) {
        await ubahPengguna(
          edit.id,
          {
            name: name.trim(),
            username: username.trim(),
            role,
            is_active: aktif,
            password: password || undefined,
            passwordLama: ubahPasswordSendiri ? passwordLama : undefined,
          },
          saya?.id ?? -1,
        );
        if (akunSendiri) await muatUlangUser();
      } else {
        await tambahPengguna({
          name: name.trim(),
          username: username.trim(),
          password,
          role,
          is_active: aktif,
        });
      }
      setBuka(false);
      setPassword('');
      setPasswordLama('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengguna.');
    } finally {
      setLoading(false);
    }
  }

  async function hapus(row: UserRow) {
    if (!window.confirm(`Hapus pengguna "${row.name}"?`)) return;
    setError('');
    try {
      await hapusPengguna(row.id, saya?.id ?? -1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus pengguna.');
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-3.5">
      <PageHeader
        eyebrow="Superadmin"
        title="Pengguna"
        description="Kelola akun Superadmin dan Kasir yang terdaftar di perangkat ini."
        actions={<Button onClick={bukaTambah}>Tambah Pengguna</Button>}
      />

      {error && <Alert>{error}</Alert>}

      <Card title={`Akun Pengguna (${tampil.length})`}>
        <div className="mb-3">
          <Input
            type="search"
            value={cari}
            onChange={(e) => setCari(e.target.value)}
            placeholder="Cari nama atau username…"
            aria-label="Cari pengguna"
            className="py-1.5"
          />
        </div>

        <ul className="space-y-2 md:hidden">
          {tampil.map((u) => (
            <li key={u.id} className="min-w-0 rounded-md border border-slate-200 bg-white p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold leading-5 text-slate-800">
                    {u.name}
                    {u.id === saya?.id && <span className="ml-1.5 text-xs font-normal text-slate-500">(Anda)</span>}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-500">{u.username}</p>
                </div>
                <Badge tone={u.is_active ? 'hijau' : 'netral'}>{u.is_active ? 'Aktif' : 'Nonaktif'}</Badge>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                <Badge tone={u.role === 'superadmin' ? 'hijau' : 'netral'}>
                  {u.role === 'superadmin' ? 'Superadmin' : 'Kasir'}
                </Badge>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" ukuran="sm" onClick={() => bukaEdit(u)}>
                    Ubah
                  </Button>
                  <Button
                    variant="ghost"
                    ukuran="sm"
                    className="text-red-700 hover:bg-red-50 hover:text-red-800"
                    onClick={() => void hapus(u)}
                    disabled={u.id === saya?.id}
                    title={u.id === saya?.id ? 'Tidak dapat menghapus akun sendiri' : ''}
                  >
                    Hapus
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>

        <div className="tabel-scroll hidden md:block">
          <table className="tabel-rapat w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-2 pr-3">Nama</th>
                <th className="py-2 pr-3">Username</th>
                <th className="py-2 pr-3">Role</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {tampil.map((u) => (
                <tr key={u.id} className="border-b border-slate-100 last:border-0">
                  <td className="min-w-0 break-words py-2 pr-3 font-medium text-slate-800">
                    {u.name}
                    {u.id === saya?.id && <span className="ml-1.5 text-xs font-normal text-slate-500">(Anda)</span>}
                  </td>
                  <td className="py-2 pr-3 text-slate-600">{u.username}</td>
                  <td className="py-2 pr-3">
                    <Badge tone={u.role === 'superadmin' ? 'hijau' : 'netral'}>
                      {u.role === 'superadmin' ? 'Superadmin' : 'Kasir'}
                    </Badge>
                  </td>
                  <td className="py-2 pr-3">
                    <Badge tone={u.is_active ? 'hijau' : 'netral'}>{u.is_active ? 'Aktif' : 'Nonaktif'}</Badge>
                  </td>
                  <td className="whitespace-nowrap py-1.5 text-right">
                    <Button variant="ghost" ukuran="sm" onClick={() => bukaEdit(u)}>
                      Ubah
                    </Button>
                    <Button
                      variant="ghost"
                      ukuran="sm"
                      className="text-red-700 hover:bg-red-50 hover:text-red-800"
                      onClick={() => void hapus(u)}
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
            <p className="mt-1 text-xs leading-4 text-slate-600">Minimal 10 karakter, mengandung huruf dan angka.</p>
          </div>
          {ubahPasswordSendiri && (
            <div>
              <Label>Password lama</Label>
              <InputPassword
                value={passwordLama}
                onChange={(e) => setPasswordLama(e.target.value)}
                autoComplete="current-password"
                required
              />
              <p className="mt-1 text-xs leading-4 text-slate-600">
                Wajib diisi karena Anda mengganti password akun sendiri.
              </p>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Role</Label>
              <Select value={role} onChange={(e) => setRole(e.target.value as Role)} disabled={akunSendiri}>
                <option value="kasir">Kasir</option>
                <option value="superadmin">Superadmin</option>
              </Select>
              {akunSendiri && <p className="mt-1 text-xs leading-4 text-slate-600">Role akun sendiri tidak dapat diubah.</p>}
            </div>
            <div>
              <Label>Status akun</Label>
              <label className="flex min-h-sentuh cursor-pointer items-center gap-2.5 rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-700">
                <input
                  type="checkbox"
                  className="centang"
                  checked={aktif}
                  disabled={akunSendiri}
                  onChange={(e) => setAktif(e.target.checked)}
                />
                <span>{aktif ? 'Aktif' : 'Nonaktif'}</span>
              </label>
            </div>
          </div>

          {error && <Alert>{error}</Alert>}

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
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
