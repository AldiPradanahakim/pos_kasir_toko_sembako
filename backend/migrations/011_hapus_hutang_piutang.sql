-- 011_hapus_hutang_piutang.sql — fitur hutang/piutang dihapus seluruhnya.
-- debt_payments lebih dulu karena memiliki foreign key ke debts.
DROP TABLE IF EXISTS debt_payments;
DROP TABLE IF EXISTS debts;
