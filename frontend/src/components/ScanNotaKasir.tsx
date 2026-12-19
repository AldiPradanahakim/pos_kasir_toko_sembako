import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { alamatServer, api, simpanAlamatServer } from '../api';
import { db } from '../db';
import { rupiah } from '../lib/format';
import { diAplikasiNative } from '../lib/native';
import {
  bacaDaftarAlias,
  daftarSatuan,
  pilihSatuan,
  susunBarisNota,
  type BarisNotaKasir,
} from '../lib/notaKasir';
import { bacaTeks, labelProgres, type Progres } from '../lib/ocr';
import { parseStruk } from '../lib/ocrParse';
import { barisDariHasilAi, kirimScanNotaAi, type ProgresScanNotaAi } from '../lib/scanNotaAi';
import type { Product, ProductAlias, Unit } from '../types';
import CariSelect from './CariSelect';
import { Alert, Button, Input, Kosong, Label, Modal, Select, Tabs, Textarea } from './ui';

export type PilihanNota = { productId: number; unitId: number; qty: number };
export type ModeScanNota = 'lokal' | 'ai';

const EKSTENSI_GAMBAR = /\.(jpe?g|png|webp|bmp|heic|heif|gif|avif)$/i;

/**
 * Sebagian WebView Android memberi MIME kosong untuk hasil kamera/galeri (content URI),
 * jadi berkas tanpa MIME hanya ditolak bila ekstensinya jelas bukan gambar.
 */
function berkasGambar(f: File): boolean {
  const tipe = (f.type || '').toLowerCase();
  if (tipe) return tipe.startsWith('image/');
  const nama = f.name || '';
  if (!nama.includes('.')) return true;
  return EKSTENSI_GAMBAR.test(nama);
}

const PESAN_BUKAN_GAMBAR =
  'Berkas harus berupa gambar (foto atau tangkapan layar .jpg/.png/.webp/.heic). PDF, teks, atau dokumen lain tidak didukung.';

function labelProgresAi(progres: ProgresScanNotaAi, detik: number): string {
  if (progres.tahap === 'kompres') return 'Memampatkan foto…';
  if (progres.tahap === 'unggah') {
    return progres.persen !== undefined
      ? `Mengunggah foto ke server… ${progres.persen}%`
      : 'Mengunggah foto ke server…';
  }
  return `AI membaca nota tulisan tangan…${detik > 0 ? ` (${detik} dtk)` : ''}`;
}

/**
 * Scan nota daftar belanja pelanggan di layar kasir.
 *
 * Nota dibaca di perangkat (tesseract.js), lalu hasilnya ditampilkan sebagai daftar
 * yang WAJIB diperiksa kasir sebelum masuk keranjang. Harga tidak diambil dari nota:
 * nota pelanggan sering tanpa harga, dan nota supplier berisi harga modal — harga jual
 * tetap dari master produk.
 */
export default function ScanNotaKasir({
  open,
  onTutup,
  produk,
  awalMode = 'ai',
  onMasukkan,
}: {
  open: boolean;
  onTutup: () => void;
  produk: Product[];
  /** Tab yang terbuka saat modal dibuka: 'ai' = Gemini, 'lokal' = OCR perangkat. */
  awalMode?: ModeScanNota;
  /** Sisipkan ke keranjang; `ditolak` = indeks `pilihan` yang tidak masuk + alasannya. */
  onMasukkan: (pilihan: PilihanNota[]) => { ok: number; gagal: string[]; ditolak: number[] };
}) {
  const satuanMaster = useLiveQuery(() => db.units.toArray(), [], [] as Unit[]);

  const native = useMemo(() => diAplikasiNative(), []);
  const [mode, setMode] = useState<ModeScanNota>(awalMode);
  const [serverAi, setServerAi] = useState(() => alamatServer());
  const [errorServerAi, setErrorServerAi] = useState('');
  const [berkas, setBerkas] = useState<File | null>(null);
  const [pratinjau, setPratinjau] = useState('');
  const [menyeret, setMenyeret] = useState(false);
  const [memproses, setMemproses] = useState(false);
  const [memprosesAi, setMemprosesAi] = useState(false);
  const [progresAi, setProgresAi] = useState<ProgresScanNotaAi>({ tahap: 'kompres' });
  const [detikAi, setDetikAi] = useState(0);
  const [progres, setProgres] = useState<Progres | null>(null);
  const [teks, setTeks] = useState('');
  const [teksManual, setTeksManual] = useState('');
  const [pernahBaca, setPernahBaca] = useState(false);
  const [baris, setBaris] = useState<BarisNotaKasir[]>([]);
  const [alias, setAlias] = useState<ProductAlias[]>([]);
  const [error, setError] = useState('');

  const inputKameraRef = useRef<HTMLInputElement>(null);
  const inputGaleriRef = useRef<HTMLInputElement>(null);
  const inputKameraAiRef = useRef<HTMLInputElement>(null);
  const inputGaleriAiRef = useRef<HTMLInputElement>(null);
  const kunciRef = useRef(0);
  /** Nomor permintaan AI terakhir: balasan lama dibuang bila modal ditutup/ganti mode. */
  const aiReqRef = useRef(0);
  /** Pengendali permintaan AI yang sedang berjalan, untuk tombol Batalkan. */
  const aiAbortRef = useRef<AbortController | null>(null);

  const produkById = useMemo(() => new Map(produk.map((p) => [p.id, p])), [produk]);
  const opsiProduk = useMemo(
    () => produk.map((p) => ({ value: p.id, label: p.name, hint: p.barcode ?? p.category_name ?? undefined })),
    [produk],
  );

  /** Alias dari koreksi kasir sebelumnya: dipakai lebih dulu saat menebak produk. */
  useEffect(() => {
    if (!open) return;
    let batal = false;
    api
      .getSilent<unknown>('/product-aliases')
      .then((data) => {
        if (!batal) setAlias(bacaDaftarAlias(data));
      })
      // Alias hanya memperbaiki tebakan; tanpa itu tebakan memakai nama produk saja.
      .catch(() => setAlias([]));
    return () => {
      batal = true;
    };
  }, [open]);

  // Penghitung detik selama AI bekerja supaya kasir tahu proses masih berjalan.
  useEffect(() => {
    if (!memprosesAi) return;
    const timer = globalThis.setInterval(() => setDetikAi((d) => d + 1), 1000);
    return () => globalThis.clearInterval(timer);
  }, [memprosesAi]);

  useEffect(() => {
    if (!berkas) {
      setPratinjau('');
      return;
    }
    const url = URL.createObjectURL(berkas);
    setPratinjau(url);
    return () => URL.revokeObjectURL(url);
  }, [berkas]);

  // Modal dibuka/ditutup atau tab diganti: buang foto dan hasil baca supaya nota berikutnya
  // tidak tercampur, dan abaikan balasan AI yang masih dalam perjalanan.
  useEffect(() => {
    aiReqRef.current += 1;
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    setMode(awalMode);
    setServerAi(alamatServer());
    setErrorServerAi('');
    setBerkas(null);
    setTeks('');
    setTeksManual('');
    setPernahBaca(false);
    setBaris([]);
    setError('');
    setProgres(null);
    setProgresAi({ tahap: 'kompres' });
    setDetikAi(0);
    setMemproses(false);
    setMemprosesAi(false);
  }, [open, awalMode]);

  function gantiMode(m: ModeScanNota) {
    if (m === mode) return;
    aiReqRef.current += 1;
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    setMode(m);
    setBerkas(null);
    setTeks('');
    setPernahBaca(false);
    setBaris([]);
    setError('');
    setProgres(null);
    setProgresAi({ tahap: 'kompres' });
    setDetikAi(0);
    setMemproses(false);
    setMemprosesAi(false);
  }

  function batalkanAi() {
    aiAbortRef.current?.abort();
  }

  function simpanServerAi() {
    const alamat = serverAi.trim().replace(/\/+$/, '');
    if (alamat && !/^https?:\/\/[^/]+/i.test(alamat)) {
      setErrorServerAi('Alamat server harus diawali http:// atau https://, contoh http://192.168.1.10:3000');
      return;
    }
    simpanAlamatServer(alamat);
    setServerAi(alamatServer());
    setErrorServerAi('');
  }

  function pilihBerkas(f: File | null | undefined) {
    if (!f) return;
    if (!berkasGambar(f)) {
      setError(PESAN_BUKAN_GAMBAR);
      return;
    }
    setError('');
    setBerkas(f);
    setTeks('');
    setPernahBaca(false);
    setBaris([]);
  }

  /** Pilih foto untuk mode AI: langsung unggah ke /api/scan-nota tanpa disimpan ke database. */
  async function pilihBerkasAi(f: File | null | undefined) {
    if (!f || memprosesAi) return;
    if (!berkasGambar(f)) {
      setError(PESAN_BUKAN_GAMBAR);
      return;
    }
    // Di APK, kasir sering mengetik alamat lalu langsung memilih foto tanpa menekan
    // Simpan Alamat; simpan otomatis agar unggahan pertama memakai alamat itu.
    if (native) {
      const alamat = serverAi.trim().replace(/\/+$/, '');
      if (alamat && !/^https?:\/\/[^/]+/i.test(alamat)) {
        setErrorServerAi('Alamat server harus diawali http:// atau https://, contoh http://192.168.1.10:3000');
        return;
      }
      if (alamat) {
        simpanAlamatServer(alamat);
        setServerAi(alamatServer());
      }
    }
    const reqId = ++aiReqRef.current;
    aiAbortRef.current?.abort();
    const ctrl = new AbortController();
    aiAbortRef.current = ctrl;
    setError('');
    setBerkas(f);
    setTeks('');
    setPernahBaca(false);
    setBaris([]);
    setProgres(null);
    setProgresAi({ tahap: 'kompres' });
    setDetikAi(0);
    setMemprosesAi(true);
    try {
      const hasilAi = await kirimScanNotaAi(f, {
        signal: ctrl.signal,
        onProgres: (p) => {
          if (aiReqRef.current === reqId) setProgresAi(p);
        },
      });
      if (aiReqRef.current !== reqId) return;
      const { baris: hasil, kunciBerikut } = barisDariHasilAi(hasilAi, produk, alias, kunciRef.current);
      kunciRef.current = kunciBerikut;
      setBaris(hasil);
      setPernahBaca(true);
    } catch (e) {
      if (aiReqRef.current !== reqId) return;
      setError(e instanceof Error ? e.message : 'Gagal scan nota dengan AI. Input barang secara manual.');
      setPernahBaca(false);
      setBaris([]);
    } finally {
      if (aiReqRef.current === reqId) {
        setMemprosesAi(false);
        setDetikAi(0);
        aiAbortRef.current = null;
      }
    }
  }

  async function baca() {
    if (!berkas) {
      setError('Pilih atau jatuhkan foto nota terlebih dahulu.');
      return;
    }
    setError('');
    setMemproses(true);
    setProgres(null);
    try {
      const hasilTeks = await bacaTeks(berkas, setProgres);
      setTeks(hasilTeks);
      setPernahBaca(true);
      const { baris: hasil, kunciBerikut } = susunBarisNota(
        parseStruk(hasilTeks, { tanpaHarga: true, satuan: daftarSatuan(produk, satuanMaster) }),
        produk,
        alias,
        kunciRef.current,
      );
      kunciRef.current = kunciBerikut;
      setBaris(hasil);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal membaca teks dari foto');
      setBaris([]);
    } finally {
      setMemproses(false);
      setProgres(null);
    }
  }

  function prosesTeks() {
    const isi = teksManual.trim();
    if (!isi) {
      setError('Tulis atau tempel teks nota terlebih dahulu.');
      return;
    }
    setError('');
    setProgres(null);
    const { baris: hasil, kunciBerikut } = susunBarisNota(
      parseStruk(isi, { tanpaHarga: true, satuan: daftarSatuan(produk, satuanMaster) }),
      produk,
      alias,
      kunciRef.current,
    );
    kunciRef.current = kunciBerikut;
    setTeks(isi);
    setPernahBaca(true);
    setBaris(hasil);
  }

  function ubah(kunci: number, patch: Partial<BarisNotaKasir>) {
    setBaris((lama) => lama.map((b) => (b.kunci === kunci ? { ...b, ...patch } : b)));
  }

  function gantiProduk(b: BarisNotaKasir, id: string) {
    const p = id ? produkById.get(Number(id)) : undefined;
    if (!p) {
      ubah(b.kunci, { productId: null, unitId: null, pilih: false });
      return;
    }
    const { unit } = pilihSatuan(p.units, b.satuanNota);
    ubah(b.kunci, { productId: p.id, unitId: unit?.unit_id ?? null, pilih: true, catatan: null });
  }

  const dipilih = baris.filter((b) => b.pilih && b.productId && b.unitId);
  const belumLengkap = baris.filter((b) => b.pilih && (!b.productId || !b.unitId));
  /** Total yang dilihat kasir: berapa jenis barang dan berapa qty seluruhnya. */
  const totalQty = dipilih.reduce((s, b) => s + b.qty, 0);
  const totalPerkiraan = dipilih.reduce((s, b) => {
    const p = produkById.get(b.productId!);
    const u = p?.units.find((x) => x.unit_id === b.unitId);
    return s + (u?.harga_jual ?? 0) * b.qty;
  }, 0);

  function masukkan() {
    setError('');
    if (!dipilih.length) {
      setError('Belum ada baris yang dicentang. Centang barang yang mau dimasukkan, atau pilih produknya dulu.');
      return;
    }
    const pilihan = dipilih.map((b) => ({ productId: b.productId!, unitId: b.unitId!, qty: b.qty }));
    const hasil = onMasukkan(pilihan);
    if (hasil.ok === 0) {
      setError(hasil.gagal.join(' ') || 'Tidak ada barang yang bisa dimasukkan.');
      return;
    }
    // Baris yang ditolak (stok kurang / harga jual kosong) tetap tampil supaya bisa diperbaiki.
    const kunciDitolak = new Set(hasil.ditolak.map((i) => dipilih[i]?.kunci).filter((k) => k !== undefined));
    if (kunciDitolak.size) {
      setBaris((lama) => lama.map((b) => (kunciDitolak.has(b.kunci) ? b : { ...b, pilih: false })));
      setError(hasil.gagal.join(' '));
      return;
    }
    onTutup();
  }

  const sibuk = memproses || memprosesAi;

  return (
    <Modal
      open={open}
      title={mode === 'ai' ? 'Scan Nota (AI)' : 'Scan Nota Belanja'}
      onClose={onTutup}
      width="max-w-2xl"
      tinggiPenuh
    >
      <div className="space-y-3">
        <p className="text-xs text-slate-600">
          {mode === 'ai'
            ? 'Foto nota tulisan tangan, lalu AI membaca nama barang, qty, dan satuan dan mencocokkannya dengan katalog. Hasil wajib diperiksa sebelum masuk keranjang.'
            : 'OCR perangkat cocok untuk nota cetak/struk dan tetap berjalan offline. Untuk nota tulisan tangan, gunakan tab Scan Nota (AI). Harga mengikuti harga jual master produk.'}
        </p>

        <Tabs
          nilai={mode}
          onChange={gantiMode}
          items={[
            { id: 'ai', label: 'Scan Nota (AI)' },
            { id: 'lokal', label: 'Offline (OCR)' },
          ]}
        />

        {mode === 'lokal' ? (
          <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/40 p-2.5">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setMenyeret(true);
              }}
              onDragLeave={() => setMenyeret(false)}
              onDrop={(e) => {
                e.preventDefault();
                setMenyeret(false);
                pilihBerkas(e.dataTransfer.files?.[0]);
              }}
              className={`rounded-lg border-2 border-dashed px-3 py-4 text-center ${
                menyeret ? 'border-teal-500 bg-teal-50' : 'border-slate-300 bg-white'
              }`}
            >
              <p className="text-xs text-slate-600">Jatuhkan foto nota di sini, atau</p>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:justify-center">
                <Button
                  ukuran="md"
                  className="w-full sm:w-auto"
                  onClick={() => {
                    if (inputKameraRef.current) inputKameraRef.current.value = '';
                    inputKameraRef.current?.click();
                  }}
                >
                  Ambil Foto
                </Button>
                <Button
                  ukuran="md"
                  variant="secondary"
                  className="w-full sm:w-auto"
                  onClick={() => {
                    if (inputGaleriRef.current) inputGaleriRef.current.value = '';
                    inputGaleriRef.current?.click();
                  }}
                >
                  Pilih dari Galeri
                </Button>
              </div>
              <input
                ref={inputKameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  pilihBerkas(e.target.files?.[0]);
                  // Supaya memilih berkas yang sama lagi tetap memicu perubahan.
                  e.target.value = '';
                }}
              />
              <input
                ref={inputGaleriRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  pilihBerkas(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>

            {pratinjau && (
              <div className="space-y-2">
                <img
                  src={pratinjau}
                  alt="Pratinjau nota"
                  className="max-h-56 w-full rounded-md border border-slate-200 object-contain"
                />
                <p className="truncate text-xs text-slate-500">{berkas?.name}</p>
              </div>
            )}

            {memproses && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-600">
                  <span>{labelProgres(progres?.status ?? '')}…</span>
                  <span className="tabular-nums">{Math.round((progres?.progress ?? 0) * 100)}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-teal-700 transition-all"
                    style={{ width: `${Math.round((progres?.progress ?? 0) * 100)}%` }}
                  />
                </div>
              </div>
            )}

            <Button ukuran="md" className="w-full" onClick={() => void baca()} disabled={!berkas || memproses}>
              {memproses ? 'Membaca…' : 'Baca Nota'}
            </Button>
          </div>
        ) : (
          <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/40 p-2.5">
            {native && (
              <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                <Label>Server Scan Nota (AI)</Label>
                <div className="mt-1 flex flex-col gap-2 sm:flex-row">
                  <Input
                    value={serverAi}
                    onChange={(e) => setServerAi(e.target.value)}
                    placeholder="http://192.168.1.10:3000"
                    inputMode="url"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    aria-label="Alamat server Scan Nota AI"
                  />
                  <Button variant="secondary" onClick={simpanServerAi} className="shrink-0">
                    Simpan Alamat
                  </Button>
                </div>
                {errorServerAi && <p className="mt-1 text-xs font-medium text-red-700">{errorServerAi}</p>}
                <p className="mt-1 text-[11px] leading-4 text-slate-600">
                  {serverAi
                    ? 'Alamat server AI tersimpan di perangkat ini.'
                    : 'Belum diatur. Isi alamat backend Express yang menjalankan /api/scan-nota.'}{' '}
                  Alamat ini hanya dipakai untuk Scan Nota (AI); data kasir tetap tersimpan lokal.
                </p>
              </div>
            )}
            <div className="rounded-lg border-2 border-dashed border-slate-300 bg-white px-3 py-4 text-center">
              <p className="text-xs text-slate-600">
                Foto nota dengan kamera belakang atau pilih dari galeri. AI langsung membaca setelah foto dipilih.
              </p>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:justify-center">
                <Button
                  ukuran="md"
                  className="w-full sm:w-auto"
                  disabled={memprosesAi}
                  onClick={() => {
                    if (inputKameraAiRef.current) inputKameraAiRef.current.value = '';
                    inputKameraAiRef.current?.click();
                  }}
                >
                  {memprosesAi ? 'Membaca…' : 'Ambil Foto'}
                </Button>
                <Button
                  ukuran="md"
                  variant="secondary"
                  className="w-full sm:w-auto"
                  disabled={memprosesAi}
                  onClick={() => {
                    if (inputGaleriAiRef.current) inputGaleriAiRef.current.value = '';
                    inputGaleriAiRef.current?.click();
                  }}
                >
                  Pilih dari Galeri
                </Button>
              </div>
              <input
                ref={inputKameraAiRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void pilihBerkasAi(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <input
                ref={inputGaleriAiRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  void pilihBerkasAi(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>

            {pratinjau && (
              <div className="space-y-2">
                <img
                  src={pratinjau}
                  alt="Pratinjau nota"
                  className="max-h-56 w-full rounded-md border border-slate-200 object-contain"
                />
                <p className="truncate text-xs text-slate-500">{berkas?.name}</p>
              </div>
            )}

            {memprosesAi && (
              <div
                role="status"
                className="space-y-2 rounded-md border border-teal-200 bg-teal-50 px-3 py-2 text-sm text-teal-900"
              >
                <div className="flex items-center gap-2">
                  <span
                    className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-teal-700 border-t-transparent"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">{labelProgresAi(progresAi, detikAi)}</span>
                  <Button
                    variant="secondary"
                    ukuran="sm"
                    onClick={batalkanAi}
                    aria-label="Batalkan scan nota AI"
                  >
                    Batalkan
                  </Button>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-teal-100">
                  <div
                    className={`h-full rounded-full bg-teal-700 transition-all ${
                      progresAi.tahap === 'tunggu' ? 'w-1/2 animate-pulse' : ''
                    }`}
                    style={
                      progresAi.tahap === 'unggah'
                        ? { width: `${progresAi.persen ?? 10}%` }
                        : undefined
                    }
                  />
                </div>
                <p className="text-[11px] text-teal-800">
                  {progresAi.tahap === 'kompres'
                    ? 'Foto dikecilkan dulu agar unggahan cepat.'
                    : progresAi.tahap === 'unggah'
                      ? 'Mengirim foto ke server.'
                      : 'Foto sudah diterima server; menunggu AI selesai membaca.'}
                </p>
              </div>
            )}

            <p className="text-[11px] text-slate-600">
              Butuh koneksi internet ke server. Hasil AI tidak langsung disimpan; periksa dulu di bawah. Jika
              offline atau gagal, Anda tetap bisa memakai tab Offline atau mengetik barang manual.
            </p>
          </div>
        )}

        <details className="rounded-lg border border-slate-200 bg-slate-50/40 p-2.5">
          <summary className="min-h-sentuh cursor-pointer py-2 text-sm font-medium text-teal-700">
            Tulis / Tempel Teks Nota
          </summary>
          <div className="space-y-2 pt-1">
            <p className="text-xs text-slate-600">
              Kamera tidak bisa membaca tulisan tangan? Tulis atau tempel daftar belanja di sini, satu barang
              per baris (contoh: 2 KAPAL API).
            </p>
            <Textarea
              value={teksManual}
              onChange={(e) => setTeksManual(e.target.value)}
              placeholder={'2 KAPAL API\n1 INDOMIE GORENG\n3 (r) BENG BENG'}
              aria-label="Teks nota manual"
              rows={4}
            />
            <Button
              ukuran="md"
              variant="secondary"
              className="w-full"
              onClick={prosesTeks}
              disabled={sibuk}
            >
              Proses Teks
            </Button>
          </div>
        </details>

        {teks && (
          <details>
            <summary className="min-h-sentuh cursor-pointer py-2 text-sm font-medium text-teal-700">
              Lihat teks hasil pembacaan
            </summary>
            <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-slate-50 p-3 text-xs text-slate-700">
              {teks}
            </pre>
          </details>
        )}

        {pernahBaca && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-700">
                Periksa barang ({dipilih.length} dari {baris.length} dicentang)
              </p>
              <p className="text-xs text-slate-700" aria-live="polite">
                <b>{dipilih.length}</b> barang · <b>{totalQty}</b> qty
              </p>
              {baris.length > 0 && (
                <button
                  type="button"
                  className="min-h-sentuh text-sm font-medium text-teal-700 underline"
                  onClick={() =>
                    setBaris((lama) => lama.map((b) => ({ ...b, pilih: Boolean(b.productId && b.unitId) })))
                  }
                >
                  Centang semua yang dikenali
                </button>
              )}
            </div>

            {!baris.length && (
              <Alert tone="info">
                Tidak ada barang yang terbaca. Foto mungkin terlalu gelap, blur, atau tulisan sulit dibaca —
                coba lebih dekat dan terang, atau tulis/tempel teks nota di bagian “Tulis / Tempel Teks Nota”.
              </Alert>
            )}

            {baris.map((b, i) => {
              const p = b.productId ? produkById.get(b.productId) : undefined;
              const u = p?.units.find((x) => x.unit_id === b.unitId);
              return (
                <div
                  key={b.kunci}
                  className={`rounded-md border border-l-[3px] p-2.5 ${
                    b.pilih ? 'border-teal-300 border-l-teal-700 bg-teal-50/40' : 'border-slate-200 border-l-slate-300'
                  }`}
                >
                  <div className="mb-2 flex items-start gap-2">
                    <input
                      type="checkbox"
                      id={`nota-${b.kunci}`}
                      checked={b.pilih}
                      onChange={(e) => ubah(b.kunci, { pilih: e.target.checked })}
                      className="mt-1 h-5 w-5 shrink-0 accent-teal-700"
                    />
                    <label htmlFor={`nota-${b.kunci}`} className="min-w-0 flex-1 cursor-pointer">
                      <span className="block text-xs text-slate-500">Baris {i + 1} dari nota</span>
                      <span className="block break-words text-sm font-semibold text-slate-700">{b.nama}</span>
                      {b.satuanNota && (
                        <span className="block text-xs text-slate-500">Tertulis: {b.satuanNota}</span>
                      )}
                    </label>
                    <button
                      type="button"
                      aria-label={`Hapus baris ${i + 1}`}
                      onClick={() => setBaris((lama) => lama.filter((x) => x.kunci !== b.kunci))}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-red-200 bg-white text-base text-red-700 transition-colors hover:border-red-300 hover:bg-red-50 active:bg-red-100"
                    >
                      ✕
                    </button>
                  </div>

                  {b.catatan && (
                    <p className="mb-2 rounded-md border border-accent-300 bg-accent-50 px-2 py-1.5 text-[11px] font-medium text-slate-900">
                      {b.catatan}
                    </p>
                  )}

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <Label>Produk</Label>
                      <CariSelect
                        value={b.productId ? String(b.productId) : ''}
                        onChange={(v) => gantiProduk(b, v)}
                        options={opsiProduk}
                        ariaLabel={`Produk baris ${i + 1}`}
                        placeholder="Ketik nama atau barcode produk…"
                        kosong="Tidak ada produk yang cocok."
                      />
                    </div>
                    <div>
                      <Label>Jenis / satuan</Label>
                      <Select
                        value={b.unitId ? String(b.unitId) : ''}
                        onChange={(e) => ubah(b.kunci, { unitId: e.target.value ? Number(e.target.value) : null })}
                        disabled={!p}
                        aria-label={`Satuan baris ${i + 1}`}
                      >
                        <option value="">Pilih satuan…</option>
                        {(p?.units ?? []).map((x) => (
                          <option key={x.unit_id} value={x.unit_id}>
                            {x.unit_name} ({rupiah(x.harga_jual)})
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <Label>Qty</Label>
                      <div className="flex items-stretch gap-2">
                        <Button
                          variant="secondary"
                          aria-label="Kurangi qty"
                          disabled={b.qty <= 1}
                          onClick={() => ubah(b.kunci, { qty: Math.max(1, b.qty - 1) })}
                          className="w-12 shrink-0 text-lg"
                        >
                          −
                        </Button>
                        <Input
                          inputMode="numeric"
                          className="text-center"
                          aria-label={`Qty baris ${i + 1}`}
                          value={String(b.qty)}
                          onChange={(e) => {
                            const n = Number(e.target.value.replace(/[^\d]/g, ''));
                            ubah(b.kunci, { qty: n > 0 ? n : 1 });
                          }}
                        />
                        <Button
                          variant="secondary"
                          aria-label="Tambah qty"
                          onClick={() => ubah(b.kunci, { qty: b.qty + 1 })}
                          className="w-12 shrink-0 text-lg"
                        >
                          +
                        </Button>
                      </div>
                    </div>
                  </div>

                  <p className="mt-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">
                    {u ? (
                      <>
                        {rupiah(u.harga_jual)} × {b.qty} ={' '}
                        <b className="tabular-nums text-slate-800">{rupiah(u.harga_jual * b.qty)}</b>
                      </>
                    ) : (
                      <span className="text-slate-500">Pilih produk dan satuan.</span>
                    )}
                  </p>
                </div>
              );
            })}

            {belumLengkap.length > 0 && (
              <Alert tone="info">
                {belumLengkap.length} baris belum punya produk/satuan dan tidak akan dimasukkan.
              </Alert>
            )}
          </div>
        )}

        {error && <Alert>{error}</Alert>}
        {!pernahBaca && !berkas && (
          <Kosong>Ambil foto nota atau tulis/tempel teks nota untuk mulai memindai.</Kosong>
        )}

        <div className="flex flex-col gap-2 border-t border-slate-100 pt-2.5 sm:flex-row sm:items-center sm:justify-end">
          {dipilih.length > 0 && (
            <p className="text-xs text-slate-700 sm:mr-auto">
              <b>{dipilih.length}</b> barang · <b>{totalQty}</b> qty · perkiraan{' '}
              <b className="tabular-nums">{rupiah(totalPerkiraan)}</b>
            </p>
          )}
          <Button variant="secondary" ukuran="lg" onClick={onTutup}>
            Batal
          </Button>
          <Button ukuran="lg" onClick={masukkan} disabled={!dipilih.length || sibuk}>
            Tambahkan ke Keranjang
          </Button>
        </div>
      </div>
    </Modal>
  );
}
