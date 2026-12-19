// Menghasilkan ikon PWA (192 & 512) dari logo resmi: node scripts/gen-icons.mjs
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import sharp from 'sharp';

const akar = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const outDir = join(akar, 'icons');
const sumber = await readFile(join(akar, 'logo-toko-hakim.svg'), 'utf8');
const isiLogo = sumber
  .replace(/<metadata>[\s\S]*?<\/metadata>/g, '')
  .replace(/^[\s\S]*?<svg[^>]*>/, '')
  .replace(/<\/svg>[\s\S]*$/, '');

// Latar penuh #17603F + logo resmi ~80% agar aman untuk maskable.
const svg = (size) => {
  const pad = Math.round(size * 0.1);
  const inner = size - pad * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" fill="#17603F"/>
  <g transform="translate(${pad} ${pad}) scale(${inner / 200})">${isiLogo}</g>
</svg>`;
};

await mkdir(outDir, { recursive: true });
for (const size of [192, 512]) {
  const file = join(outDir, `icon-${size}.png`);
  await sharp(Buffer.from(svg(size))).png().toFile(file);
  console.log('ditulis', file);
}
