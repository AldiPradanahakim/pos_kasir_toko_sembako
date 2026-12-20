import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { alamatServer, api, simpanAlamatServer } from '../api';
import {
  Alert,
  Badge,
  Button,
  Card,
  Input,
  InputPassword,
  Label,
  PageHeader,
  Stat,
  Textarea,
} from '../components/ui';
import { resetDataLokal } from '../bootstrap';
import { bacaSettings, db } from '../db';
import { gantiPasswordSendiri } from '../lib/authLocal';
import { buatPaketBackup, pulihkanPaketBackup } from '../lib/backup';
import { simpanTeks } from '../lib/berkas';
import { diAplikasiNative } from '../lib/native';
import { dekripsiBackup, enkripsiBackup, validasiPassword } from '../lib/security';
import { useAuth } from '../store';

export default function Pengaturan() {
  const user = useAuth((s) => s.user);
  const keluar = useAuth((s) => s.keluar);
  const setting = useLiveQuery(() => bacaSettings(), []);
  const jmlKategori = useLiveQuery(() => db.categories.count(), [], 0);
  const jmlSatuan = useLiveQuery(() => db.units.count(), [], 0);
  const jmlProduk = useLiveQuery(() => db.products.count(), [], 0);
  const jmlStok = useLiveQuery(() => db.cachedStock.count(), [], 0);
  const jmlUser = useLiveQuery(() => db.users.count(), [], 0);
  const jmlTransaksi = useLiveQuery(() => db.sales.count(), [], 0);

  const native = diAplikasiNative();
  const [tokoNama, setTokoNama] = useState('');
  const [alamat, setAlamat] = useState('');
  const [telepon, setTelepon] = useState('');
  const [error, setError] = useState('');
  const [sukses, setSukses] = useState('');
  const [loading, setLoading] = useState(false);

  const [serverAi, setServerAi] = useState(() => alamatServer());
  const [errorServerAi, setErrorServerAi] = useState('');
  const [suksesServerAi, setSuksesServerAi] = useState('');

  const [lama, setLama] = useState('');
  const [baru, setBaru] = useState('');
  const [ulang, setUlang] = useState('');
  const [errorPw, setErrorPw] = useState('');
  const [suksesPw, setSuksesPw] = useState('');
  const [loadingPw, setLoadingPw] = useState(false);

  const [pwBackup, setPwBackup] = useState('');
  const [pwBackup2, setPwBackup2] = useState('');
  const [backupTeks, setBackupTeks] = useState('');
  const [errorBackup, setErrorBackup] = useState('');
  const [suksesBackup, setSuksesBackup] = useState('');
  const [loadingBackup, setLoadingBackup] = useState(false);

  const [teksPulih, setTeksPulih] = useState('');
  const [pwPulih, setPwPulih] = useState('');
  const [errorPulih, setErrorPulih] = useState('');
  const [suksesPulih, setSuksesPulih] = useState('');
  const [loadingPulih, setLoadingPulih] = useState(false);
  const [errorReset, setErrorReset] = useState('');
  const [loadingReset, setLoadingReset] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTokoNama(setting?.toko_nama ?? '');
    setAlamat(setting?.alamat ?? '');
    setTelepon(setting?.telepon ?? '');
  }, [setting?.toko_nama, setting?.alamat, setting?.telepon]);

  function simpanServerAi(e: React.FormEvent) {
    e.preventDefault();
    setErrorServerAi('');
    setSuksesServerAi('');
    const alamatServerAi = serverAi.trim().replace(/\/+$/, '');
    if (alamatServerAi && !/^https?:\/\/[^/]+/i.test(alamatServerAi)) {
      setErrorServerAi('Alamat server harus diawali http:// atau https://, contoh http://192.168.1.10:3000');
      return;
    }
    simpanAlamatServer(alamatServerAi);
    setServerAi(alamatServer());
    setSuksesServerAi(
      alamatServerAi ? 'Alamat server Scan Nota (AI) tersimpan.' : 'Alamat server Scan Nota (AI) dikosongkan.',
    );
  }

  async function simpan(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSukses('');
    setLoading(true);
    try {
      await api.put('/settings', { toko_nama: tokoNama.trim(), alamat: alamat.trim(), telepon: telepon.trim() });
      setSukses('Pengaturan toko tersimpan.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan');
    } finally {
      setLoading(false);
    }
  }

  async function ubahPassword(e: React.FormEvent) {
    e.preventDefault();
    setErrorPw('');
    setSuksesPw('');
    if (!user) return;
    if (baru !== ulang) {
      setErrorPw('Konfirmasi password baru tidak sama.');
      return;
    }
    setLoadingPw(true);
    try {
      await gantiPasswordSendiri(user.id, lama, baru);
      setLama('');
      setBaru('');
      setUlang('');
      setSuksesPw('Password berhasil diganti. Gunakan password baru saat masuk berikutnya.');
    } catch (err) {
      setErrorPw(err instanceof Error ? err.message : 'Gagal mengganti password');
    } finally {
      setLoadingPw(false);
    }
  }

  async function buatBackup(e: React.FormEvent) {
    e.preventDefault();
    setErrorBackup('');
    setSuksesBackup('');
    const salah = validasiPassword(pwBackup);
    if (salah) {
      setErrorBackup(salah);
      return;
    }
    if (pwBackup !== pwBackup2) {
      setErrorBackup('Konfirmasi password backup tidak sama.');
      return;
    }
    setLoadingBackup(true);
    try {
      const paket = await buatPaketBackup();
      const teks = await enkripsiBackup(paket, pwBackup);
      setBackupTeks(teks);
      const stamp = new Date().toISOString().slice(0, 16).replace(/\D/g, '');
      const tersimpan = await simpanTeks(
        `pos-hakim-backup-${stamp}.posbak`,
        teks,
        'application/octet-stream',
      );
      setPwBackup('');
      setPwBackup2('');
      setSuksesBackup(
        tersimpan
          ? 'Backup terenkripsi dibuat. Simpan berkas .posbak di tempat aman dan ingat password backup-nya.'
          : 'Backup terenkripsi dibuat, tetapi berkas gagal disimpan otomatis. Salin teks backup di bawah ke tempat aman.',
      );
    } catch (err) {
      setErrorBackup(err instanceof Error ? err.message : 'Gagal membuat backup');
    } finally {
      setLoadingBackup(false);
    }
  }

  async function salinBackup() {
    if (!backupTeks) return;
    try {
      await navigator.clipboard.writeText(backupTeks);
      setSuksesBackup('Teks backup disalin ke clipboard.');
    } catch {
      setErrorBackup('Clipboard tidak tersedia. Pilih teks lalu salin manual.');
    }
  }

  async function pilihBerkas(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setErrorPulih('');
    try {
      setTeksPulih(await f.text());
      setSuksesPulih(`Berkas ${f.name} dimuat. Masukkan password backup lalu pulihkan.`);
    } catch {
      setErrorPulih('Gagal membaca berkas backup.');
    }
  }

  async function resetData() {
    if (
      !window.confirm(
        'Reset seluruh data lokal ke kondisi awal seed? Semua transaksi, pelanggan, perubahan produk/stok, dan pengaturan akan dihapus. Akun pengguna dan password tetap disimpan.',
      )
    ) {
      return;
    }
    setErrorReset('');
    setLoadingReset(true);
    try {
      await resetDataLokal();
      window.location.reload();
    } catch (err) {
      setErrorReset(err instanceof Error ? err.message : 'Gagal mereset data lokal.');
      setLoadingReset(false);
    }
  }

  async function pulihkan(e: React.FormEvent) {
    e.preventDefault();
    setErrorPulih('');
    setSuksesPulih('');
    if (!teksPulih.trim()) {
      setErrorPulih('Pilih berkas backup atau tempel teks backup terlebih dahulu.');
      return;
    }
    const yakin = window.confirm('Pulihkan backup? Seluruh data lokal saat ini akan diganti dengan isi backup.');
    if (!yakin) return;
    setLoadingPulih(true);
    try {
      const paket = await dekripsiBackup(teksPulih.trim(), pwPulih);
      await pulihkanPaketBackup(paket);
      setSuksesPulih('Backup berhasil dipulihkan. Aplikasi akan dimuat ulang.');
      setTeksPulih('');
      setPwPulih('');
      await keluar();
      window.setTimeout(() => window.location.reload(), 600);
    } catch (err) {
      setErrorPulih(err instanceof Error ? err.message : 'Gagal memulihkan backup');
    } finally {
      setLoadingPulih(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-3.5 pb-6">
      <PageHeader
        eyebrow="Sistem"
        title="Pengaturan"
        description="Identitas toko, keamanan akun, dan backup data lokal."
        actions={<Badge tone="kuning">Mode lokal</Badge>}
      />
      {error && <Alert>{error}</Alert>}
      {sukses && <Alert tone="sukses">{sukses}</Alert>}

      {native && (
        <Card
          title="Server Scan Nota (AI)"
          description="Opsional; hanya dipakai untuk membaca nota tulisan tangan dengan Gemini."
        >
          <form onSubmit={simpanServerAi} className="space-y-3">
            <p className="text-xs leading-5 text-slate-600">
              Scan Nota (AI) membutuhkan backend Express yang berjalan dengan <code>GEMINI_API_KEY</code>. Di APK,
              isi alamat server yang bisa dijangkau HP, misalnya <code>http://192.168.1.10:3000</code> atau{' '}
              <code>https://pos.tokohakim.id</code>. Data kasir lain tetap tersimpan lokal.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="flex-1">
                <Label>Alamat server</Label>
                <Input
                  value={serverAi}
                  onChange={(e) => setServerAi(e.target.value)}
                  placeholder="http://192.168.1.10:3000"
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </div>
              <Button type="submit">Simpan Alamat</Button>
            </div>
            {errorServerAi && <Alert>{errorServerAi}</Alert>}
            {suksesServerAi && <Alert tone="sukses">{suksesServerAi}</Alert>}
          </form>
        </Card>
      )}

      <Card title="Identitas Toko" description="Tampil di struk dan laporan.">
        <form onSubmit={simpan} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Nama toko</Label>
              <Input value={tokoNama} onChange={(e) => setTokoNama(e.target.value)} placeholder="Toko Hakim" />
            </div>
            <div>
              <Label>Telepon</Label>
              <Input value={telepon} onChange={(e) => setTelepon(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>Alamat</Label>
            <Input value={alamat} onChange={(e) => setAlamat(e.target.value)} />
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={loading}>
              {loading ? 'Menyimpan…' : 'Simpan'}
            </Button>
          </div>
        </form>
      </Card>

      <Card title="Data Tersimpan di Perangkat" description="Seluruh data tersimpan lokal dan dapat dicadangkan.">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Kategori" nilai={String(jmlKategori)} />
          <Stat label="Satuan" nilai={String(jmlSatuan)} />
          <Stat label="Produk" nilai={String(jmlProduk)} />
          <Stat label="Baris stok" nilai={String(jmlStok)} />
          <Stat label="Pengguna" nilai={String(jmlUser)} />
          <Stat label="Transaksi" nilai={String(jmlTransaksi)} />
        </div>
        <p className="mt-3 text-xs leading-5 text-slate-600">
          Aplikasi bekerja sepenuhnya offline. Stok berkurang otomatis saat penjualan, bertambah lewat
          pembelian, dan dapat disesuaikan lewat Stok Opname.
        </p>
      </Card>

      <Card title="Ganti Password Akun">
        <form onSubmit={ubahPassword} className="space-y-3">
          <div>
            <Label>Password lama</Label>
            <InputPassword value={lama} onChange={(e) => setLama(e.target.value)} autoComplete="current-password" required />
          </div>
          <div>
            <Label>Password baru</Label>
            <InputPassword value={baru} onChange={(e) => setBaru(e.target.value)} autoComplete="new-password" required />
            <p className="mt-1 text-xs text-slate-600">Minimal 10 karakter, mengandung huruf dan angka.</p>
          </div>
          <div>
            <Label>Ulangi password baru</Label>
            <InputPassword value={ulang} onChange={(e) => setUlang(e.target.value)} autoComplete="new-password" required />
          </div>
          {errorPw && <Alert>{errorPw}</Alert>}
          {suksesPw && <Alert tone="sukses">{suksesPw}</Alert>}
          <div className="flex justify-end">
            <Button type="submit" disabled={loadingPw}>
              {loadingPw ? 'Memproses…' : 'Ganti Password'}
            </Button>
          </div>
        </form>
      </Card>

      <Card title="Backup Terenkripsi" description="Seluruh data lokal dienkripsi AES-256-GCM.">
        <form onSubmit={buatBackup} className="space-y-3">
          <p className="text-xs leading-5 text-slate-600">
            Backup mencakup produk, stok, transaksi, laporan, dan akun. Password tidak disimpan di mana pun.
          </p>
          <div>
            <Label>Password backup</Label>
            <InputPassword value={pwBackup} onChange={(e) => setPwBackup(e.target.value)} autoComplete="new-password" required />
            <p className="mt-1 text-xs text-slate-600">Minimal 10 karakter, mengandung huruf dan angka.</p>
          </div>
          <div>
            <Label>Ulangi password backup</Label>
            <InputPassword value={pwBackup2} onChange={(e) => setPwBackup2(e.target.value)} autoComplete="new-password" required />
          </div>
          {errorBackup && <Alert>{errorBackup}</Alert>}
          {suksesBackup && <Alert tone="sukses">{suksesBackup}</Alert>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="submit" disabled={loadingBackup}>
              {loadingBackup ? 'Membuat…' : 'Buat & Unduh Backup'}
            </Button>
          </div>
        </form>
        {backupTeks && (
          <div className="mt-3 space-y-2">
            <p className="text-xs text-slate-600">
              Jika tombol unduh tidak menyimpan berkas di perangkat, salin teks terenkripsi ini ke tempat aman:
            </p>
            <Textarea
              readOnly
              value={backupTeks}
              className="h-28 bg-slate-50 font-mono text-[10px]"
            />
            <Button variant="secondary" onClick={() => void salinBackup()}>
              Salin Teks Backup
            </Button>
          </div>
        )}
      </Card>

      <Card title="Pulihkan Backup" description="Ganti data lokal dengan isi berkas backup.">
        <form onSubmit={pulihkan} className="space-y-3">
          <div>
            <Label>Berkas backup (.posbak)</Label>
            <input
              ref={fileRef}
              type="file"
              accept=".posbak,application/octet-stream,text/plain"
              onChange={(e) => void pilihBerkas(e)}
              className="block min-h-sentuh w-full cursor-pointer rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-teal-700 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-teal-800 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20"
            />
          </div>
          <div>
            <Label>atau tempel teks backup terenkripsi</Label>
            <Textarea
              value={teksPulih}
              onChange={(e) => setTeksPulih(e.target.value)}
              className="h-24 font-mono text-[10px]"
              placeholder='{"format":"pos-hakim-backup",...}'
            />
          </div>
          <div>
            <Label>Password backup</Label>
            <InputPassword value={pwPulih} onChange={(e) => setPwPulih(e.target.value)} autoComplete="off" required />
          </div>
          {errorPulih && <Alert>{errorPulih}</Alert>}
          {suksesPulih && <Alert tone="sukses">{suksesPulih}</Alert>}
          <p className="rounded-lg border border-accent-300 bg-accent-50 px-3 py-2 text-xs leading-5 text-slate-800">
            Pemulihan akan mengganti seluruh data lokal saat ini dan mengeluarkan sesi login.
          </p>
          <div className="flex justify-end">
            <Button type="submit" variant="secondary" disabled={loadingPulih}>
              {loadingPulih ? 'Memulihkan…' : 'Pulihkan Data'}
            </Button>
          </div>
        </form>
      </Card>

      <Card title="Reset Data ke Awal" description="Kosongkan transaksi dan kembalikan produk/stok ke seed.">
        <div className="space-y-3">
          <p className="text-xs leading-5 text-slate-600">
            Semua transaksi, pelanggan, mutasi stok, pengaturan toko, dan perubahan master produk akan dihapus lalu
            dimuat ulang dari data seed. Akun pengguna dan password tetap dipertahankan.
          </p>
          {errorReset && <Alert>{errorReset}</Alert>}
          <div className="flex justify-end">
            <Button variant="danger" onClick={() => void resetData()} disabled={loadingReset}>
              {loadingReset ? 'Mereset…' : 'Reset Data'}
            </Button>
          </div>
        </div>
      </Card>

      <Card title="Keamanan" description="Perlindungan data bawaan aplikasi.">
        <ul className="grid gap-2 text-xs leading-5 text-slate-600 sm:grid-cols-2">
          <li className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            Password di-hash PBKDF2-SHA256 210.000 iterasi + salt acak.
          </li>
          <li className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            Login dikunci 5 menit setelah 5 percobaan gagal.
          </li>
          <li className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            Sesi berakhir saat aplikasi ditutup dan terkunci otomatis setelah 10 menit idle.
          </li>
          <li className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            Backup terenkripsi AES-256-GCM; integritas diverifikasi saat dipulihkan.
          </li>
          <li className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 sm:col-span-2">
            Tidak ada koneksi server dan tidak ada token permanen di perangkat.
          </li>
        </ul>
      </Card>
    </div>
  );
}
