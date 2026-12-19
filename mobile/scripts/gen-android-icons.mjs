/**
 * Ikon launcher + splash Android dari logo resmi Toko Hakim.
 * Jalankan: node scripts/gen-android-icons.mjs
 * sharp dipinjam dari node_modules frontend.
 */
import { createRequire } from 'node:module';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../frontend/package.json'));
const sharp = require('sharp');

const res = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../android/app/src/main/res');
const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../frontend/public');
const PRIMARY = '#17603F';
const BACKGROUND = '#F4F5F3';
const sumber = await readFile(path.join(PUBLIC, 'logo-toko-hakim.svg'), 'utf8');
const isiLogo = sumber
  .replace(/<metadata>[\s\S]*?<\/metadata>/g, '')
  .replace(/^[\s\S]*?<svg[^>]*>/, '')
  .replace(/<\/svg>[\s\S]*$/, '');

function svgLogo(size, rasio, latar) {
  const gambar = size * rasio;
  const pos = (size - gambar) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  ${latar ? `<rect width="${size}" height="${size}" fill="${latar}"/>` : ''}
  <g transform="translate(${pos} ${pos}) scale(${gambar / 200})">${isiLogo}</g>
</svg>`;
}

function svgSplash(lebar, tinggi) {
  const sisi = Math.min(lebar, tinggi) * 0.3;
  const pos = (Math.min(lebar, tinggi) - sisi) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${lebar}" height="${tinggi}" viewBox="0 0 ${lebar} ${tinggi}">
  <rect width="${lebar}" height="${tinggi}" fill="${BACKGROUND}"/>
  <g transform="translate(${pos} ${pos}) scale(${sisi / 200})">${isiLogo}</g>
</svg>`;
}

const KEPADATAN = [
  ['mdpi', 1],
  ['hdpi', 1.5],
  ['xhdpi', 2],
  ['xxhdpi', 3],
  ['xxxhdpi', 4],
];
const SPLASH_PORT = { mdpi: [320, 480], hdpi: [480, 800], xhdpi: [720, 1280], xxhdpi: [960, 1600], xxxhdpi: [1280, 1920] };

async function tulis(dir, nama, buffer) {
  await mkdir(dir, { recursive: true });
  await sharp(buffer).png({ compressionLevel: 9 }).toFile(path.join(dir, nama));
}

for (const [densitas, skala] of KEPADATAN) {
  const dir = path.join(res, `mipmap-${densitas}`);
  const ikon = Math.round(48 * skala);
  const depan = Math.round(108 * skala);
  await tulis(dir, 'ic_launcher.png', Buffer.from(svgLogo(ikon, 0.78, PRIMARY)));
  await tulis(dir, 'ic_launcher_round.png', Buffer.from(svgLogo(ikon, 0.7, PRIMARY)));
  await tulis(dir, 'ic_launcher_foreground.png', Buffer.from(svgLogo(depan, 0.6, null)));

  const [pw, ph] = SPLASH_PORT[densitas];
  await tulis(path.join(res, `drawable-port-${densitas}`), 'splash.png', Buffer.from(svgSplash(pw, ph)));
  await tulis(path.join(res, `drawable-land-${densitas}`), 'splash.png', Buffer.from(svgSplash(ph, pw)));
}

await tulis(path.join(res, 'drawable'), 'splash.png', Buffer.from(svgSplash(480, 320)));
console.log('ikon & splash Android diperbarui dari logo resmi');
