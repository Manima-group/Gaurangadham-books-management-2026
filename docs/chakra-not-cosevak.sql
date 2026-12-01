-- Chakra Sevaks are never Co-Sevaks (safe to run twice)
UPDATE "user" SET is_co_sevak = false WHERE role = 'admin' AND is_co_sevak;
SELECT name, phone, is_co_sevak FROM "user" WHERE role = 'admin';
