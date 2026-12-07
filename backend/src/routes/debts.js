import express from 'express';
import { q, tx, jakartaDate } from '../db.js';
import { requireSuperadmin } from '../auth.js';
import { audit } from '../audit.js';
import { ApiError, toInt, toStr, dateOrNull, limitOf, insertCashFlow, shiftTerbukaId } from '../lib.js';

const router = express.Router();
const TIPE = ['utang', 'piutang'];

const COLS = `d.id, d.tipe, d.pihak, d.jumlah, d.dibayar, d.jumlah - d.dibayar AS sisa,
              to_char(d.jatuh_tempo, 'YYYY-MM-DD') AS jatuh_tempo, d.keterangan, d.status,
              d.created_at, d.customer_id, d.sale_id, s.no_struk,
              u.name AS user_name`;

const FROM = `FROM debts d
              LEFT JOIN users u ON u.id = d.user_id
              LEFT JOIN sales s ON s.id = d.sale_id`;

router.get('/debts', async (req, res) => {
  const tipe = toStr(req.query.tipe);
  const status = toStr(req.query.status);
  if (tipe && !TIPE.includes(tipe)) throw new ApiError(422, "tipe harus 'utang' atau 'piutang'");
  if (status && status !== 'belum' && status !== 'lunas') {
    throw new ApiError(422, "status harus 'belum' atau 'lunas'");
  }

  const { rows } = await q(
    `SELECT ${COLS}
       ${FROM}
      WHERE ($1::text IS NULL OR d.tipe = $1)
        AND ($2::text IS NULL OR d.status = $2)
      ORDER BY d.status, d.created_at DESC, d.id DESC
      LIMIT $3`,
    [tipe, status, limitOf(req.query.limit, 200)],
  );
  res.json(rows);
});

/**
 * Saldo piutang/utang per pelanggan: yang dicari pemilik toko saat menagih bukan daftar
 * bon, tapi "siapa saja yang masih berutang dan berapa". Baris `pihak` tanpa pelanggan
 * (utang ke supplier yang diketik bebas) tetap muncul, dikelompokkan per nama.
 */
router.get('/debts/pelanggan', async (req, res) => {
  const tipe = toStr(req.query.tipe) ?? 'piutang';
  if (!TIPE.includes(tipe)) throw new ApiError(422, "tipe harus 'utang' atau 'piutang'");

  const { rows } = await q(
    `SELECT d.customer_id, COALESCE(c.nama, d.pihak) AS nama,
            COALESCE(c.telepon, '') AS telepon,
            COUNT(*) AS jumlah_bon,
            COALESCE(SUM(d.jumlah - d.dibayar), 0) AS sisa,
            MIN(d.created_at) AS bon_tertua,
            MIN(d.jatuh_tempo) AS jatuh_tempo_terdekat
       FROM debts d
       LEFT JOIN customers c ON c.id = d.customer_id
      WHERE d.tipe = $1 AND d.status = 'belum'
      -- Nama diambil dari tabel pelanggan, bukan dari tiap bon: "Bu Ani" dan "BU ANI"
      -- adalah orang yang sama dan harus jadi satu baris tagihan.
      GROUP BY d.customer_id, COALESCE(c.nama, d.pihak), c.telepon
      ORDER BY sisa DESC, nama`,
    [tipe],
  );
  res.json({ tipe, rows });
});

/** Riwayat pelunasan satu bon. */
router.get('/debts/:id/bayar', async (req, res) => {
  const id = toInt(req.params.id);
  if (id === null) throw new ApiError(404, 'Hutang/piutang tidak ditemukan');
  const { rows } = await q(
    `SELECT dp.id, dp.jumlah, dp.catatan, dp.created_at, u.name AS user_name
       FROM debt_payments dp LEFT JOIN users u ON u.id = dp.user_id
      WHERE dp.debt_id = $1 ORDER BY dp.created_at, dp.id`,
    [id],
  );
  res.json(rows);
});

/**
 * Catat pelunasan (cicilan) sebuah bon. `dibayar` di debts adalah akumulasi, jadi jumlah
 * yang dikirim di sini adalah TAMBAHAN — bukan total. Uangnya ikut masuk buku kas karena
 * pelunasan piutang benar-benar uang yang diterima toko.
 */
router.post('/debts/:id/bayar', async (req, res) => {
  const id = toInt(req.params.id);
  if (id === null) throw new ApiError(404, 'Hutang/piutang tidak ditemukan');
  const jumlah = toInt(req.body?.jumlah);
  if (jumlah === null || jumlah <= 0) throw new ApiError(422, 'jumlah harus bilangan bulat lebih dari 0');

  const out = await tx(async (c) => {
    const { rows: found } = await c.query(
      'SELECT id, tipe, pihak, jumlah, dibayar, status FROM debts WHERE id = $1 FOR UPDATE',
      [id],
    );
    if (!found.length) throw new ApiError(404, 'Hutang/piutang tidak ditemukan');
    const d = found[0];
    if (d.status === 'lunas') throw new ApiError(422, 'Bon ini sudah lunas');
    if (d.dibayar + jumlah > d.jumlah) {
      throw new ApiError(422, `Pelunasan melebihi sisa (sisa ${d.jumlah - d.dibayar})`);
    }

    const dibayar = d.dibayar + jumlah;
    const lunas = dibayar >= d.jumlah;
    await c.query('UPDATE debts SET dibayar = $1, status = $2 WHERE id = $3', [
      dibayar,
      lunas ? 'lunas' : 'belum',
      id,
    ]);
    await c.query(
      'INSERT INTO debt_payments (debt_id, jumlah, catatan, user_id) VALUES ($1, $2, $3, $4)',
      [id, jumlah, toStr(req.body?.catatan), req.user.id],
    );
    await insertCashFlow(c, {
      tanggal: jakartaDate(),
      tipe: d.tipe === 'piutang' ? 'masuk' : 'keluar',
      kategori: 'pelunasan',
      jumlah,
      keterangan: `Pelunasan ${d.tipe} ${d.pihak}`,
      refType: 'debt',
      refId: id,
      userId: req.user.id,
      // Pelunasan diterima (piutang) atau dibayar (utang) di meja kasir: ikut shift yang
      // sedang terbuka supaya laci tetap bisa dicocokkan saat tutup kas.
      shiftId: await shiftTerbukaId(c, req.user.id),
    });

    const { rows: row } = await c.query(`SELECT ${COLS} ${FROM} WHERE d.id = $1`, [id]);
    return row[0];
  });

  res.json(out);
});

router.post('/debts', async (req, res) => {
  const tipe = toStr(req.body?.tipe);
  const pihak = toStr(req.body?.pihak);
  const jumlah = toInt(req.body?.jumlah);
  if (!TIPE.includes(tipe)) throw new ApiError(422, "tipe harus 'utang' atau 'piutang'");
  if (!pihak) throw new ApiError(422, 'pihak wajib diisi');
  if (jumlah === null || jumlah <= 0) throw new ApiError(422, 'jumlah harus bilangan bulat lebih dari 0');

  const dibayar = req.body?.dibayar === undefined || req.body?.dibayar === null ? 0 : toInt(req.body.dibayar);
  if (dibayar === null || dibayar < 0) throw new ApiError(422, 'dibayar harus bilangan bulat >= 0');
  if (dibayar > jumlah) throw new ApiError(422, 'dibayar tidak boleh lebih besar dari jumlah');

  const jatuhTempo = req.body?.jatuh_tempo === undefined || req.body?.jatuh_tempo === null || req.body?.jatuh_tempo === ''
    ? null
    : dateOrNull(req.body.jatuh_tempo);
  if (req.body?.jatuh_tempo !== undefined && req.body?.jatuh_tempo !== null && req.body?.jatuh_tempo !== '' && !jatuhTempo) {
    throw new ApiError(422, 'jatuh_tempo tidak valid (YYYY-MM-DD)');
  }

  const { rows } = await q(
    `INSERT INTO debts (tipe, pihak, jumlah, dibayar, jatuh_tempo, keterangan, status, user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id`,
    [tipe, pihak, jumlah, dibayar, jatuhTempo, toStr(req.body?.keterangan),
      dibayar >= jumlah ? 'lunas' : 'belum', req.user.id],
  );
  res.status(201).json((await q(`SELECT ${COLS} ${FROM} WHERE d.id = $1`, [rows[0].id])).rows[0]);
});

/**
 * PUT hanya mengubah DATA bon: tipe, pihak, jumlah, jatuh tempo, keterangan.
 *
 * `dibayar` sengaja TIDAK bisa diubah di sini. Dulu bisa, dan itu jalur pintas: bon 100.000
 * di-PUT `{dibayar: 100000}` jadi `lunas` tanpa satu pun baris `debt_payments` dan tanpa uang
 * masuk buku kas. Pelunasan hanya lewat `POST /debts/:id/bayar`, satu-satunya jalur yang
 * mencatat riwayat cicilan sekaligus baris kas — sehingga piutang dan kas selalu cocok.
 */
router.put('/debts/:id', requireSuperadmin, async (req, res) => {
  const id = toInt(req.params.id);
  if (id === null) throw new ApiError(404, 'Hutang/piutang tidak ditemukan');
  if (req.body?.dibayar !== undefined && req.body?.dibayar !== null) {
    throw new ApiError(
      422,
      'dibayar tidak bisa diubah di sini. Catat pelunasan lewat tombol Bayar agar kas dan riwayatnya ikut tercatat.',
    );
  }

  const row = await tx(async (c) => {
    const { rows: found } = await c.query('SELECT id, jumlah, dibayar FROM debts WHERE id = $1 FOR UPDATE', [id]);
    if (!found.length) throw new ApiError(404, 'Hutang/piutang tidak ditemukan');

    const tipe = req.body?.tipe === undefined ? null : toStr(req.body.tipe);
    if (tipe !== null && !TIPE.includes(tipe)) throw new ApiError(422, "tipe harus 'utang' atau 'piutang'");

    const jumlah = req.body?.jumlah === undefined ? null : toInt(req.body.jumlah);
    if (req.body?.jumlah !== undefined && (jumlah === null || jumlah <= 0)) {
      throw new ApiError(422, 'jumlah harus bilangan bulat lebih dari 0');
    }

    const jatuhTempo = req.body?.jatuh_tempo === undefined ? null : dateOrNull(req.body.jatuh_tempo);
    if (req.body?.jatuh_tempo !== undefined && req.body?.jatuh_tempo !== null && req.body?.jatuh_tempo !== '' && !jatuhTempo) {
      throw new ApiError(422, 'jatuh_tempo tidak valid (YYYY-MM-DD)');
    }

    const jumlahAkhir = jumlah ?? found[0].jumlah;
    // Yang sudah dibayar tetap: tidak boleh turun di bawahnya, dan jumlah baru tidak boleh
    // lebih kecil dari uang yang sudah diterima.
    const dibayarAkhir = found[0].dibayar;
    if (dibayarAkhir > jumlahAkhir) {
      throw new ApiError(
        422,
        `Jumlah tidak boleh lebih kecil dari yang sudah dibayar (${dibayarAkhir})`,
      );
    }

    const statusInput = req.body?.status === undefined ? null : toStr(req.body.status);
    if (statusInput !== null && statusInput !== 'belum' && statusInput !== 'lunas') {
      throw new ApiError(422, "status harus 'belum' atau 'lunas'");
    }
    // Status bukan tombol: ia hanya cermin dari uang yang benar-benar diterima. Tanpa ini,
    // `{status:'lunas'}` melunasi bon tanpa pelunasan dan tanpa baris kas — lubang yang sama
    // dengan `dibayar`, hanya lewat pintu lain.
    const statusAkhir = dibayarAkhir >= jumlahAkhir ? 'lunas' : 'belum';
    if (statusInput !== null && statusInput !== statusAkhir) {
      throw new ApiError(
        422,
        statusAkhir === 'lunas'
          ? 'Bon ini sudah lunas; status tidak perlu diubah.'
          : 'Status lunas hanya bisa lewat tombol Bayar, supaya kas dan riwayatnya ikut tercatat.',
      );
    }

    const { rows } = await c.query(
      `UPDATE debts SET
         tipe        = COALESCE($1, tipe),
         pihak       = COALESCE($2, pihak),
         jumlah      = $3,
         dibayar     = $4,
         jatuh_tempo = CASE WHEN $5::boolean THEN $6::date ELSE jatuh_tempo END,
         keterangan  = CASE WHEN $7::boolean THEN $8 ELSE keterangan END,
         status      = $9
       WHERE id = $10
       RETURNING id`,
      [
        tipe,
        req.body?.pihak === undefined ? null : toStr(req.body.pihak),
        jumlahAkhir,
        dibayarAkhir,
        req.body?.jatuh_tempo !== undefined,
        req.body?.jatuh_tempo === null || req.body?.jatuh_tempo === '' ? null : jatuhTempo,
        req.body?.keterangan !== undefined,
        toStr(req.body?.keterangan),
        statusAkhir,
        id,
      ],
    );
    const { rows: out } = await c.query(
      `SELECT ${COLS} ${FROM} WHERE d.id = $1`,
      [rows[0].id],
    );
    return out[0];
  });

  res.json(row);
});

/**
 * Hapus bon beserta baris kas pelunasannya. `debt_payments` sudah ikut terhapus lewat
 * `ON DELETE CASCADE`, tetapi `cash_flows` tidak punya FK ke `debts` — tanpa sapuan ini,
 * uang pelunasan tetap tercatat untuk piutang yang sudah tidak ada dan buku kas tidak bisa
 * direkonsiliasi. `sales.js` sudah melakukan hal yang sama untuk hapus transaksi.
 */
router.delete('/debts/:id', requireSuperadmin, async (req, res) => {
  const id = toInt(req.params.id);
  if (id === null) throw new ApiError(404, 'Hutang/piutang tidak ditemukan');

  const rowCount = await tx(async (c) => {
    const { rows } = await c.query('SELECT id FROM debts WHERE id = $1 FOR UPDATE', [id]);
    if (!rows.length) return 0;
    await c.query("DELETE FROM cash_flows WHERE ref_type = 'debt' AND ref_id = $1", [id]);
    await c.query('DELETE FROM debts WHERE id = $1', [id]);
    return 1;
  });
  if (!rowCount) throw new ApiError(404, 'Hutang/piutang tidak ditemukan');

  await audit(req, 'debts.delete', 'debts', id);
  res.json({ ok: true });
});

export default router;
