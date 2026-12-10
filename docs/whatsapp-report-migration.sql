-- Daily WhatsApp sales report (additive only, safe to run twice).
-- Run in the Neon SQL Editor on the production branch.

CREATE TABLE IF NOT EXISTS whatsapp_settings (
  id integer PRIMARY KEY DEFAULT 1,
  is_enabled boolean NOT NULL DEFAULT false,
  app_name text NOT NULL DEFAULT 'Gaurangadham Grantha Seva',
  send_time text NOT NULL DEFAULT '08:00',
  report_day text NOT NULL DEFAULT 'yesterday',
  dham_template text NOT NULL DEFAULT 'dham_daily_sales',
  all_template text NOT NULL DEFAULT 'all_dhams_daily_sales',
  template_lang text NOT NULL DEFAULT 'en',
  last_sent_for date,
  last_run_at timestamp,
  last_run_result text,
  updated_by text,
  updated_at timestamp NOT NULL DEFAULT now()
);
ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS app_name text NOT NULL DEFAULT 'Gaurangadham Grantha Seva';
INSERT INTO whatsapp_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS whatsapp_recipient (
  id serial PRIMARY KEY,
  user_id text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  last_sent_at timestamp,
  last_result text,
  added_by text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS wa_recipient_user_uq ON whatsapp_recipient (user_id);

-- Any person as recipient, with their own template and Dham (see whatsapp-recipient-choice-migration.sql)
ALTER TABLE whatsapp_recipient ADD COLUMN IF NOT EXISTS report text;
ALTER TABLE whatsapp_recipient ADD COLUMN IF NOT EXISTS dham_id integer;

SELECT * FROM whatsapp_settings;
