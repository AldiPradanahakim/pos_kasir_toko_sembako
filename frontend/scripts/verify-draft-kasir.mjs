/**
 * Verifikasi draf keranjang Kasir bertahan saat pindah menu (Produk, Stok, dst.),
 * setelah reload, lalu dibersihkan setelah struk disimpan.
 *
 * Jalankan: BASE_URL=http://localhost:5199 node frontend/scripts/verify-draft-kasir.mjs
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

await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);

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
await page.waitForTimeout(3000);

const bukaKas = page.getByRole('button', { name: 'Buka Kas' });
if (await bukaKas.count()) {
  const kolom = page.locator('main input[inputmode="numeric"]').first();
  if (await kolom.count()) await kolom.fill('0');
  await bukaKas.first().click();
  await page.waitForTimeout(2000);
}

async function tambah(kata) {
  await page.fill('main input[type="search"]', kata);
  await page.waitForTimeout(900);
  const tombol = page.locator('main button[aria-label^="Tambah "]').first();
  const label = await tombol.getAttribute('aria-label');
  await tombol.click();
  await page.waitForTimeout(500);
  return label;
}

async function teksKeranjang() {
  return page.evaluate(() => {
    const kotak = document.querySelector('main .overflow-y-auto');
    return kotak ? kotak.innerText : '';
  });
}

await tambah('indomie');
await tambah('aqua');
const sebelum = await teksKeranjang();
cekIt('barang masuk keranjang', /Indomie/i.test(sebelum) && /Aqua/i.test(sebelum), sebelum.slice(0, 400));

// Pindah ke Produk & Stok lewat sidebar lalu kembali ke Kasir.
await page.locator('aside a[href="/produk"]').click();
await page.waitForTimeout(2000);
cekIt('pindah ke Produk', page.url().includes('/produk'), page.url());
await page.locator('aside a[href="/stok"]').click();
await page.waitForTimeout(1800);
await page.locator('aside a[href="/kasir"]').click();
await page.waitForTimeout(2200);
const setelahKembali = await teksKeranjang();
cekIt('daftar barang tetap ada setelah pindah menu', /Indomie/i.test(setelahKembali) && /Aqua/i.test(setelahKembali), setelahKembali.slice(0, 400));

// Reload penuh: draf masih ada.
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);
const setelahReload = await teksKeranjang();
cekIt('daftar barang tetap ada setelah reload', /Indomie/i.test(setelahReload) && /Aqua/i.test(setelahReload), setelahReload.slice(0, 400));

// Simpan struk: draf dibersihkan.
await page.locator('main input[aria-label="Jumlah dibayar"]').fill('1000000');
await page.getByRole('button', { name: 'Simpan Struk', exact: true }).click();
await page.waitForURL('**/kasir/struk/**', { timeout: 30000 });
await page.waitForTimeout(2000);
const sisaDraft = await page.evaluate(() => localStorage.getItem('th_draft_kasir'));
cekIt('draf dibersihkan setelah simpan', sisaDraft === null, sisaDraft);

// Tombol Kasir di struk mengembalikan keranjang lama, lalu draf tetap bertahan saat pindah menu.
await page.getByRole('button', { name: 'Kasir', exact: true }).click();
await page.waitForURL('**/kasir', { timeout: 20000 });
await page.waitForTimeout(2000);
const setelahKembaliDariStruk = await teksKeranjang();
cekIt(
  'keranjang kembali dari struk',
  /Indomie/i.test(setelahKembaliDariStruk) && /Aqua/i.test(setelahKembaliDariStruk),
  setelahKembaliDariStruk.slice(0, 400),
);
await page.locator('aside a[href="/stok"]').click();
await page.waitForTimeout(1500);
await page.locator('aside a[href="/kasir"]').click();
await page.waitForTimeout(2000);
const setelahKembaliDariStrukPindah = await teksKeranjang();
cekIt(
  'keranjang dari struk tetap ada setelah pindah menu',
  /Indomie/i.test(setelahKembaliDariStrukPindah) && /Aqua/i.test(setelahKembaliDariStrukPindah),
  setelahKembaliDariStrukPindah.slice(0, 400),
);
await page.getByRole('button', { name: 'Kosongkan', exact: true }).click();
await page.waitForTimeout(800);
const draftKosong = await page.evaluate(() => localStorage.getItem('th_draft_kasir'));
cekIt('Kosongkan menghapus draf', draftKosong === null, draftKosong);

await page.goto(`${BASE}/kasir`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
const kosong = await teksKeranjang();
cekIt('kasir kosong setelah struk disimpan', !/Indomie/i.test(kosong) && !/Aqua/i.test(kosong), kosong.slice(0, 300));

await browser.close();
const gagal = cek.filter((c) => !c.lulus);
console.log(`\n${cek.length - gagal.length}/${cek.length} lulus`);
process.exit(gagal.length ? 1 : 0);
