import type { DbReceipt } from '../db';
import type { SettingsMap } from '../types';
import { formatTanggalJam, labelMetode, rupiah } from './format';

/**
 * Gambar struk untuk dibagikan ke WhatsApp/aplikasi lain.
 *
 * Kanvas digambar pada lebar logis 360 unit lalu diskala 2x menjadi PNG selebar 720px
 * (rasio kertas termal 58mm) supaya teks tetap tajam di layar HP. Seluruh tata letak
 * mengikuti struk di halaman Struk: logo hitam, identitas toko, garis putus-putus, item,
 * total, rincian pembayaran, dan footer.
 */

const KELUARAN_W = 720;
const SKALA = 2;
const LOGIS_W = KELUARAN_W / SKALA; // 360
const PAD = 18; // 36px pada PNG (2x)
const LOGO_LOGIS = 75; // ~150px pada PNG
const FONT = "'Courier New', Courier, monospace";
const HITAM = '#000000';
const PUTIH = '#ffffff';

const font = (ukuran: number, tebal = false): string => `${tebal ? 'bold ' : ''}${ukuran}px ${FONT}`;

const tinggiBaris = (ukuran: number): number => Math.ceil(ukuran * 1.45);

type Rata = 'kiri' | 'tengah' | 'kanan';

type Op =
  | { t: 'logo' }
  | { t: 'jarak'; tinggi: number }
  | { t: 'putus' }
  | { t: 'teks'; baris: string[]; ukuran: number; tebal?: boolean; rata: Rata; indent?: number }
  | {
      t: 'baris';
      kiri: string;
      kanan: string;
      ukuranKiri: number;
      ukuranKanan: number;
      tebalKiri?: boolean;
      tebalKanan?: boolean;
    };

function tinggiOp(op: Op): number {
  switch (op.t) {
    case 'logo':
      return LOGO_LOGIS;
    case 'jarak':
      return op.tinggi;
    case 'putus':
      return 12;
    case 'teks':
      return op.baris.length * tinggiBaris(op.ukuran);
    case 'baris':
      return Math.max(tinggiBaris(op.ukuranKiri), tinggiBaris(op.ukuranKanan));
  }
}

/** Pecah teks menjadi baris-baris yang muat di lebar tertentu; kata panjang dipotong per huruf. */
function bungkusTeks(ctx: CanvasRenderingContext2D, teks: string, f: string, lebarMaks: number): string[] {
  const bersih = teks.replace(/\s+/g, ' ').trim();
  if (!bersih) return [];
  ctx.font = f;
  const kata = bersih.split(' ');
  const hasil: string[] = [];
  let baris = '';

  const pecahKata = (k: string): string[] => {
    if (ctx.measureText(k).width <= lebarMaks) return [k];
    const potongan: string[] = [];
    let cur = '';
    for (const ch of k) {
      if (cur && ctx.measureText(cur + ch).width > lebarMaks) {
        potongan.push(cur);
        cur = ch;
      } else {
        cur += ch;
      }
    }
    if (cur) potongan.push(cur);
    return potongan.length ? potongan : [k];
  };

  for (const k of kata) {
    const calon = baris ? `${baris} ${k}` : k;
    if (ctx.measureText(calon).width <= lebarMaks) {
      baris = calon;
      continue;
    }
    if (baris) {
      hasil.push(baris);
      baris = '';
    }
    const bagian = pecahKata(k);
    for (let i = 0; i < bagian.length; i++) {
      if (i === bagian.length - 1) baris = bagian[i];
      else hasil.push(bagian[i]);
    }
  }
  if (baris) hasil.push(baris);
  return hasil;
}

/** Baris label kiri + nilai kanan. Kalau tidak muat, nilai turun ke baris berikutnya (rata kanan). */
function barisKiriKanan(
  ctx: CanvasRenderingContext2D,
  kiri: string,
  kanan: string,
  ukuranKiri: number,
  ukuranKanan: number,
  tebalKiri = false,
  tebalKanan = false,
): Op[] {
  const ruang = LOGIS_W - PAD * 2;
  const fk = font(ukuranKiri, tebalKiri);
  const fn = font(ukuranKanan, tebalKanan);
  ctx.font = fk;
  const wk = ctx.measureText(kiri).width;
  ctx.font = fn;
  const wn = ctx.measureText(kanan).width;
  if (kiri && kanan && wk + wn + 10 <= ruang) {
    return [{ t: 'baris', kiri, kanan, ukuranKiri, ukuranKanan, tebalKiri, tebalKanan }];
  }
  if (!kiri && !kanan) return [];
  if (!kanan) {
    return bungkusTeks(ctx, kiri, fk, ruang).map((l) => ({
      t: 'teks',
      baris: [l],
      ukuran: ukuranKiri,
      tebal: tebalKiri,
      rata: 'kiri' as const,
    }));
  }
  if (!kiri) {
    return bungkusTeks(ctx, kanan, fn, ruang).map((l) => ({
      t: 'teks',
      baris: [l],
      ukuran: ukuranKanan,
      tebal: tebalKanan,
      rata: 'kanan' as const,
    }));
  }
  const hasil: Op[] = [];
  for (const l of bungkusTeks(ctx, kiri, fk, ruang)) {
    hasil.push({ t: 'teks', baris: [l], ukuran: ukuranKiri, tebal: tebalKiri, rata: 'kiri' });
  }
  for (const l of bungkusTeks(ctx, kanan, fn, ruang)) {
    hasil.push({ t: 'teks', baris: [l], ukuran: ukuranKanan, tebal: tebalKanan, rata: 'kanan' });
  }
  return hasil;
}

function susunOps(
  ctx: CanvasRenderingContext2D,
  data: DbReceipt,
  setting: SettingsMap | null | undefined,
  opts: { tanpaBayar?: boolean },
): Op[] {
  const ruang = LOGIS_W - PAD * 2;
  const toko = setting?.toko_nama?.trim() || 'Toko Hakim';
  const alamat = setting?.alamat?.trim() || '';
  const telepon = setting?.telepon?.trim() || '';
  const tanpaBayar = opts.tanpaBayar === true;
  const jumlahBarang = data.items.length;
  const jumlahQty = data.items.reduce((s, it) => s + it.qty, 0);

  const ops: Op[] = [];
  ops.push({ t: 'logo' });
  ops.push({ t: 'jarak', tinggi: 6 });

  for (const l of bungkusTeks(ctx, toko.toUpperCase(), font(17, true), ruang)) {
    ops.push({ t: 'teks', baris: [l], ukuran: 17, tebal: true, rata: 'tengah' });
  }
  if (alamat) {
    for (const l of bungkusTeks(ctx, alamat, font(11.5), ruang)) {
      ops.push({ t: 'teks', baris: [l], ukuran: 11.5, rata: 'tengah' });
    }
  }
  if (telepon) {
    for (const l of bungkusTeks(ctx, `Telp ${telepon}`, font(11.5), ruang)) {
      ops.push({ t: 'teks', baris: [l], ukuran: 11.5, rata: 'tengah' });
    }
  }

  ops.push({ t: 'putus' });
  ops.push(...barisKiriKanan(ctx, 'No', data.no_struk, 12.5, 12.5));
  ops.push(...barisKiriKanan(ctx, 'Tanggal', formatTanggalJam(data.created_at), 12.5, 12.5));
  ops.push(...barisKiriKanan(ctx, 'Kasir', data.kasir_name, 12.5, 12.5));
  if (data.nama_pelanggan) {
    ops.push(...barisKiriKanan(ctx, 'Tuan/Nyonya', data.nama_pelanggan, 12.5, 12.5));
  }
  ops.push({ t: 'putus' });

  data.items.forEach((it, i) => {
    for (const l of bungkusTeks(ctx, it.name, font(12.5), ruang)) {
      ops.push({ t: 'teks', baris: [l], ukuran: 12.5, rata: 'kiri' });
    }
    ops.push(
      ...barisKiriKanan(
        ctx,
        `${it.qty} ${it.unit_name} x ${rupiah(it.harga)}`,
        rupiah(it.subtotal),
        12,
        12,
      ),
    );
    if (it.alasan_ubah_harga) {
      const catatan = `* harga diubah: ${it.alasan_ubah_harga}`;
      for (const l of bungkusTeks(ctx, catatan, font(11), ruang - 10)) {
        ops.push({ t: 'teks', baris: [l], ukuran: 11, rata: 'kiri', indent: 10 });
      }
    }
    if (i < data.items.length - 1) ops.push({ t: 'jarak', tinggi: 4 });
  });

  ops.push({ t: 'putus' });
  ops.push(...barisKiriKanan(ctx, 'Jumlah', `${jumlahBarang} barang · ${jumlahQty} qty`, 12.5, 12.5));
  ops.push(...barisKiriKanan(ctx, 'TOTAL', rupiah(data.total), 16, 16, true, true));

  if (!tanpaBayar) {
    ops.push(...barisKiriKanan(ctx, 'Metode', labelMetode(data.metode_bayar), 12.5, 12.5));
    ops.push(...barisKiriKanan(ctx, 'Dibayar', rupiah(data.dibayar), 12.5, 12.5));
    if (!data.bon) {
      ops.push(...barisKiriKanan(ctx, 'Kembalian', rupiah(data.kembalian), 12.5, 12.5));
    }
    if (data.bon && data.total - data.dibayar > 0) {
      ops.push({ t: 'putus' });
      ops.push(
        ...barisKiriKanan(ctx, 'SISA (BON)', rupiah(data.total - data.dibayar), 14, 14, true, true),
      );
    }
  }

  ops.push({ t: 'putus' });
  for (const l of bungkusTeks(ctx, 'Terima kasih telah berbelanja', font(11.5), ruang)) {
    ops.push({ t: 'teks', baris: [l], ukuran: 11.5, rata: 'tengah' });
  }
  for (const l of bungkusTeks(ctx, 'Barang yang sudah dibeli tidak dapat ditukar', font(11.5), ruang)) {
    ops.push({ t: 'teks', baris: [l], ukuran: 11.5, rata: 'tengah' });
  }
  return ops;
}

function gambarLogo(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  const skala = LOGO_LOGIS / 200;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(skala, skala);
  ctx.strokeStyle = HITAM;
  ctx.fillStyle = HITAM;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Atap: M40 86 L100 40 L160 86
  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.moveTo(40, 86);
  ctx.lineTo(100, 40);
  ctx.lineTo(160, 86);
  ctx.stroke();
  // Badan huruf H: M58 90 H80 V116 H120 V90 H142 V164 H120 V136 H80 V164 H58 Z
  ctx.beginPath();
  ctx.moveTo(58, 90);
  ctx.lineTo(80, 90);
  ctx.lineTo(80, 116);
  ctx.lineTo(120, 116);
  ctx.lineTo(120, 90);
  ctx.lineTo(142, 90);
  ctx.lineTo(142, 164);
  ctx.lineTo(120, 164);
  ctx.lineTo(120, 136);
  ctx.lineTo(80, 136);
  ctx.lineTo(80, 164);
  ctx.lineTo(58, 164);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function gambarOps(ctx: CanvasRenderingContext2D, ops: Op[], tinggiLogis: number): void {
  ctx.fillStyle = PUTIH;
  ctx.fillRect(0, 0, LOGIS_W, tinggiLogis);
  ctx.fillStyle = HITAM;
  ctx.strokeStyle = HITAM;
  ctx.textBaseline = 'middle';
  let y = PAD;

  for (const op of ops) {
    const h = tinggiOp(op);
    switch (op.t) {
      case 'logo':
        gambarLogo(ctx, (LOGIS_W - LOGO_LOGIS) / 2, y);
        break;
      case 'jarak':
        break;
      case 'putus': {
        ctx.save();
        ctx.setLineDash([6, 5]);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(PAD, y + h / 2);
        ctx.lineTo(LOGIS_W - PAD, y + h / 2);
        ctx.stroke();
        ctx.restore();
        break;
      }
      case 'teks': {
        ctx.font = font(op.ukuran, op.tebal);
        ctx.fillStyle = HITAM;
        ctx.textAlign = op.rata === 'tengah' ? 'center' : op.rata === 'kanan' ? 'right' : 'left';
        const x = op.rata === 'tengah' ? LOGIS_W / 2 : op.rata === 'kanan' ? LOGIS_W - PAD : PAD + (op.indent ?? 0);
        const lh = tinggiBaris(op.ukuran);
        op.baris.forEach((baris, i) => {
          ctx.fillText(baris, x, y + i * lh + lh / 2);
        });
        break;
      }
      case 'baris': {
        const lh = h;
        ctx.fillStyle = HITAM;
        ctx.textAlign = 'left';
        ctx.font = font(op.ukuranKiri, op.tebalKiri);
        ctx.fillText(op.kiri, PAD, y + lh / 2);
        ctx.textAlign = 'right';
        ctx.font = font(op.ukuranKanan, op.tebalKanan);
        ctx.fillText(op.kanan, LOGIS_W - PAD, y + lh / 2);
        break;
      }
    }
    y += h;
  }
}

function buatTeksStruk(
  data: DbReceipt,
  setting: SettingsMap | null | undefined,
  opts: { tanpaBayar?: boolean },
): string {
  const toko = setting?.toko_nama?.trim() || 'Toko Hakim';
  const alamat = setting?.alamat?.trim() || '';
  const telepon = setting?.telepon?.trim() || '';
  const tanpaBayar = opts.tanpaBayar === true;
  const jumlahBarang = data.items.length;
  const jumlahQty = data.items.reduce((s, it) => s + it.qty, 0);
  const garis = '-'.repeat(32);
  const baris: string[] = [];

  baris.push(toko.toUpperCase());
  if (alamat) baris.push(alamat);
  if (telepon) baris.push(`Telp ${telepon}`);
  baris.push(garis);
  baris.push(`No       : ${data.no_struk}`);
  baris.push(`Tanggal  : ${formatTanggalJam(data.created_at)}`);
  baris.push(`Kasir    : ${data.kasir_name}`);
  if (data.nama_pelanggan) baris.push(`Tuan/Nyonya : ${data.nama_pelanggan}`);
  baris.push(garis);
  for (const it of data.items) {
    baris.push(it.name);
    baris.push(`  ${it.qty} ${it.unit_name} x ${rupiah(it.harga)} = ${rupiah(it.subtotal)}`);
    if (it.alasan_ubah_harga) baris.push(`  * harga diubah: ${it.alasan_ubah_harga}`);
  }
  baris.push(garis);
  baris.push(`Jumlah   : ${jumlahBarang} barang · ${jumlahQty} qty`);
  baris.push(`TOTAL    : ${rupiah(data.total)}`);
  if (!tanpaBayar) {
    baris.push(`Metode   : ${labelMetode(data.metode_bayar)}`);
    baris.push(`Dibayar  : ${rupiah(data.dibayar)}`);
    if (!data.bon) baris.push(`Kembalian: ${rupiah(data.kembalian)}`);
    if (data.bon && data.total - data.dibayar > 0) {
      baris.push(`SISA (BON): ${rupiah(data.total - data.dibayar)}`);
    }
  }
  baris.push(garis);
  baris.push('Terima kasih telah berbelanja');
  baris.push('Barang yang sudah dibeli tidak dapat ditukar');
  return baris.join('\n');
}

export async function buatGambarStruk(
  data: DbReceipt,
  setting: SettingsMap | null | undefined,
  opts: { tanpaBayar?: boolean } = {},
): Promise<{ base64Png: string; nama: string; teks: string }> {
  if (typeof document === 'undefined') {
    throw new Error('Gambar struk hanya dapat dibuat di perangkat yang mendukung kanvas.');
  }

  const ukur = document.createElement('canvas');
  ukur.width = 1;
  ukur.height = 1;
  const ctxUkur = ukur.getContext('2d');
  if (!ctxUkur) throw new Error('Kanvas tidak didukung perangkat ini.');

  const ops = susunOps(ctxUkur, data, setting, opts);
  const tinggiLogis = PAD * 2 + ops.reduce((s, op) => s + tinggiOp(op), 0);

  const kanvas = document.createElement('canvas');
  kanvas.width = Math.max(1, Math.round(LOGIS_W * SKALA));
  kanvas.height = Math.max(1, Math.ceil(tinggiLogis * SKALA));
  const ctx = kanvas.getContext('2d');
  if (!ctx) throw new Error('Kanvas tidak didukung perangkat ini.');
  ctx.scale(SKALA, SKALA);
  gambarOps(ctx, ops, tinggiLogis);

  const dataUrl = kanvas.toDataURL('image/png');
  const base64Png = dataUrl.split(',')[1] ?? '';
  if (!base64Png) throw new Error('Gagal membuat gambar struk.');

  const nomor = (data.no_struk || data.uuid || 'tanpa-nomor')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const nama = `struk-${nomor || 'tanpa-nomor'}.png`;
  const teks = buatTeksStruk(data, setting, opts);
  return { base64Png, nama, teks };
}
