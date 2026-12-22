-- Running number of internal barcodes. A sequence never hands out the same value
-- twice, even to concurrent or rolled-back transactions. The maximum matches the
-- 10 digits available after the "29" prefix of an EAN-13.
CREATE SEQUENCE "internal_barcode_seq" AS BIGINT MINVALUE 1 MAXVALUE 9999999999;
