import type { DbReceipt } from '../db';
import type { SettingsMap } from '../types';
import { barisPelangganStruk, formatTanggalJam, labelMetode, qtySatuanStruk, rupiah } from './format';

/**
 * Render struk 58mm menjadi byte ESC/POS untuk printer thermal (mis. RPP02N).
 * Lebar 58mm = 32 kolom karakter font A (12x24 dot).
 */

const LEBAR = 32;

// Perintah ESC/POS
const INIT = [0x1b, 0x40, 0x1b, 0x74, 0x00]; // reset + pilih code page 437 (agar "·" dll. benar)
const RATA_KIRI = [0x1b, 0x61, 0x00];
const RATA_TENGAH = [0x1b, 0x61, 0x01];
const TEBAL_ON = [0x1b, 0x45, 0x01];
const TEBAL_OFF = [0x1b, 0x45, 0x00];
const POTONG = [0x1d, 0x56, 0x42, 0x00];
const LF = 0x0a;

// Tabel code page 437 (0x80..0xFF) untuk karakter Latin & simbol yang mungkin muncul
// di struk. ASCII (0x20..0x7E) dibiarkan langsung; selain itu transliterasi atau `?`.
const CP437_EXTRA: Record<string, number> = {
  'Ç': 0x80, 'ü': 0x81, 'é': 0x82, 'â': 0x83, 'ä': 0x84, 'à': 0x85, 'å': 0x86, 'ç': 0x87, 'ê': 0x88,
  'ë': 0x89, 'è': 0x8a, 'ï': 0x8b, 'î': 0x8c, 'ì': 0x8d, 'Ä': 0x8e, 'Å': 0x8f, 'É': 0x90, 'æ': 0x91,
  'Æ': 0x92, 'ô': 0x93, 'ö': 0x94, 'ò': 0x95, 'û': 0x96, 'ù': 0x97, 'ÿ': 0x98, 'Ö': 0x99, 'Ü': 0x9a,
  '¢': 0x9b, '£': 0x9c, '¥': 0x9d, 'ƒ': 0x9f, 'á': 0xa0, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3, 'ñ': 0xa4,
  'Ñ': 0xa5, 'ª': 0xa6, 'º': 0xa7, '¿': 0xa8, '¬': 0xaa, '½': 0xab, '¼': 0xac, '¡': 0xad, '«': 0xae,
  '»': 0xaf, 'Á': 0xb5, 'Â': 0xb6, 'À': 0xb7, 'Ê': 0xd2, 'Ë': 0xd3, 'È': 0xd4, 'Í': 0xd6, 'Î': 0xd7,
  'Ï': 0xd8, 'ß': 0xe1, 'Ô': 0xe2, 'Ò': 0xe3, 'õ': 0xe4, 'Õ': 0xe5, 'µ': 0xe6, 'Ú': 0xe9, 'Û': 0xea,
  'Ù': 0xeb, 'ý': 0xec, 'Ý': 0xed, '¯': 0xee, '±': 0xf1, '¾': 0xf3, '¶': 0xf4, '§': 0xf5, '÷': 0xf6,
  '°': 0xf8, '¨': 0xf9, '·': 0xfa, '¹': 0xfb, '³': 0xfc, '²': 0xfd, '■': 0xfe,
};

const TRANSLITERASI: Array<[string, string]> = [
  ['—', '-'],
  ['–', '-'],
  ['‘', "'"],
  ['’', "'"],
  ['“', '"'],
  ['”', '"'],
  ['…', '...'],
  ['×', 'x'],
  ['•', '*'],
];

/** Encode teks ke code page 437. Karakter di luar tabel jadi transliterasi atau `?`. */
function keCp437(teks: string): Uint8Array {
  let s = teks;
  for (const [dari, ke] of TRANSLITERASI) s = s.split(dari).join(ke);
  const out: number[] = [];
  for (const ch of s) {
    const kode = ch.codePointAt(0) ?? 0x3f;
    if (kode < 0x80) {
      out.push(kode);
    } else if (CP437_EXTRA[ch] !== undefined) {
      out.push(CP437_EXTRA[ch]);
    } else {
      out.push(0x3f);
    }
  }
  return new Uint8Array(out);
}

/** Pecah teks menjadi baris yang muat di `lebar` kolom; kata panjang dipotong per huruf. */
function bungkus(teks: string, lebar: number): string[] {
  const bersih = teks.replace(/\s+/g, ' ').trim();
  if (!bersih) return [];
  const kata = bersih.split(' ');
  const baris: string[] = [];
  let kini = '';
  for (const k of kata) {
    if (!kini) {
      kini = k;
      continue;
    }
    if (kini.length + 1 + k.length <= lebar) {
      kini += ' ' + k;
    } else {
      baris.push(kini);
      kini = k;
    }
  }
  if (kini) {
    // Potong kata panjang yang lebih dari lebar (tidak mungkin lewat alur di atas,
    // tapi jaga bila satu kata > lebar).
    if (kini.length <= lebar) {
      baris.push(kini);
    } else {
      for (let i = 0; i < kini.length; i += lebar) baris.push(kini.slice(i, i + lebar));
    }
  }
  return baris;
}

/** Baris label kiri + nilai kanan di-justify 32 kolom. Nilai yang tidak muat turun ke baris berikutnya. */
function barisKiriKanan(kiri: string, kanan: string): Uint8Array {
  const hasil: number[] = [];
  const lebarKiri = [...kiri].length;
  const lebarKanan = [...kanan].length;
  const perlu = lebarKiri + 1 + lebarKanan;
  if (perlu <= LEBAR) {
    hasil.push(...keCp437(kiri + ' '.repeat(LEBAR - lebarKiri - lebarKanan) + kanan), LF);
  } else {
    hasil.push(...keCp437(kiri), LF);
    hasil.push(...keCp437(' '.repeat(LEBAR - lebarKanan) + kanan), LF);
  }
  return new Uint8Array(hasil);
}

/** Baris barang: nama kiri (dibungkus), qty + satuan singkat rata kanan sebelum subtotal di ujung kanan.
 *  Nama panjang dibungkus; qty & subtotal selalu di baris terakhir. */
function barisItem(nama: string, qtySatuan: string, subtotal: string): Uint8Array {
  const lebarSubtotal = [...subtotal].length;
  const lebarQty = [...qtySatuan].length;
  const lebarNama = Math.max(1, LEBAR - lebarQty - 1 - lebarSubtotal - 1);
  const barisNama = bungkus(nama, lebarNama);
  const hasil: number[] = [];
  barisNama.forEach((b, i) => {
    if (i === barisNama.length - 1) {
      hasil.push(
        ...keCp437(b + ' '.repeat(LEBAR - [...b].length - lebarQty - 1 - lebarSubtotal) + qtySatuan + ' ' + subtotal),
        LF,
      );
    } else {
      hasil.push(...keCp437(b), LF);
    }
  });
  return new Uint8Array(hasil);
}

function teksBaris(teks: string): Uint8Array {
  const hasil: number[] = [];
  // Rata tengah diserahkan ke printer lewat ESC a 1 (RATA_TENGAH) yang sudah aktif.
  // Padding spasi manual di sini malah membuat center ganda dan teks bergeser ke kanan.
  for (const baris of bungkus(teks, LEBAR)) {
    hasil.push(...keCp437(baris));
    hasil.push(LF);
  }
  return new Uint8Array(hasil);
}

function garis(): Uint8Array {
  // Garis putus-putus, meniru pratinjau layar: 16 tanda hubung berselang spasi.
  return new Uint8Array([...keCp437('- '.repeat(LEBAR / 2)), LF]);
}

function concat(...bagian: Uint8Array[]): Uint8Array {
  const total = bagian.reduce((s, b) => s + b.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const b of bagian) {
    out.set(b, pos);
    pos += b.length;
  }
  return out;
}

const esc = (arr: number[]) => new Uint8Array(arr);

export function strukEscPos(
  data: DbReceipt,
  setting: SettingsMap | null | undefined,
  opts: { tanpaBayar?: boolean } = {},
): Uint8Array {
  const toko = setting?.toko_nama?.trim() || 'Toko Hakim';
  const alamat = setting?.alamat?.trim() || '';
  const telepon = setting?.telepon?.trim() || '';
  const tanpaBayar = opts.tanpaBayar === true;
  const jumlahBarang = data.items.length;
  const jumlahQty = data.items.reduce((s, it) => s + it.qty, 0);

  const bagian: Uint8Array[] = [];
  bagian.push(esc(INIT), esc(RATA_TENGAH));

  // Nama toko saja (tanpa logo); seluruh teks font A normal, tidak ada yang tebal.
  for (const l of bungkus(toko.toUpperCase(), LEBAR)) bagian.push(keCp437(l), esc([LF]));

  for (const l of bungkus(alamat, LEBAR)) bagian.push(keCp437(l), esc([LF]));
  if (telepon) {
    const teks = `Telp ${telepon}`;
    for (const l of bungkus(teks, LEBAR)) bagian.push(keCp437(l), esc([LF]));
  }

  bagian.push(esc(RATA_KIRI), garis());
  bagian.push(barisKiriKanan('No', data.no_struk));
  bagian.push(barisKiriKanan('Tanggal', formatTanggalJam(data.created_at)));
  bagian.push(barisKiriKanan('Kasir', data.kasir_name));
  const pelanggan = barisPelangganStruk(data.nama_pelanggan, data.sapaan);
  if (pelanggan) bagian.push(barisKiriKanan(pelanggan.label, pelanggan.nilai));
  bagian.push(garis());

  data.items.forEach((it) => {
    bagian.push(barisItem(it.name, qtySatuanStruk(it.qty, it.unit_name, it.unit_inisial), rupiah(it.subtotal)));
  });

  bagian.push(garis());
  bagian.push(barisKiriKanan('Jumlah', `${jumlahBarang} barang · ${jumlahQty} qty`));
  bagian.push(barisKiriKanan('TOTAL', rupiah(data.total)));

  if (!tanpaBayar) {
    bagian.push(barisKiriKanan('Metode', labelMetode(data.metode_bayar)));
    bagian.push(barisKiriKanan('Dibayar', rupiah(data.dibayar)));
    bagian.push(barisKiriKanan('Kembalian', rupiah(data.kembalian)));
  }

  bagian.push(garis());
  bagian.push(esc(RATA_TENGAH));
  bagian.push(teksBaris('Terima kasih telah berbelanja'));
  bagian.push(teksBaris('Barang yang sudah dibeli tidak dapat ditukar'));
  bagian.push(esc([LF, LF, LF, LF]), esc(POTONG));

  return concat(...bagian);
}

export function ujiCetakEscPos(toko = 'Toko Hakim'): Uint8Array {
  const bagian: Uint8Array[] = [];
  bagian.push(esc(INIT), esc(RATA_TENGAH), esc(TEBAL_ON));
  bagian.push(teksBaris('UJI CETAK'));
  bagian.push(esc(TEBAL_OFF));
  for (const l of bungkus(toko.toUpperCase(), LEBAR)) bagian.push(keCp437(l), esc([LF]));
  bagian.push(esc(RATA_KIRI), garis());
  bagian.push(teksBaris(formatTanggalJam(new Date().toISOString())));
  bagian.push(garis());
  bagian.push(esc(RATA_TENGAH));
  bagian.push(teksBaris('Printer thermal siap.'));
  bagian.push(esc([LF, LF, LF, LF]), esc(POTONG));
  return concat(...bagian);
}
