/**
 * Verifikasi (1) setelah klik Cetak/Cetak-PDF di halaman Struk aplikasi kembali ke /kasir,
 * dan (2) satuan ber-takaran "1/4 kg"/"1/2 kg" tidak diberi qty 1 di struk.
 *
 * Jalankan: BASE_URL=http://localhost:5199 node frontend/scripts/verify-cetak-kasir.mjs
 */
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL ?? 'http://localhost:5199';
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const cek = [];
const cekIt = (nama, lulus, detail) => {
  cek.push({ nama, lulus: !!lulus, detail });
  console.log(`${lulus ? 'OK  ' : 'GAGAL'} ${nama}${lulus ? '' : ` :: ${JSON.stringify(detail)?.slice(0, 300)}`}`);
};

// Cetak kertas di browser memakai window.print; dialog asli tidak bisa diamati, jadi
// tiru dengan menjaga print tetap terbuka sampai afterprint dipicu manual.
await context.addInitScript(() => {
  window.__printDipanggil = 0;
  window.__mulaiCetak = null;
  window.print = () => {
    window.__printDipanggil += 1;
    window.__mulaiCetak = () => window.dispatchEvent(new Event('afterprint'));
  };
  window.AndroidPrint = {
    cetak: () => {
      window.__printDipanggil += 1;
      window.__mulaiCetak = () => window.__setelahCetakSelesai && window.__setelahCetakSelesai();
    },
  };
});

await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
if (await page.getByText('Buat akun Superadmin').count()) {
  await page.fill('input[autocomplete="name"]', 'Admin Uji');
  await page.fill('input[autocomplete="username"]', 'admin');
  const pw = page.locator('input[type="password"]');
  await pw.nth(0).fill('SandiKuat12345');
  await pw.nth(1).fill('SandiKuat12345');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL('**/dashboard', { timeout: 30000 });
}
if (page.url().includes('/login')) {
  await page.fill('input[autocomplete="username"]', 'admin');
  await page.fill('input[type="password"]', 'SandiKuat12345');
  await page.locator('form button[type="submit"]').click();
  await page.waitForTimeout(3000);
}
await page.goto(`${BASE}/kasir`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
const bukaKas = page.getByRole('button', { name: 'Buka Kas' });
if (await bukaKas.count()) {
  const kolom = page.locator('main input[inputmode="numeric"]').first();
  if (await kolom.count()) await kolom.fill('0');
  await bukaKas.first().click();
  await page.waitForTimeout(1500);
}

// Tambah 1 terigu 1/4 kg ke keranjang.
await page.fill('main input[type="search"]', 'terigu');
await page.waitForTimeout(800);
const tombol = page.locator('main button[aria-label^="Tambah Terigu"]').first();
const label = await tombol.getAttribute('aria-label');
await tombol.click();
await page.waitForTimeout(500);
cekIt('tombol 1/4 kg ditemukan', /1\/4 kg/.test(label ?? ''), label);

await page.locator('main input[aria-label="Jumlah dibayar"]').fill('1000000');
await page.getByRole('button', { name: 'Simpan Struk', exact: true }).click();
await page.waitForURL('**/kasir/struk/**', { timeout: 30000 });
await page.waitForTimeout(1800);

const teksStruk = await page.locator('.area-cetak').innerText();
cekIt('struk mencetak "1/4 kg" tanpa angka 1 di depan', /1\/4 kg/.test(teksStruk) && !/1\s+1\/4 kg/.test(teksStruk), teksStruk.slice(0, 500));
cekIt('tidak ada pola "1 1/4 kg"', !/1 1\/4 kg/.test(teksStruk), teksStruk);

// Klik Cetak/PDF: setelah dialog ditutup, kembali ke kasir.
const tombolCetak = page.getByRole('button', { name: /^Cetak(\s|\/)/ }).first();
await tombolCetak.click();
await page.waitForTimeout(300);
const cetakDipanggil = await page.evaluate(() => window.__printDipanggil);
cekIt('dialog cetak dipanggil', cetakDipanggil === 1, cetakDipanggil);
const masihStruk = page.url().includes('/kasir/struk/');
cekIt('masih di halaman struk selama dialog cetak terbuka', masihStruk, page.url());
await page.evaluate(() => window.__mulaiCetak && window.__mulaiCetak());
await page.waitForTimeout(1000);
cekIt('kembali ke halaman kasir setelah cetak selesai', page.url().endsWith('/kasir'), page.url());

await browser.close();
const gagal = cek.filter((c) => !c.lulus);
console.log(`\n${cek.length - gagal.length}/${cek.length} lulus`);
process.exit(gagal.length ? 1 : 0);
