/**
 * Endpoint Scan Nota (AI): validasi unggahan, konfigurasi kosong, dan pembatas per IP.
 * Jalankan: node --test tests/scan-nota.test.js
 *
 * Tidak memanggil Gemini sungguhan; tes berhenti sebelum panggilan jaringan.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { resetDb, seedMaster, startServer, closePool } from './helper.js';

const { bersihkanCatatanScanNota } = await import('../src/routes/scanNota.js');

let api;

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z0ZkAAAAASUVORK5CYII=',
  'base64',
);

function formNota(blob, nama = 'nota.png', field = 'nota') {
  const form = new FormData();
  form.append(field, blob, nama);
  return form;
}

async function kirim(form, { token } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${api.base}/api/scan-nota`, { method: 'POST', headers, body: form });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body, headers: res.headers };
}

test.before(async () => {
  await resetDb();
  await seedMaster();
  api = await startServer();
});

test.after(async () => {
  await api.close();
  await closePool();
});

test('scan nota bisa dipanggil tanpa token server (sesi kasir lokal) dan menolak tanpa foto', async () => {
  const res = await kirim(new FormData());
  assert.equal(res.status, 400);
  assert.match(res.body.error, /field 'nota'/i);
});

test('scan nota menolak field unggahan yang salah', async () => {
  const form = formNota(new Blob([PNG_1X1], { type: 'image/png' }), 'nota.png', 'foto');
  const res = await kirim(form);
  assert.equal(res.status, 400);
  assert.match(res.body.error, /field bernama 'nota'/i);
});

test('scan nota menolak berkas yang bukan gambar', async () => {
  const form = formNota(new Blob(['bukan gambar'], { type: 'text/plain' }), 'nota.txt');
  const res = await kirim(form);
  assert.equal(res.status, 400);
  assert.match(res.body.error, /Format foto nota/i);
});

test('scan nota menjawab 503 dengan pesan jelas bila GEMINI_API_KEY kosong', async () => {
  const asli = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = '';
  try {
    const form = formNota(new Blob([PNG_1X1], { type: 'image/png' }));
    const res = await kirim(form);
    assert.equal(res.status, 503);
    assert.match(res.body.error, /GEMINI_API_KEY/);
  } finally {
    if (asli === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = asli;
  }
});

test('scan nota dibatasi per IP untuk menjaga kuota Gemini', async () => {
  const asli = process.env.SCAN_NOTA_MAKS_PER_MENIT;
  process.env.SCAN_NOTA_MAKS_PER_MENIT = '2';
  bersihkanCatatanScanNota();
  try {
    const form = () => new FormData();
    assert.equal((await kirim(form())).status, 400);
    assert.equal((await kirim(form())).status, 400);
    const ketiga = await kirim(form());
    assert.equal(ketiga.status, 429);
    assert.match(ketiga.body.error, /Terlalu banyak scan nota/i);
    assert.ok(Number(ketiga.headers.get('retry-after')) >= 1);
  } finally {
    if (asli === undefined) delete process.env.SCAN_NOTA_MAKS_PER_MENIT;
    else process.env.SCAN_NOTA_MAKS_PER_MENIT = asli;
    bersihkanCatatanScanNota();
  }
});
