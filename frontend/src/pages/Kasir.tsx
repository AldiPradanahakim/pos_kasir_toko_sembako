import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import LaporanTutupKas from '../components/LaporanTutupKas';
import ScanNotaKasir from '../components/ScanNotaKasir';
import { ActionBar, Alert, Button, Card, Input, InputUang, Kosong, Label, Modal } from '../components/ui';
import { db } from '../db';
import { rupiah, parseUang } from '../lib/format';
import { useShift } from '../lib/shift';
import { useAuth, useUi } from '../store';
import { hitungStok, simpanPenjualan, type KeranjangItem } from '../sync';
import type { Product, ProductUnit, Shift, StockRow } from '../types';

/** Banyak hasil pencarian yang ditampilkan sekaligus di bawah kotak cari. */
const MAKS_HASIL = 8;

/**
 * Nama tuan/nyonya hanya boleh huruf (beserta spasi dan tanda baca nama: . ' -).
 * Kolom ini disaring di layar kasir saja, TIDAK di server: transaksi offline yang sudah
 * antre tidak boleh ditolak server gara-gara nama, karena itu berarti penjualannya hilang.
 */
const BUKAN_HURUF = /[^\p{L}\s.'-]/gu;

/**
 * Harga yang dipakai kasir untuk penjualan eceran (pelanggan biasa): harga ketengan
 * bila sudah diisi (> 0), selain itu harga jual grosir.
 */
function hargaEceran(u: ProductUnit): number {
  const k = u.harga_jual_ketengan;
  return k && k > 0 ? k : u.harga_jual;
}

export default function Kasir() {
  const navigate = useNavigate();
  const user = useAuth((s) => s.user);
  const setMenuTersembunyi = useUi((s) => s.setMenuTersembunyi);
  const perintahKas = useUi((s) => s.perintahKas);
  const mintaKas = useUi((s) => s.mintaKas);

  const products = useLiveQuery(
    () => db.products.filter((p) => p.is_active !== false).toArray(),
    [],
    [] as Product[],
  );
  const stok = useLiveQuery(() => db.cachedStock.toArray(), [], [] as StockRow[]);
  const stokProduk = useMemo(() => new Map(stok.map((s) => [s.product_id, s])), [stok]);
  const produkById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const [cari, setCari] = useState('');
  const [keranjang, setKeranjang] = useState<KeranjangItem[]>([]);
  const [dibayar, setDibayar] = useState('');
  const [namaPelanggan, setNamaPelanggan] = useState('');
  /** true = jumlah dibayar belum diketahui; struk dicetak hanya dengan TOTAL. */
  const [tanpaBayar, setTanpaBayar] = useState(false);
  const [pesan, setPesan] = useState('');
  /** Laporan satu-satunya yang dilihat kasir: hasil tutup kas yang baru saja dia lakukan. */
  const [laporanTutup, setLaporanTutup] = useState<Shift | null>(null);
  /**
   * Selama laporan tutup kas tampil, shift sudah selesai: header mengganti tombol "Menu"
   * dengan "Keluar" (lihat Layout) supaya kasir tidak membuka menu lagi setelah menghitung uang.
   */
  useEffect(() => {
    setMenuTersembunyi(!!laporanTutup);
    return () => setMenuTersembunyi(false);
  }, [laporanTutup, setMenuTersembunyi]);
  const [error, setError] = useState('');
  /** Galat qty dari kotak angka; ditampilkan tepat di bawah tabel keranjang. */
  const [errorQty, setErrorQty] = useState('');
  const [sedangSimpan, setSedangSimpan] = useState(false);
  const [editBaris, setEditBaris] = useState<number | null>(null);
  const [bukaScan, setBukaScan] = useState<'lokal' | 'ai' | null>(null);
  const kotakKeranjang = useRef<HTMLDivElement>(null);

  // Kas harus dibuka dulu: tanpa shift, uang fisik saat tutup kas tidak bisa dibandingkan.
  const { shift, memuat: memuatKas, buka: bukaKas, tutup: tutupKas } = useShift();
  const [modalAwal, setModalAwal] = useState('');
  const [sedangKas, setSedangKas] = useState(false);
  const [errorKas, setErrorKas] = useState('');
  const [dialogTutup, setDialogTutup] = useState(false);
  const [uangFisik, setUangFisik] = useState('');
  const [catatanKas, setCatatanKas] = useState('');

  // Tombol Tutup Kas di drawer HP membuka dialog yang sama di layar ini.
  useEffect(() => {
    if (perintahKas !== 'tutup') return;
    setErrorKas('');
    setDialogTutup(true);
    mintaKas(null);
  }, [perintahKas, mintaKas]);

  /**
   * Barang yang baru ditambahkan selalu jadi baris paling bawah. Tanpa ini, keranjang yang
   * sudah panjang membuat kasir tidak melihat apa pun berubah saat mengetuk hasil pencarian.
   */
  useEffect(() => {
    const el = kotakKeranjang.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [keranjang.length]);

  /**
   * Kotak cari adalah SATU-SATUNYA jalan menambah barang (daftar produk dihapus atas
   * permintaan pemilik). Hasilnya muncul sebagai daftar di bawah kotak cari; sekali ketuk
   * pada satuan yang diinginkan, barang langsung masuk keranjang.
   */
  const hasil = useMemo(() => {
    const q = cari.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter((p) => p.name.toLowerCase().includes(q) || (p.category_name ?? '').toLowerCase().includes(q))
      .slice(0, MAKS_HASIL);
  }, [cari, products]);

  const total = keranjang.reduce((s, it) => s + it.harga * it.qty, 0);
  /** Total barang (jenis/baris) dan total qty seluruh keranjang, ditampilkan di kartu pembayaran. */
  const totalQty = keranjang.reduce((s, it) => s + it.qty, 0);
  const dibayarAngka = parseUang(dibayar);
  const kembalian = tanpaBayar ? 0 : dibayarAngka - total;

  /**
   * Penjagaan stok di sisi kasir. Server tetap penjaga terakhir (menolak 422), tapi kalau
   * tidak dicek di sini keranjang sudah berubah padahal transaksinya nanti ditolak.
   * `kecualiBaris` = indeks baris yang sedang dihitung ulang, supaya qty lamanya tidak
   * dihitung dua kali sebagai pemakaian.
   */
  function sisaBaseStok(productId: number, kecualiBaris: number | null): number | null {
    const row = stokProduk.get(productId);
    // Stok belum tersalin (perangkat baru/offline): jangan blokir, server yang memutuskan.
    if (!row) return null;
    const dipakai = keranjang.reduce(
      (s, it, i) => (i === kecualiBaris || it.product_id !== productId ? s : s + it.isi * it.qty),
      0,
    );
    return row.stok_base - dipakai;
  }

  /** Sisa stok untuk ditampilkan di hasil pencarian, dalam satuan hitung server. */
  function sisaStok(productId: number): { teks: string; habis: boolean } {
    const row = stokProduk.get(productId);
    const sisa = sisaBaseStok(productId, null);
    if (!row || sisa === null) return { teks: 'stok belum tersalin', habis: false };
    // Yang ditampilkan adalah SISA (stok dikurangi isi keranjang), bukan stok total:
    // menulis total membuat kasir mengira masih bisa menambah lalu ditolak pesan galat.
    return {
      teks: hitungStok(sisa, row, produkById.get(productId)?.units ?? []).display_hitung ?? row.display,
      habis: sisa <= 0 && row.izin_minus !== true,
    };
  }

  function pesanStokTidakCukup(
    productId: number,
    name: string,
    kebutuhanBase: number,
    kecualiBaris: number | null,
  ): string {
    const row = stokProduk.get(productId);
    const sisa = sisaBaseStok(productId, kecualiBaris);
    if (!row || sisa === null) return '';
    if (sisa - kebutuhanBase >= 0 || row.izin_minus === true) return '';
    return `Stok "${name}" tidak cukup (sisa ${sisa}, butuh ${kebutuhanBase}). Minta superadmin memberi izin jual stok kosong.`;
  }

  /**
   * Masukkan barang ke keranjang sekaligus. Dipakai kotak cari (satu barang) dan Scan Nota
   * (banyak baris), supaya aturan harga, penjagaan stok, dan penggabungan baris hanya ada
   * di satu tempat. Seluruh batch dihitung terhadap keranjang yang sama, jadi tiga baris
   * dari nota tidak bisa lolos penjagaan stok masing-masing.
   * `ditolak` = indeks `pilihan` yang tidak masuk, dipakai Scan Nota untuk menandai baris.
   */
  function masukkanKeKeranjang(pilihan: { productId: number; unitId: number; qty: number; harga?: number }[]): {
    ok: number;
    gagal: string[];
    ditolak: number[];
  } {
    const gagal: string[] = [];
    const ditolak: number[] = [];
    const next = [...keranjang];
    /** Pemakaian stok dasar yang sudah direncanakan batch ini, per produk. */
    const rencana = new Map<number, number>();
    let ok = 0;

    pilihan.forEach((s, i) => {
      const p = produkById.get(s.productId);
      const u = p?.units.find((x) => x.unit_id === s.unitId);
      if (!p || !u) {
        gagal.push(`Baris ${i + 1}: produk atau satuannya tidak ditemukan.`);
        ditolak.push(i);
        return;
      }
      const harga = s.harga !== undefined && Number.isInteger(s.harga) && s.harga >= 0 ? s.harga : hargaEceran(u);
      if (!Number.isInteger(harga) || harga < 0) {
        gagal.push(`Harga jual "${p.name}" (${u.unit_name}) belum diisi.`);
        ditolak.push(i);
        return;
      }
      if (!Number.isInteger(s.qty) || s.qty <= 0) {
        gagal.push(`Qty "${p.name}" harus bilangan bulat lebih dari 0.`);
        ditolak.push(i);
        return;
      }

      const row = stokProduk.get(p.id);
      if (row && row.izin_minus !== true) {
        const dipakai = keranjang.reduce((t, it) => (it.product_id === p.id ? t + it.isi * it.qty : t), 0);
        const sisa = row.stok_base - dipakai - (rencana.get(p.id) ?? 0);
        const butuh = u.isi * s.qty;
        if (sisa - butuh < 0) {
          gagal.push(
            `Stok "${p.name}" tidak cukup (sisa ${hitungStok(sisa, row, p.units).display_hitung ?? row.display}, butuh ${hitungStok(butuh, row, p.units).display_hitung ?? butuh}). Minta superadmin memberi izin jual stok kosong.`,
          );
          ditolak.push(i);
          return;
        }
      }

      const idx = next.findIndex(
        (x) => x.product_id === p.id && x.unit_id === u.unit_id && x.harga === harga,
      );
      if (idx >= 0) next[idx] = { ...next[idx], qty: next[idx].qty + s.qty };
      else
        next.push({
          product_id: p.id,
          name: p.name,
          unit_id: u.unit_id,
          unit_name: u.unit_name,
          isi: u.isi,
          qty: s.qty,
          harga,
          harga_asli: harga,
          alasan_ubah_harga: '',
        });
      rencana.set(p.id, (rencana.get(p.id) ?? 0) + u.isi * s.qty);
      ok++;
    });

    if (ok) {
      setKeranjang(next);
      setError('');
    }
    return { ok, gagal, ditolak };
  }

  /** Tambah satu satuan produk; baris dengan produk + satuan + harga sama digabung qty-nya. */
  function tambahItem(p: Product, u: ProductUnit, harga?: number) {
    const hasil = masukkanKeKeranjang([{ productId: p.id, unitId: u.unit_id, qty: 1, harga }]);
    if (!hasil.ok) {
      setError(hasil.gagal[0] ?? `"${p.name}" tidak bisa ditambahkan.`);
      return;
    }
    setCari('');
    setPesan(`Ditambahkan: ${p.name} (${u.unit_name})`);
  }

  /** Enter di kotak cari = tambah hasil paling atas (satuannya yang terkecil, mis. pcs). */
  function tambahHasilTeratas() {
    const p = hasil[0];
    const u = p?.units[0];
    if (p && u) tambahItem(p, u);
  }

  /** Ganti qty satu baris langsung dari angka yang diketik kasir. false = ditolak. */
  function ubahQtyKe(idx: number, q: number): boolean {
    const it = keranjang[idx];
    if (!it) return false;
    if (!Number.isInteger(q) || q < 1) return false;
    const tolak = pesanStokTidakCukup(it.product_id, it.name, it.isi * q, idx);
    if (tolak) {
      // Tampilkan tepat di bawah tabel: kasir tidak perlu menggulir ke kartu pembayaran
      // untuk tahu kenapa angkanya kembali ke qty sebelumnya.
      setErrorQty(tolak);
      return false;
    }
    setErrorQty('');
    setError('');
    setKeranjang((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], qty: q };
      return next;
    });
    return true;
  }

  /** Simpan satu baris dari pop up: qty dan harga sekaligus. */
  function simpanBaris(idx: number, qty: number, harga: number) {
    const it = keranjang[idx];
    if (!it) return;
    const tolak = pesanStokTidakCukup(it.product_id, it.name, it.isi * qty, idx);
    if (tolak) {
      setError(tolak);
      return;
    }
    setError('');
    setKeranjang((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], qty, harga };
      return next;
    });
    setEditBaris(null);
  }

  function hapusBaris(idx: number) {
    setKeranjang((prev) => prev.filter((_, i) => i !== idx));
    setEditBaris(null);
    setErrorQty('');
  }

  /**
   * Simpan transaksi. `cetak` hanya menentukan apakah dialog cetak dibuka setelahnya ,
   * keduanya tetap menyimpan transaksi (lokal + antrean sinkron).
   */
  async function simpan(cetak: boolean) {
    setError('');
    if (!keranjang.length) {
      setError('Keranjang masih kosong.');
      return;
    }
    for (const it of keranjang) {
      if (!Number.isInteger(it.qty) || it.qty <= 0) {
        setError(`Qty "${it.name}" harus bilangan bulat lebih dari 0.`);
        return;
      }
      if (!Number.isInteger(it.harga) || it.harga < 0) {
        setError(`Harga "${it.name}" harus bilangan bulat dan tidak negatif.`);
        return;
      }
    }
    // Saat "tanpa bayar" aktif, jumlah yang diterima belum diketahui: transaksi dicatat
    // tunai penuh (dibayar = total) dan struk hanya mencetak TOTAL tanpa rincian bayar.
    const dibayarSimpan = tanpaBayar ? total : dibayarAngka;
    if (!tanpaBayar && dibayarAngka < total) {
      setError('Jumlah dibayar kurang dari total.');
      return;
    }

    setSedangSimpan(true);
    try {
      const { uuid } = await simpanPenjualan({
        items: keranjang,
        metode_bayar: 'tunai',
        dibayar: dibayarSimpan,
        kasir: user?.name ?? user?.username ?? '-',
        nama_pelanggan: namaPelanggan,
      });
      setKeranjang([]);
      setDibayar('');
      setNamaPelanggan('');
      setTanpaBayar(false);
      setPesan('');
      const q = new URLSearchParams();
      if (cetak) q.set('cetak', '1');
      if (tanpaBayar) q.set('tanpaBayar', '1');
      const qs = q.toString();
      navigate(`/kasir/struk/${uuid}${qs ? `?${qs}` : ''}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menyimpan transaksi');
    } finally {
      setSedangSimpan(false);
    }
  }

  const bisaSimpan = !sedangSimpan && keranjang.length > 0;

  async function simpanBukaKas() {
    const modal = parseUang(modalAwal);
    if (!Number.isInteger(modal) || modal < 0) {
      setErrorKas('Modal awal harus angka, boleh 0.');
      return;
    }
    setSedangKas(true);
    setErrorKas('');
    try {
      await bukaKas(modal);
      setModalAwal('');
      setLaporanTutup(null);
    } catch (e) {
      setErrorKas(e instanceof Error ? e.message : 'Gagal membuka kas');
    } finally {
      setSedangKas(false);
    }
  }

  async function simpanTutupKas() {
    const fisik = parseUang(uangFisik);
    if (!Number.isInteger(fisik) || fisik < 0) {
      setErrorKas('Uang fisik harus angka, boleh 0.');
      return;
    }
    setSedangKas(true);
    setErrorKas('');
    try {
      const hasil = await tutupKas(fisik, catatanKas);
      setDialogTutup(false);
      setUangFisik('');
      setCatatanKas('');
      // Laporan tutup kas tampil di layar ini SEKALI, di tempat kartu "Buka Kas": inilah
      // saat uang 80.000 jadi 100.000 dicocokkan (modal, seharusnya, fisik, selisih).
      // Riwayat kas seluruh kasir khusus superadmin, jadi kasir tidak diarahkan ke sana.
      setLaporanTutup(hasil);
    } catch (e) {
      setErrorKas(e instanceof Error ? e.message : 'Gagal menutup kas');
    } finally {
      setSedangKas(false);
    }
  }

  /** Baris yang sedang dibuka pop up-nya; null kalau tidak ada (atau barisnya sudah hilang). */
  const idxEdit = editBaris !== null && keranjang[editBaris] ? editBaris : null;

  /**
   * Dua tombol simpan/cetak. Jumlah kolomnya berbeda menurut tempat: di baris lengket HP
   * selalu dua kolom (mendatar, hemat tinggi), sedangkan di kartu pembayaran baru dua kolom
   * sejak `lg`, di kolom sempit 768px teks "Simpan Struk" tidak muat satu baris.
   */
  const tombolSimpan = (kolom: string) => (
    <div className={`grid gap-2 ${kolom}`}>
      <Button ukuran="lg" variant="secondary" disabled={!bisaSimpan} onClick={() => void simpan(false)}>
        {sedangSimpan ? 'Menyimpan…' : 'Simpan Struk'}
      </Button>
      <Button ukuran="lg" disabled={!bisaSimpan} onClick={() => void simpan(true)}>
        {sedangSimpan ? 'Menyimpan…' : 'Cetak Struk'}
      </Button>
    </div>
  );

  return (
    // Tata letak kasir gaya minimarket: kiri = pelanggan, kotak cari, lalu tabel keranjang
    // yang besar; kanan = total & pembayaran. Halaman ini tidak menggulir sejak tablet ,
    // yang bergulir hanya daftar hasil cari dan tabel keranjang.
    // Saat kas belum dibuka (termasuk setelah tutup kas) halaman ini HARUS bisa digulir:
    // laporan tutup kas lebih tinggi dari layar, sedangkan tata letak kasir mengunci tinggi
    // 100dvh. Tanpa `md:overflow-y-auto` bagian bawah laporan terpotong dan tak terjangkau.
    <div
      className={`flex flex-col gap-3 md:min-h-0 md:flex-1 ${!shift ? 'md:overflow-y-auto' : ''}`}
    >
      {/* Kas belum dibuka: jangan biarkan jual dulu, uang fisik nanti tidak bisa dicocokkan. */}
      {memuatKas ? (
        <Card>
          <Kosong>Memuat status kas…</Kosong>
        </Card>
      ) : !shift && laporanTutup ? (
        // Shift baru saja ditutup: yang tampil HANYA laporannya. Kartu "Buka Kas" muncul
        // lagi setelah laporan ditutup, supaya kasir tidak mengira masih ada yang harus
        // dikerjakan di shift yang sudah selesai.
        <LaporanTutupKas shift={laporanTutup} onTutup={() => setLaporanTutup(null)} />
      ) : !shift ? (
        <Card className="mx-auto w-full max-w-md">
          <div className="mb-3 flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-teal-50 text-sm font-bold text-teal-800">
              K
            </span>
            <div className="min-w-0">
              <h1 className="text-lg font-semibold leading-6 tracking-tight text-slate-900">Buka Kas</h1>
              <p className="text-xs text-slate-600">Modal awal di laci sebelum transaksi pertama.</p>
            </div>
          </div>
          <div className="space-y-3">
            <div>
              <Label>Modal awal</Label>
              <InputUang
                nilai={modalAwal}
                onNilai={setModalAwal}
                placeholder="0"
                className="text-right text-lg font-semibold"
              />
            </div>
            {errorKas && <Alert>{errorKas}</Alert>}
            <Button ukuran="lg" className="w-full" disabled={sedangKas} onClick={() => void simpanBukaKas()}>
              {sedangKas ? 'Membuka…' : 'Buka Kas'}
            </Button>
          </div>
        </Card>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 shadow-kartu">
          <div className="flex min-w-0 items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full bg-teal-600" />
            <div className="min-w-0">
              <p className="text-sm font-semibold leading-5 tracking-tight text-slate-900">Kasir</p>
              <p className="truncate text-[11px] leading-4 text-slate-600">
                Kas dibuka {new Date(shift.dibuka_pada).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} ·
                modal <b className="text-slate-800">{rupiah(shift.modal_awal)}</b>
                {shift.kas_seharusnya !== undefined && (
                  <> · laci <b className="text-slate-800">{rupiah(shift.kas_seharusnya)}</b></>
                )}
              </p>
            </div>
          </div>
          <Button variant="secondary" ukuran="sm" onClick={() => setDialogTutup(true)}>
            Tutup Kas
          </Button>
        </div>
      )}

      {shift && (
      <>
      <div className="grid min-w-0 grid-cols-1 gap-3 md:min-h-0 md:flex-1 md:grid-cols-[minmax(0,1fr)_minmax(0,300px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)] xl:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
        {/* ---------- Kolom kiri: tuan/nyonya, cari barang, keranjang ---------- */}
        <div className="flex min-w-0 flex-col gap-3 md:min-h-0">
          {/* Cari barang, nama tuan/nyonya, jumlah keranjang, dan Kosongkan jadi SATU baris.
              Dulu empat blok terpisah (dua kartu + judul kartu keranjang); tingginya
              menghabiskan ruang yang seharusnya dipakai tabel keranjang. */}
          <Card className="shrink-0" padat>
            <div className="flex flex-wrap items-center gap-2 p-2">
              {/* Daftar hasil sengaja menumpuk di atas keranjang (absolute), bukan mendorongnya:
                  tinggi tabel keranjang tidak berubah-ubah setiap kali kasir mengetik. */}
              <div className="relative min-w-0 w-full xl:w-auto xl:min-w-[13rem] xl:flex-1">
                <Input
                  type="search"
                  value={cari}
                  aria-label="Cari barang"
                  placeholder="Cari barang (nama / kategori)…"
                  onChange={(e) => setCari(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      tambahHasilTeratas();
                    }
                  }}
                />

                {cari.trim() !== '' && (
                  <div className="absolute inset-x-0 top-full z-20 mt-1 max-h-[50vh] overflow-y-auto rounded-md border border-slate-200 bg-white shadow-kartu">
                    {hasil.map((p) => {
                      const sisaProduk = sisaStok(p.id);
                      return (
                        <div key={p.id} className="border-b border-slate-100 px-2.5 py-2 last:border-0">
                          <div className="flex items-baseline justify-between gap-2">
                            <p className="truncate text-sm font-semibold text-slate-800">{p.name}</p>
                            <span className="shrink-0 text-[11px] text-slate-500">
                              {p.category_name ?? 'Tanpa kategori'}
                            </span>
                          </div>
                          {/* Sisa stok dalam satuan hitung supaya kasir tahu sebelum mengetuk.
                              Tombolnya tetap bisa diketuk: menolak lewat pesan galat lebih jelas
                              daripada tombol mati tanpa alasan. */}
                          <p className="mt-0.5 text-[11px]">
                            <span className={sisaProduk.habis ? 'font-semibold text-red-700' : 'text-slate-600'}>
                              Sisa {sisaProduk.teks}
                              {sisaProduk.habis ? ' · stok kosong' : ''}
                            </span>
                          </p>
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            {p.units.map((u) => {
                              const ketengan = u.harga_jual_ketengan && u.harga_jual_ketengan > 0 ? u.harga_jual_ketengan : 0;
                              const adaKetengan = ketengan > 0 && ketengan !== u.harga_jual;
                              return (
                                <span key={u.unit_id} className="contents">
                                  <button
                                    type="button"
                                    aria-label={`Tambah ${p.name} ${u.unit_name} harga grosir ${rupiah(u.harga_jual)}`}
                                    onClick={() => tambahItem(p, u, u.harga_jual)}
                                    className="min-h-sentuh rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-900 transition-colors hover:border-teal-400 active:bg-teal-100"
                                  >
                                    {u.unit_name} · <b className="font-bold tabular-nums">{rupiah(u.harga_jual)}</b>
                                    <span className="ml-1 font-normal text-teal-800/70">harga grosir</span>
                                  </button>
                                  {adaKetengan && (
                                    <button
                                      type="button"
                                      aria-label={`Tambah ${p.name} ${u.unit_name} harga ketengan ${rupiah(ketengan)}`}
                                      onClick={() => tambahItem(p, u, ketengan)}
                                      className="min-h-sentuh rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-900 transition-colors hover:border-teal-400 active:bg-teal-100"
                                    >
                                      {u.unit_name} · <b className="font-bold tabular-nums">{rupiah(ketengan)}</b>
                                      <span className="ml-1 font-normal text-teal-800/70">harga ketengan</span>
                                    </button>
                                  )}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                    {!hasil.length && <Kosong>Tidak ada produk yang cocok.</Kosong>}
                  </div>
                )}
              </div>

              <Input
                value={namaPelanggan}
                onChange={(e) => setNamaPelanggan(e.target.value.replace(BUKAN_HURUF, ''))}
                aria-label="Nama tuan/nyonya (opsional)"
                placeholder="Tuan/Nyonya"
                maxLength={100}
                className="sm:w-36 sm:shrink-0 lg:w-36 xl:w-44"
              />

              {/* Jalan kedua mengisi keranjang: nota belanja pelanggan dipindai sekali, bukan
                  dicari satu per satu. Di layar sempit ia turun satu baris bersama nama
                  pelanggan, supaya kotak cari tetap selebar kolom (di 768px kolom kirinya
                  hanya ~400px; memaksa sebaris membuat kotak cari tinggal 130px). */}
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  className="shrink-0"
                  onClick={() => setBukaScan('ai')}
                  aria-haspopup="dialog"
                >
                  Scan Nota (AI)
                </Button>
              </div>

              <div className="ml-auto flex shrink-0 items-center gap-2">
                {/* Dihitung hanya kalau barisnya masih muat: di 768px penghitung ini
                    memaksa nama tuan/nyonya turun ke baris kedua dan memakan tinggi tabel. */}
                <span className="hidden whitespace-nowrap rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 lg:inline">
                  {keranjang.length} barang
                </span>
                {keranjang.length > 0 && (
                  <Button
                    variant="ghost"
                    ukuran="sm"
                    className="!text-red-600 hover:!bg-red-50 hover:!text-red-700"
                    onClick={() => {
                      setKeranjang([]);
                      setErrorQty('');
                    }}
                  >
                    Kosongkan
                  </Button>
                )}
              </div>

              {/* Umpan balik untuk pembaca layar saja: barangnya sudah terlihat muncul di
                  keranjang, jadi teks konfirmasi ini tidak perlu memakan tinggi layar. */}
              <p className="sr-only" role="status">
                {pesan}
              </p>
            </div>
          </Card>

          <Card
            className="flex min-h-0 flex-col md:flex-1"
            padat
            isiClassName="flex min-h-0 flex-col md:flex-1"
          >
            {/* Tanpa padding atas: `sticky top-0` menempel di tepi kotak gulir, jadi baris yang
                lewat tidak terlihat menyembul di celah antara judul kolom dan tepi kartu. */}
            <div
              ref={kotakKeranjang}
              className="max-h-[45vh] min-h-0 flex-1 overflow-y-auto px-2 pb-2 md:max-h-none"
            >
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-500">
                    {/* Judul kolom menempel di atas kotak gulirnya: kasir tetap tahu kolom mana
                        yang sedang dilihat walau isi keranjangnya panjang. */}
                    <th className="sticky top-0 z-10 border-b border-slate-200 bg-white pb-1.5 pt-2 pl-1 pr-2 font-semibold">Barang</th>
                    <th className="sticky top-0 z-10 w-[72px] border-b border-slate-200 bg-white px-2 pb-1.5 pt-2 text-center font-semibold">Qty</th>
                    <th className="sticky top-0 z-10 hidden border-b border-slate-200 bg-white px-2 pb-1.5 pt-2 text-right font-semibold lg:table-cell">Harga</th>
                    <th className="sticky top-0 z-10 hidden border-b border-slate-200 bg-white px-2 pb-1.5 pt-2 text-right font-semibold sm:table-cell">Subtotal</th>
                    <th className="sticky top-0 z-10 w-[56px] border-b border-slate-200 border-l border-l-slate-200 bg-slate-50/80 px-1 pb-1.5 pt-2 text-center font-semibold">Hapus</th>
                  </tr>
                </thead>
                <tbody>
                  {keranjang.map((it, idx) => (
                    <tr key={`${it.product_id}-${it.unit_id}`} className="h-12">
                      <td className="max-w-0 w-full border-b border-slate-100 py-0 pl-1 pr-2">
                        <div className="flex items-center gap-2">
                          {/* Nomor baris: memudahkan kasir menyebut barang ke-N saat antre panjang. */}
                          <span className="w-5 shrink-0 text-right text-[11px] tabular-nums text-slate-400">{idx + 1}</span>
                          <button
                            type="button"
                            onClick={() => setEditBaris(idx)}
                            title={it.alasan_ubah_harga ? `Alasan ubah harga: ${it.alasan_ubah_harga}` : undefined}
                            className="flex h-12 min-w-0 flex-1 items-center gap-1.5 text-left"
                          >
                            <span className="min-w-0 truncate font-medium text-slate-800">{it.name}</span>
                            <span className="shrink-0 text-[11px] text-slate-500">{it.unit_name}</span>
                            {it.harga !== it.harga_asli && (
                              <span className="shrink-0 rounded-full border border-accent-300 bg-accent-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-900">
                                harga diubah
                              </span>
                            )}
                          </button>
                        </div>
                        {/* Di HP kolom Subtotal tidak muat, jadi subtotalnya turun ke baris kedua
                            di bawah nama barang alih-alih memotong lebar nama. */}
                        <span className="block pl-7 text-[11px] font-semibold tabular-nums text-slate-600 sm:hidden">
                          {rupiah(it.harga * it.qty)}
                        </span>
                      </td>
                      {/* Qty tetap input angka native. Kotak dan kolomnya dipisah jelas dari
                          tombol Hapus supaya tidak mudah salah ketuk. */}
                      <td className="border-b border-slate-100 px-2 py-1.5">
                        <input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          step={1}
                          aria-label={`Qty ${it.name}`}
                          key={`${idx}-${it.qty}`}
                          defaultValue={it.qty}
                          onFocus={(e) => e.currentTarget.select()}
                          onBlur={(e) => {
                            const q = Number(e.currentTarget.value);
                            if (Number.isInteger(q) && q >= 1) {
                              if (q !== it.qty && !ubahQtyKe(idx, q)) e.currentTarget.value = String(it.qty);
                            } else {
                              e.currentTarget.value = String(it.qty);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.currentTarget.blur();
                            if (e.key === 'Escape') {
                              e.currentTarget.value = String(it.qty);
                              e.currentTarget.blur();
                            }
                          }}
                          className="mx-auto block h-11 w-12 rounded-md border border-slate-300 bg-white text-center text-sm font-semibold tabular-nums text-slate-800 outline-none transition focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                        />
                      </td>
                      <td className="hidden whitespace-nowrap border-b border-slate-100 px-2 py-0 text-right tabular-nums text-slate-600 lg:table-cell">
                        {rupiah(it.harga)}
                      </td>
                      <td className="hidden whitespace-nowrap border-b border-slate-100 px-2 py-0 text-right font-semibold tabular-nums text-slate-800 sm:table-cell">
                        {rupiah(it.harga * it.qty)}
                      </td>
                      <td className="border-b border-l border-l-slate-200 border-b-slate-100 bg-slate-50/60 px-1 py-1.5 text-center">
                        <button
                          type="button"
                          aria-label={`Hapus ${it.name}`}
                          onClick={() => hapusBaris(idx)}
                          className="mx-auto flex h-11 w-11 items-center justify-center rounded-md border border-red-200 bg-white text-base text-red-700 transition-colors hover:border-red-300 hover:bg-red-50 active:bg-red-100"
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {errorQty && (
                <p
                  role="alert"
                  className="mt-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
                >
                  {errorQty}
                </p>
              )}
              {!keranjang.length && <Kosong>Keranjang kosong. Cari barang di atas.</Kosong>}
            </div>
          </Card>
        </div>

        {/* ---------- Kolom kanan: total & pembayaran ---------- */}
        <div className="flex min-w-0 flex-col gap-3 md:min-h-0">
          <Card title="Pembayaran" className="shrink-0">
            <div className="space-y-3">
              <div className="rounded-lg bg-teal-700 px-3.5 py-3 text-right">
                <p className="text-[11px] font-medium uppercase tracking-wide text-teal-50">Total Pembayaran</p>
                <p className="break-all text-2xl font-bold leading-8 tabular-nums text-white sm:text-3xl">{rupiah(total)}</p>
              </div>

              {/* Total barang & qty dipisah dari kotak total: ini angka yang dicocokkan
                  kasir dengan belanjaan pembeli sebelum menagih, jadi harus terbaca
                  sebagai dua angka sendiri, bukan teks kecil di atas nominal. */}
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                  <p className="text-[11px] text-slate-600">Jumlah barang</p>
                  <p className="text-base font-bold tabular-nums text-slate-800">{keranjang.length}</p>
                </div>
                <div className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                  <p className="text-[11px] text-slate-600">Total qty</p>
                  <p className="text-base font-bold tabular-nums text-slate-800">{totalQty}</p>
                </div>
              </div>

              <div>
                <Label>Dibayar</Label>
                {tanpaBayar ? (
                  <p className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-600">
                    Struk tanpa rincian bayar.
                  </p>
                ) : (
                  <InputUang
                    aria-label="Jumlah dibayar"
                    placeholder="0"
                    nilai={dibayar}
                    onNilai={setDibayar}
                    enterKeyHint="done"
                    className="text-right text-xl font-bold tabular-nums sm:text-2xl"
                  />
                )}
                {/* Struk hanya memuat TOTAL: pelanggan belum memberi uang / jumlahnya belum
                    diketahui. Dicatat tunai penuh, tanpa baris Dibayar & Kembalian di struk. */}
                <button
                  type="button"
                  aria-pressed={tanpaBayar}
                  onClick={() => {
                    setTanpaBayar(!tanpaBayar);
                    if (!tanpaBayar) setDibayar('');
                  }}
                  className={`mt-2 min-h-sentuh w-full rounded-md border px-3 py-2 text-xs font-semibold transition-colors ${
                    tanpaBayar
                      ? 'border-accent-400 bg-accent-50 text-slate-900'
                      : 'border-slate-300 bg-white text-slate-600 hover:border-slate-400 hover:bg-slate-50'
                  }`}
                >
                  {tanpaBayar
                    ? 'Tanpa bayar aktif — cetak hanya TOTAL'
                    : 'Cetak tanpa bayar (pelanggan belum bayar)'}
                </button>
              </div>

              {tanpaBayar ? (
                <p className="rounded-md border border-accent-300 bg-accent-50 px-3 py-2 text-xs font-medium text-slate-900">
                  Struk dicetak tanpa baris Dibayar &amp; Kembalian.
                </p>
              ) : (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
                  <span className="text-xs font-medium text-slate-600">Kembalian</span>
                  <span className={`text-2xl font-bold tabular-nums ${kembalian < 0 ? 'text-red-700' : 'text-slate-900'}`}>
                    {rupiah(keranjang.length ? kembalian : 0)}
                  </span>
                </div>
              )}

              {error && <Alert>{error}</Alert>}

              {/* Di tablet/desktop tombol aksi ada di kartu ini; di HP dipindah ke baris
                  lengket di bawah supaya selalu terjangkau. */}
              <div className="hidden md:block">{tombolSimpan('grid-cols-1 lg:grid-cols-2')}</div>
            </div>
          </Card>
        </div>
      </div>

      <ActionBar className="md:hidden">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="min-w-0">
            <span className="block text-[11px] text-slate-600">
              {keranjang.length} barang · {totalQty} qty
            </span>
            <b className="text-lg font-bold tabular-nums text-slate-900">{rupiah(total)}</b>
          </span>
          {tanpaBayar ? (
            <span className="rounded-full border border-accent-300 bg-accent-50 px-2 py-0.5 text-[11px] font-medium text-slate-900">
              Tanpa bayar
            </span>
          ) : (
            <span className="text-right text-slate-600">
              <span className="block text-[11px]">Kembalian</span>
              <b className={`text-lg font-bold tabular-nums ${kembalian < 0 ? 'text-red-700' : 'text-slate-900'}`}>
                {rupiah(keranjang.length ? kembalian : 0)}
              </b>
            </span>
          )}
        </div>
        <div className="mt-2">{tombolSimpan('grid-cols-2')}</div>
      </ActionBar>
      </>
      )}

      <ScanNotaKasir
        open={bukaScan !== null}
        awalMode={bukaScan ?? 'lokal'}
        onTutup={() => setBukaScan(null)}
        produk={products}
        onMasukkan={(pilihan) => {
          const hasil = masukkanKeKeranjang(pilihan);
          if (hasil.ok) {
            setPesan(`${hasil.ok} barang dari nota dimasukkan ke keranjang.`);
            setCari('');
          }
          return hasil;
        }}
      />

      {dialogTutup && (
        <Modal open title="Tutup Kas" onClose={() => setDialogTutup(false)} width="max-w-md">
          <div className="space-y-3">
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
              <p className="flex justify-between">
                <span className="text-slate-600">Modal awal</span>
                <span className="tabular-nums">{rupiah(shift?.modal_awal ?? 0)}</span>
              </p>
              <p className="mt-1 flex justify-between">
                <span className="text-slate-600">Uang masuk (tunai)</span>
                <span className="tabular-nums text-teal-800">+ {rupiah(shift?.kas_masuk ?? 0)}</span>
              </p>
              <p className="mt-1 flex justify-between border-t border-slate-200 pt-1 font-semibold">
                <span>Seharusnya di laci</span>
                <span className="tabular-nums">{rupiah(shift?.kas_seharusnya ?? 0)}</span>
              </p>
            </div>
            <div>
              <Label>Uang fisik dihitung</Label>
              <InputUang
                nilai={uangFisik}
                onNilai={setUangFisik}
                placeholder="0"
                className="text-right text-lg font-semibold"
              />
              {uangFisik !== '' && (
                <p className={`mt-1 text-xs font-semibold ${parseUang(uangFisik) - (shift?.kas_seharusnya ?? 0) < 0 ? 'text-red-700' : 'text-teal-800'}`}>
                  Selisih {rupiah(parseUang(uangFisik) - (shift?.kas_seharusnya ?? 0))}
                </p>
              )}
            </div>
            <div>
              <Label>Catatan (opsional)</Label>
              <Input value={catatanKas} onChange={(e) => setCatatanKas(e.target.value)} placeholder="mis. uang kembalian kurang" />
            </div>
            {errorKas && <Alert>{errorKas}</Alert>}
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <Button variant="secondary" ukuran="lg" onClick={() => setDialogTutup(false)}>
                Batal
              </Button>
              <Button ukuran="lg" disabled={sedangKas} onClick={() => void simpanTutupKas()}>
                {sedangKas ? 'Menutup…' : 'Tutup Kas'}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {idxEdit !== null && (
        <DialogBaris
          item={keranjang[idxEdit]}
          onBatal={() => setEditBaris(null)}
          onHapus={() => hapusBaris(idxEdit)}
          onSimpan={(qty, harga) => simpanBaris(idxEdit, qty, harga)}
        />
      )}
    </div>
  );
}

/**
 * Pop up satu baris keranjang. Dulu editor ini dirender sebagai baris tambahan DI DALAM
 * tabel, sehingga tabel melompat dan tinggi yang tersisa untuk daftar barang berkurang
 * banyak tiap kali kasir menyentuh qty atau nama barang.
 */
function DialogBaris({
  item,
  onSimpan,
  onHapus,
  onBatal,
}: {
  item: KeranjangItem;
  onSimpan: (qty: number, harga: number) => void;
  onHapus: () => void;
  onBatal: () => void;
}) {
  const [qty, setQty] = useState(item.qty);
  const [harga, setHarga] = useState(String(item.harga));
  const nilai = parseUang(harga);
  const bolehSimpan = Number.isInteger(nilai) && nilai >= 0 && qty >= 1;

  return (
    <Modal open title={item.name} onClose={onBatal} width="max-w-md">
      <div className="space-y-3">
        <div>
          <Label>Qty ({item.unit_name})</Label>
          <Input
            aria-label="Qty"
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={qty}
            onChange={(e) => setQty(Number.parseInt(e.target.value, 10) || 0)}
            onFocus={(e) => e.currentTarget.select()}
            className="!w-28 text-center text-lg font-semibold"
          />
          {qty < 1 && <p className="mt-1 text-xs text-red-700">Qty minimal 1.</p>}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div>
            <Label>Harga baru</Label>
            <InputUang nilai={harga} onNilai={setHarga} />
          </div>
          <div>
            <Label>Harga normal</Label>
            <Input value={rupiah(item.harga_asli)} disabled />
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" ukuran="lg" className="!text-red-600 hover:!bg-red-50 hover:!text-red-700 sm:mr-auto" onClick={onHapus}>
            Hapus barang
          </Button>
          <Button variant="secondary" ukuran="lg" onClick={onBatal}>
            Batal
          </Button>
          <Button
            ukuran="lg"
            disabled={!bolehSimpan}
            onClick={() => onSimpan(qty, nilai)}
          >
            Simpan
          </Button>
        </div>
      </div>
    </Modal>
  );
}
