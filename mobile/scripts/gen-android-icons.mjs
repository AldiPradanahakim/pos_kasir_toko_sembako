/**
 * Ikon launcher + splash Android dari desain yang sama dengan ikon PWA (TH putih di teal).
 * Jalankan sekali setelah `cap add android`: node scripts/gen-android-icons.mjs
 *
 * sharp dipinjam dari node_modules frontend — tidak perlu memasangnya dua kali.
 */
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../frontend/package.json'));
const sharp = require('sharp');

const res = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../android/app/src/main/res');
const TEAL = '#0f766e';
const TEAL_TUA = '#115e59';

/** Ikon utuh: latar teal, kotak membulat lebih tua, huruf TH putih. */
function svgPenuh(size) {
  const pad = Math.round(size * 0.12);
  const inner = size - pad * 2;
  const fontSize = Math.round(inner * 0.5);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" fill="${TEAL}"/>
  <rect x="${pad}" y="${pad}" width="${inner}" height="${inner}" rx="${Math.round(inner * 0.18)}" fill="${TEAL_TUA}"/>
  <text x="50%" y="50%" fill="#ffffff" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}"
        font-weight="bold" text-anchor="middle" dominant-baseline="central">TH</text>
</svg>`;
}

/**
 * Lapisan depan adaptive icon: transparan, hanya huruf TH. Zona aman adaptive icon adalah
 * 66/108 dari kanvas, jadi huruf dijaga di ~40% tengah supaya tidak terpotong mask apa pun.
 */
function svgDepan(size) {
  const fontSize = Math.round(size * 0.34);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <text x="50%" y="50%" fill="#ffffff" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}"
        font-weight="bold" text-anchor="middle" dominant-baseline="central">TH</text>
</svg>`;
}

/** Splash: kanvas teal dengan TH kecil di tengah, ukuran mengikuti orientasi layar. */
function svgSplash(lebar, tinggi) {
  const fontSize = Math.round(Math.min(lebar, tinggi) * 0.22);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${lebar}" height="${tinggi}" viewBox="0 0 ${lebar} ${tinggi}">
  <rect width="${lebar}" height="${tinggi}" fill="${TEAL}"/>
  <text x="50%" y="50%" fill="#ffffff" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}"
        font-weight="bold" text-anchor="middle" dominant-baseline="central">TH</text>
</svg>`;
}

const KEPADATAN = [
  ['mdpi', 1],
  ['hdpi', 1.5],
  ['xhdpi', 2],
  ['xxhdpi', 3],
  ['xxxhdpi', 4],
];

/** Ukuran splash (dp) mengikuti template Capacitor. */
const SPLASH_PORT = { mdpi: [320, 480], hdpi: [480, 800], xhdpi: [720, 1280], xxhdpi: [960, 1600], xxxhdpi: [1280, 1920] };

async function tulis(dir, nama, buffer) {
  await mkdir(dir, { recursive: true });
  await sharp(buffer).png({ compressionLevel: 9 }).toFile(path.join(dir, nama));
}

for (const [densitas, skala] of KEPADATAN) {
  const dir = path.join(res, `mipmap-${densitas}`);
  const ikon = Math.round(48 * skala);
  const depan = Math.round(108 * skala);

  await tulis(dir, 'ic_launcher.png', Buffer.from(svgPenuh(ikon)));
  await tulis(dir, 'ic_launcher_round.png', Buffer.from(svgPenuh(ikon)));
  await tulis(dir, 'ic_launcher_foreground.png', Buffer.from(svgDepan(depan)));

  const [pw, ph] = SPLASH_PORT[densitas];
  await tulis(path.join(res, `drawable-port-${densitas}`), 'splash.png', Buffer.from(svgSplash(pw, ph)));
  await tulis(path.join(res, `drawable-land-${densitas}`), 'splash.png', Buffer.from(svgSplash(ph, pw)));
}

await tulis(path.join(res, 'drawable'), 'splash.png', Buffer.from(svgSplash(480, 320)));

await mkdir(path.join(res, 'values'), { recursive: true });
await sharp(Buffer.from(svgPenuh(512))).png().toFile(path.resolve(res, '../assets/icon.png'));

console.log('Ikon launcher dan splash Android diperbarui.');
