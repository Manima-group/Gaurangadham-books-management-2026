-- WhatsApp daily report: any person as recipient, each with their own template and Dham.
-- Additive only, safe to run twice. Run in the Neon SQL Editor (production branch)
-- AFTER docs/whatsapp-report-migration.sql (already run).
--   report  = 'dham' (one Dham's figures, template dham_daily_sales) or 'all' (all Dhams, all_dhams_daily_sales)
--   dham_id = the Dham for 'dham'
-- Existing rows keep NULL and work as before: Chakra Sevak gets all Dhams, others their own Dham.

ALTER TABLE whatsapp_recipient ADD COLUMN IF NOT EXISTS report text;
ALTER TABLE whatsapp_recipient ADD COLUMN IF NOT EXISTS dham_id integer;

SELECT r.user_id, u.name, r.is_active, r.report, r.dham_id FROM whatsapp_recipient r JOIN "user" u ON u.id = r.user_id;
