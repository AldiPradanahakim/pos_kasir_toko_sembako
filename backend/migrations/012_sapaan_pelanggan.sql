-- 012_sapaan_pelanggan.sql — pilihan sapaan pelanggan di struk (tuan/nyonya/toko, boleh kosong).
-- Sapaan terpisah dari nama; struk hanya mencetak sapaan yang dipilih, bukan ketiganya.
ALTER TABLE sales ADD COLUMN sapaan text;
ALTER TABLE sales ADD CONSTRAINT sales_sapaan_check CHECK (sapaan IS NULL OR sapaan IN ('tuan', 'nyonya', 'toko'));
