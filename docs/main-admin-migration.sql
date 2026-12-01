-- Main Admin label (additive, safe to run twice)
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS is_main_admin boolean NOT NULL DEFAULT false;
UPDATE "user" SET is_main_admin = true, name = 'Admin' WHERE phone = '9666750500' AND role = 'admin';
SELECT name, phone, role, is_main_admin FROM "user" WHERE is_main_admin;
