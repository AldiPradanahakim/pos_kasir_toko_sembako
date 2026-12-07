/**
 * Menyiapkan `www/` untuk dibungkus Capacitor: salin hasil build frontend, lalu buang
 * bagian yang hanya berguna di browser.
 *
 * Service worker dibuang karena di dalam WebView aset sudah lokal — cache-nya justru
 * membuat APK versi lama terus tampil setelah APK baru dipasang.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const disini = path.dirname(fileURLToPath(import.meta.url));
const mobile = path.resolve(disini, '..');
const sumber = path.resolve(mobile, '..', 'frontend', 'dist');
const tujuan = path.join(mobile, 'www');

if (!fs.existsSync(path.join(sumber, 'index.html'))) {
  console.error('frontend/dist belum ada. Jalankan dulu: npm --prefix frontend run build');
  process.exit(1);
}

fs.rmSync(tujuan, { recursive: true, force: true });
fs.cpSync(sumber, tujuan, { recursive: true });

for (const berkas of fs.readdirSync(tujuan)) {
  if (berkas === 'sw.js' || berkas === 'registerSW.js' || berkas.startsWith('workbox-')) {
    fs.rmSync(path.join(tujuan, berkas));
  }
}

const index = path.join(tujuan, 'index.html');
let html = fs.readFileSync(index, 'utf8');
html = html
  .replace(/\s*<script id="vite-plugin-pwa:register-sw"[^>]*><\/script>/, '')
  .replace(/\s*<link rel="manifest"[^>]*>/, '');
fs.writeFileSync(index, html);

function ukuran(dir) {
  let total = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    total += e.isDirectory() ? ukuran(p) : fs.statSync(p).size;
  }
  return total;
}

console.log(`www siap: ${(ukuran(tujuan) / 1024 / 1024).toFixed(1)} MB`);
