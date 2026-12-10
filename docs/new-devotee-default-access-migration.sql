-- New-devotee default access (PR: feat/new-devotee-default-access)
-- Additive only. Safe to run twice. Run on Neon DEMO branch first, then PRODUCTION, BEFORE merging.
-- Chakra Sevak setting (Registration Requests page): what every NEW devotee gets once approved.
--   Dham Sales View   -> ON by default (own-Dham totals only, no names)
--   Book Availability -> OFF by default (shows mobile numbers; Chakra Sevak decides)
-- People who already joined are NOT changed.
ALTER TABLE organization ADD COLUMN IF NOT EXISTS new_devotee_dham_sales boolean NOT NULL DEFAULT true;
ALTER TABLE organization ADD COLUMN IF NOT EXISTS new_devotee_availability boolean NOT NULL DEFAULT false;

-- Check (must return 2 rows):
SELECT column_name, data_type, column_default FROM information_schema.columns
WHERE table_name = 'organization' AND column_name IN ('new_devotee_dham_sales', 'new_devotee_availability');
