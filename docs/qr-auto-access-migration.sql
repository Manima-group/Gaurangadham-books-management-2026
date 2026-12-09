-- QR sign-up auto access (PR: feat/qr-auto-access)
-- Additive only. Safe to run twice. Run on Neon DEMO branch first, then PRODUCTION, BEFORE merging.
-- Default false = new QR sign-ups get Contacts + Book Distribution at once (no approval wait).
-- Chakra Sevak can turn it ON in Registration Requests to go back to the old approval flow.
ALTER TABLE organization ADD COLUMN IF NOT EXISTS qr_needs_approval boolean NOT NULL DEFAULT false;

-- Check (must return 1 row):
SELECT column_name, data_type, column_default FROM information_schema.columns
WHERE table_name = 'organization' AND column_name = 'qr_needs_approval';
