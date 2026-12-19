/**
 * Ikon launcher + splash Android dari logo resmi Toko Hakim.
 * Jalankan: node scripts/gen-android-icons.mjs
 * sharp dipinjam dari node_modules frontend.
 */
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../frontend/package.json'));
const sharp = require('sharp');

const res = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../android/app/src/main/res');
const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../frontend/public');
const PRIMARY = '#17603F';
const GOLD = '#F2A93B';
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

/**
 * Splash bermerek: latar hijau zamrud gelap dengan cahaya lembut, kartu logo kaca,
 * nama toko, dan aksen emas. Satu komposisi untuk potret & lanskap; ukuran diturunkan
 * dari sisi terpendek supaya teks tidak terpotong di layar pendek.
 */
function svgSplash(lebar, tinggi) {
  const min = Math.min(lebar, tinggi);
  const cx = lebar / 2;
  const cy = tinggi / 2;
  const kartu = min * 0.28;
  const logo = kartu * 0.76;
  const logoPos = (kartu - logo) / 2;
  const yAtas = cy - kartu * 0.62;
  const yJudul = cy + kartu * 0.78;
  const ySub = yJudul + min * 0.062;
  const yGaris = ySub + min * 0.042;
  const yKaki = tinggi - min * 0.085;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${lebar}" height="${tinggi}" viewBox="0 0 ${lebar} ${tinggi}">
  <defs>
    <linearGradient id="latar" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#082F21"/>
      <stop offset="0.52" stop-color="#14523A"/>
      <stop offset="1" stop-color="#0B3B29"/>
    </linearGradient>
    <radialGradient id="cahayaAtas" cx="18%" cy="10%" r="75%">
      <stop offset="0" stop-color="#2F8F68" stop-opacity="0.55"/>
      <stop offset="0.55" stop-color="#17603F" stop-opacity="0.12"/>
      <stop offset="1" stop-color="#0B3B29" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="cahayaBawah" cx="90%" cy="92%" r="65%">
      <stop offset="0" stop-color="${GOLD}" stop-opacity="0.20"/>
      <stop offset="0.6" stop-color="${GOLD}" stop-opacity="0.04"/>
      <stop offset="1" stop-color="${GOLD}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="emas" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${GOLD}" stop-opacity="0"/>
      <stop offset="0.5" stop-color="${GOLD}"/>
      <stop offset="1" stop-color="${GOLD}" stop-opacity="0"/>
    </linearGradient>
    <pattern id="titik" width="${min * 0.045}" height="${min * 0.045}" patternUnits="userSpaceOnUse">
      <circle cx="${min * 0.012}" cy="${min * 0.012}" r="${Math.max(1, min * 0.0022)}" fill="#FFFFFF" opacity="0.055"/>
    </pattern>
    <filter id="bayang" x="-40%" y="-40%" width="180%" height="180%">
      <feDropShadow dx="0" dy="${min * 0.018}" stdDeviation="${min * 0.026}" flood-color="#000000" flood-opacity="0.35"/>
    </filter>
  </defs>

  <rect width="${lebar}" height="${tinggi}" fill="url(#latar)"/>
  <rect width="${lebar}" height="${tinggi}" fill="url(#cahayaAtas)"/>
  <rect width="${lebar}" height="${tinggi}" fill="url(#cahayaBawah)"/>
  <rect x="${min * 0.08}" y="${min * 0.08}" width="${lebar - min * 0.16}" height="${tinggi - min * 0.16}" fill="url(#titik)"/>

  <!-- Cincin tipis di belakang kartu logo -->
  <circle cx="${cx}" cy="${yAtas + kartu / 2}" r="${kartu * 0.86}" fill="none" stroke="#FFFFFF" stroke-opacity="0.10" stroke-width="${Math.max(1, min * 0.003)}"/>
  <circle cx="${cx}" cy="${yAtas + kartu / 2}" r="${kartu * 1.08}" fill="none" stroke="${GOLD}" stroke-opacity="0.16" stroke-width="${Math.max(1, min * 0.002)}"/>

  <!-- Kartu logo -->
  <g filter="url(#bayang)">
    <rect x="${cx - kartu / 2}" y="${yAtas}" width="${kartu}" height="${kartu}" rx="${kartu * 0.26}" fill="#FFFFFF"/>
    <rect x="${cx - kartu / 2 + kartu * 0.055}" y="${yAtas + kartu * 0.055}" width="${kartu * 0.89}" height="${kartu * 0.89}" rx="${kartu * 0.21}" fill="#F7FAF8"/>
  </g>
  <g transform="translate(${cx - kartu / 2 + logoPos} ${yAtas + logoPos}) scale(${logo / 200})">${isiLogo}</g>

  <!-- Nama toko & tagline -->
  <text x="${cx}" y="${yJudul}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif"
        font-size="${min * 0.092}" font-weight="700" letter-spacing="${min * 0.012}" fill="#FFFFFF">TOKO HAKIM</text>
  <text x="${cx}" y="${ySub}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif"
        font-size="${min * 0.032}" font-weight="600" letter-spacing="${min * 0.007}" fill="${GOLD}">POS GROSIR SEMBAKO</text>
  <rect x="${cx - min * 0.08}" y="${yGaris}" width="${min * 0.16}" height="${Math.max(2, min * 0.005)}" rx="${min * 0.003}" fill="url(#emas)"/>

  <text x="${cx}" y="${yKaki}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif"
        font-size="${min * 0.024}" font-weight="500" letter-spacing="${min * 0.004}" fill="#FFFFFF" fill-opacity="0.62">Cepat · Akurat · Terpercaya</text>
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
