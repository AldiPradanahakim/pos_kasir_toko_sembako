import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import CariSelect from '../components/CariSelect';
import { ActionBar, Alert, Button, Card, Input, InputUang, Kosong, Label, Select, Textarea } from '../components/ui';
import { db } from '../db';
import { rupiah, parseUang } from '../lib/format';
import { bacaTeks, labelProgres, type Progres } from '../lib/ocr';
import { parseStruk, tebakProduk, type BarisStruk } from '../lib/ocrParse';
import { bacaDaftarAlias } from '../lib/notaKasir';
import { pullSync } from '../sync';
import type { Product, ProductAlias, StockInBulkResult, StockRow } from '../types';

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

type BarisScan = {
  kunci: number;
  /** Teks barang apa adanya dari foto, dipakai untuk mengisi product_aliases. */
  nama: string;
  mentah: string;
  productId: string;
  unitId: string;
  qty: string;
  harga: string;
};

export default function StokScan() {
  const produk = useLiveQuery(() => db.products.toArray(), [], [] as Product[]);

  const [alias, setAlias] = useState<ProductAlias[]>([]);
  const [catatanAlias, setCatatanAlias] = useState('');

  const [berkas, setBerkas] = useState<File | null>(null);
  const [pratinjau, setPratinjau] = useState('');
  const [menyeret, setMenyeret] = useState(false);
  const [memproses, setMemproses] = useState(false);
  const [progres, setProgres] = useState<Progres | null>(null);
  const [teks, setTeks] = useState('');
  const [teksManual, setTeksManual] = useState('');
  const [pernahBaca, setPernahBaca] = useState(false);

  const [baris, setBaris] = useState<BarisScan[]>([]);
  const [error, setError] = useState('');
  const [mengirim, setMengirim] = useState(false);
  const [diterapkan, setDiterapkan] = useState<number | null>(null);
  const [stokBaru, setStokBaru] = useState<StockRow[]>([]);

  const inputKameraRef = useRef<HTMLInputElement>(null);
  const inputGaleriRef = useRef<HTMLInputElement>(null);
  const kunciRef = useRef(0);

  const produkById = new Map(produk.map((p) => [p.id, p]));

  const opsiProduk = useMemo(
    () =>
      produk.map((p) => ({
        value: p.id,
        label: p.name,
        hint: p.barcode ?? p.category_name ?? undefined,
      })),
    [produk],
  );

  useEffect(() => {
    if (!berkas) {
      setPratinjau('');
      return;
    }
    const url = URL.createObjectURL(berkas);
    setPratinjau(url);
    return () => URL.revokeObjectURL(url);
  }, [berkas]);

  // Alias dipakai untuk menebak produk; endpoint-nya opsional (404 = belum ada).
  useEffect(() => {
    let batal = false;
    void api
      .get<unknown>('/product-aliases')
      .then((data) => {
        if (!batal) setAlias(bacaDaftarAlias(data));
      })
      .catch((e: unknown) => {
        if (batal) return;
        setCatatanAlias(
          e instanceof Error && /404/.test(e.message)
            ? 'Daftar alias produk belum tersedia; tebakan produk memakai nama saja.'
            : '',
        );
      });
    return () => {
      batal = true;
    };
  }, []);

  function keBaris(hasil: BarisStruk[]): BarisScan[] {
    return hasil.map((b) => {
      const tebakan = tebakProduk(b.nama, produk, alias);
      const p = tebakan === null ? undefined : produkById.get(tebakan);
      return {
        kunci: ++kunciRef.current,
        nama: b.nama,
        mentah: b.mentah,
        productId: p ? String(p.id) : '',
        unitId: p?.units.length ? String(p.units[0].unit_id) : '',
        qty: String(b.qty),
        harga: b.harga ? String(b.harga) : '',
      };
    });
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
    setDiterapkan(null);
    setStokBaru([]);
  }

  async function baca() {
    if (!berkas) {
      setError('Pilih atau jatuhkan foto struk terlebih dahulu.');
      return;
    }
    setError('');
    setDiterapkan(null);
    setStokBaru([]);
    setMemproses(true);
    setProgres(null);
    try {
      const hasilTeks = await bacaTeks(berkas, setProgres);
      setTeks(hasilTeks);
      setPernahBaca(true);
      setBaris(keBaris(parseStruk(hasilTeks)));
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
      setError('Tulis atau tempel teks struk terlebih dahulu.');
      return;
    }
    setError('');
    setDiterapkan(null);
    setStokBaru([]);
    setTeks(isi);
    setPernahBaca(true);
    // Teks yang ditulis kasir cukup berisi nama + qty (harga boleh tidak ada).
    setBaris(keBaris(parseStruk(isi, { tanpaHarga: true })));
  }

  function ubah(kunci: number, patch: Partial<BarisScan>) {
    setBaris((lama) => lama.map((b) => (b.kunci === kunci ? { ...b, ...patch } : b)));
  }

  function tambahBaris() {
    setBaris((lama) => [
      ...lama,
      { kunci: ++kunciRef.current, nama: '', mentah: '', productId: '', unitId: '', qty: '1', harga: '' },
    ]);
  }

  function gantiProduk(b: BarisScan, id: string) {
    const p = id ? produkById.get(Number(id)) : undefined;
    ubah(b.kunci, { productId: id, unitId: p?.units.length ? String(p.units[0].unit_id) : '' });
  }

  function geserQty(b: BarisScan, delta: number) {
    const baru = Math.max(1, parseUang(b.qty) + delta);
    ubah(b.kunci, { qty: String(baru) });
  }

  async function terapkan() {
    setError('');
    setDiterapkan(null);
    const kurang = baris.filter((b) => !b.productId || !b.unitId || parseUang(b.qty) <= 0);
    if (kurang.length) {
      setError(
        `Baris ${kurang.map((b) => baris.indexOf(b) + 1).join(', ')} belum lengkap. Pilih produk, satuan, dan qty lebih dari 0.`,
      );
      return;
    }
    setMengirim(true);
    try {
      // Hanya nama yang berbeda dari nama produk yang disimpan sebagai alias baru.
      const peta = new Map<string, number>();
      for (const b of baris) {
        const namaProduk = produkById.get(Number(b.productId))?.name ?? '';
        if (!b.nama.trim() || b.nama.trim().toLowerCase() === namaProduk.trim().toLowerCase()) continue;
        peta.set(b.nama.trim(), Number(b.productId));
      }

      const res = await api.post<StockInBulkResult>('/stock/in/bulk', {
        items: baris.map((b) => ({
          product_id: Number(b.productId),
          unit_id: Number(b.unitId),
          qty: parseUang(b.qty),
        })),
        // Catatan per batch sengaja tidak dikirim: nilainya tidak pernah tampil di layar
        // scan, jadi kolomnya dibuang dari form.
        note: null,
        aliases: [...peta].map(([a, product_id]) => ({ alias: a, product_id })),
      });

      setDiterapkan(typeof res.applied === 'number' ? res.applied : baris.length);
      const ids = new Set(baris.map((b) => Number(b.productId)));
      await pullSync();
      setStokBaru((await db.cachedStock.toArray()).filter((s) => ids.has(s.product_id)));
      setBaris([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menerapkan stok');
    } finally {
      setMengirim(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">Scan Struk</h1>
          <p className="mt-0.5 text-xs text-slate-600">Foto nota supplier, periksa hasilnya, lalu terapkan ke stok.</p>
        </div>
        <Link
          to="/stok"
          className="inline-flex min-h-sentuh shrink-0 items-center rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          ← Stok
        </Link>
      </div>

      {catatanAlias && <Alert tone="info">{catatanAlias}</Alert>}

      <Card
        title={
          <span className="flex items-center gap-2">
            <span className="h-3.5 w-[3px] rounded-full bg-teal-700" />
            Ambil Foto Struk
          </span>
        }
      >
        <div className="space-y-2.5">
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
              menyeret ? 'border-teal-500 bg-teal-50' : 'border-slate-300 bg-slate-50'
            }`}
          >
            <p className="text-xs text-slate-600">Jatuhkan foto struk di sini, atau</p>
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
            <div className="space-y-1">
              <img
                src={pratinjau}
                alt="Pratinjau struk"
                className="max-h-60 w-full rounded-md border border-slate-200 object-contain"
              />
              <p className="truncate text-[11px] text-slate-500">{berkas?.name}</p>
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
            {memproses ? 'Membaca…' : 'Baca Teks dari Foto'}
          </Button>
        </div>
      </Card>

      {!pernahBaca && error && <Alert>{error}</Alert>}

      <Card
        title={
          <span className="flex items-center gap-2">
            <span className="h-3.5 w-[3px] rounded-full bg-accent-500" />
            Tulis / Tempel Teks Nota
          </span>
        }
      >
        <div className="space-y-2">
          <p className="text-xs text-slate-600">
            Kamera tidak bisa membaca tulisan tangan? Tulis atau tempel teks struk di sini, satu barang per
            baris (harga boleh ikut di baris yang sama).
          </p>
          <Textarea
            value={teksManual}
            onChange={(e) => setTeksManual(e.target.value)}
            placeholder={'2 KAPAL API\n1 INDOMIE GORENG\n3 (r) BENG BENG'}
            aria-label="Teks struk manual"
            rows={5}
          />
          <Button
            ukuran="md"
            variant="secondary"
            className="w-full"
            onClick={prosesTeks}
            disabled={memproses}
          >
            Proses Teks
          </Button>
        </div>
      </Card>

      {teks && (
        <Card title="Teks Hasil Pembacaan" padat>
          <details>
            <summary className="min-h-sentuh cursor-pointer px-3 py-2 text-xs font-medium text-teal-700">
              Lihat teks mentah
            </summary>
            <pre className="mx-3 mb-3 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded border border-slate-200 bg-slate-50 p-2 text-[11px] leading-4 text-slate-700">
              {teks}
            </pre>
          </details>
        </Card>
      )}

      {pernahBaca && (
        <Card
          title={
            <span className="flex items-center gap-2">
              <span className="h-3.5 w-[3px] rounded-full bg-accent-500" />
              Periksa Baris
              <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600">
                {baris.length}
              </span>
            </span>
          }
          actions={
            <Button variant="secondary" ukuran="sm" onClick={tambahBaris}>
              + Baris manual
            </Button>
          }
        >
          <div className="space-y-2">
            {!baris.length && !diterapkan && (
              <Alert tone="info">
                Tidak ada baris yang terbaca. Foto mungkin terlalu gelap, blur, atau tulisan sulit dibaca —
                coba lebih dekat dan terang, tulis/tempel teks di bagian “Tulis / Tempel Teks Nota”, atau
                tambahkan baris manual lewat tombol di atas.
              </Alert>
            )}

            {baris.map((b, i) => {
              const p = b.productId ? produkById.get(Number(b.productId)) : undefined;
              const qty = parseUang(b.qty);
              const harga = parseUang(b.harga);
              return (
                <div
                  key={b.kunci}
                  className={`min-w-0 rounded-md border border-slate-200 border-l-[3px] p-2.5 ${
                    b.productId ? 'border-l-teal-700/70' : 'border-l-accent-500'
                  }`}
                >
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Baris {i + 1}</p>
                      <p className="break-words text-sm font-semibold text-slate-800">
                        {b.nama || b.mentah || 'Baris manual'}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Hapus baris ${i + 1}`}
                      onClick={() => setBaris((lama) => lama.filter((x) => x.kunci !== b.kunci))}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-red-200 bg-white text-base text-red-700 transition-colors hover:border-red-300 hover:bg-red-50 active:bg-red-100"
                    >
                      ✕
                    </button>
                  </div>

                  {!b.productId && (
                    <p className="mb-2 rounded border border-accent-300 bg-accent-50 px-2 py-1.5 text-[11px] font-medium text-slate-900">
                      Produk belum dikenali — pilih produk yang benar.
                    </p>
                  )}

                  <div className="space-y-2">
                    <div>
                      <Label>Produk</Label>
                      <CariSelect
                        value={b.productId}
                        onChange={(v) => gantiProduk(b, v)}
                        options={opsiProduk}
                        ariaLabel={`Produk baris ${i + 1}`}
                        placeholder="Ketik nama atau barcode produk…"
                        kosong="Tidak ada produk yang cocok."
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="min-w-0">
                        <Label>Satuan</Label>
                        <Select value={b.unitId} onChange={(e) => ubah(b.kunci, { unitId: e.target.value })} disabled={!p}>
                          <option value="">Pilih satuan…</option>
                          {(p?.units ?? []).map((u) => (
                            <option key={u.unit_id} value={u.unit_id}>
                              {u.unit_name} (isi {u.isi})
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="min-w-0">
                        <Label>Harga satuan</Label>
                        <InputUang
                          placeholder="0"
                          nilai={b.harga}
                          onNilai={(harga) => ubah(b.kunci, { harga })}
                          className="text-right tabular-nums"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-end justify-between gap-2">
                      <div>
                        <Label>Qty</Label>
                        <div className="flex items-stretch gap-1.5">
                          <Button
                            variant="secondary"
                            aria-label="Kurangi qty"
                            onClick={() => geserQty(b, -1)}
                            className="w-11 shrink-0 px-0 text-lg"
                          >
                            −
                          </Button>
                          <Input
                            inputMode="numeric"
                            className="!w-16 text-center font-semibold tabular-nums"
                            value={b.qty}
                            onChange={(e) => ubah(b.kunci, { qty: e.target.value })}
                          />
                          <Button
                            variant="secondary"
                            aria-label="Tambah qty"
                            onClick={() => geserQty(b, 1)}
                            className="w-11 shrink-0 px-0 text-lg"
                          >
                            +
                          </Button>
                        </div>
                      </div>
                      <p className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">
                        Subtotal <b className="tabular-nums text-slate-800">{rupiah(qty * harga)}</b>
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}

            {error && <Alert>{error}</Alert>}

            {diterapkan !== null && (
              <Alert tone="sukses">
                Berhasil: {diterapkan} baris stok ditambahkan.
                {stokBaru.length > 0 && (
                  <ul className="mt-1 list-disc pl-5 text-xs">
                    {stokBaru.map((s) => (
                      <li key={s.product_id}>
                        {s.name}: <b>{s.display}</b>
                      </li>
                    ))}
                  </ul>
                )}
              </Alert>
            )}
          </div>
        </Card>
      )}

      {!pernahBaca && (
        <Kosong>Ambil foto struk atau tulis/tempel teks struk untuk mulai.</Kosong>
      )}

      {baris.length > 0 && (
        <ActionBar>
          <Button ukuran="lg" className="w-full" onClick={() => void terapkan()} disabled={mengirim}>
            {mengirim ? 'Menerapkan…' : `Terapkan ke Stok (${baris.length})`}
          </Button>
        </ActionBar>
      )}
    </div>
  );
}
