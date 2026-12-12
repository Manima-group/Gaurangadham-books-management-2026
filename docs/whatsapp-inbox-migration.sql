-- WhatsApp replies inbox, delivery status and auto-reply (feat/whatsapp-inbox)
-- Additive only. Safe to run twice. Run on Neon DEMO branch first, then PRODUCTION, BEFORE merging.

ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS auto_reply_on boolean NOT NULL DEFAULT false;
ALTER TABLE whatsapp_settings ADD COLUMN IF NOT EXISTS auto_reply_text text NOT NULL
  DEFAULT '🙏 Hare Krishna. This is an automatic report and replies here are not read. For help, please contact Manima Ai Tech Solution (Naveen/Srikanth).';

ALTER TABLE whatsapp_recipient ADD COLUMN IF NOT EXISTS last_message_id text;
ALTER TABLE whatsapp_recipient ADD COLUMN IF NOT EXISTS last_status text;
ALTER TABLE whatsapp_recipient ADD COLUMN IF NOT EXISTS last_status_at timestamp;

CREATE TABLE IF NOT EXISTS whatsapp_inbox (
  id serial PRIMARY KEY,
  wa_message_id text NOT NULL,
  from_phone text NOT NULL,
  user_id text,
  profile_name text,
  kind text NOT NULL,
  body text,
  received_at timestamp NOT NULL DEFAULT now(),
  seen_at timestamp
);
CREATE UNIQUE INDEX IF NOT EXISTS wa_inbox_msg_uq ON whatsapp_inbox (wa_message_id);
CREATE INDEX IF NOT EXISTS wa_inbox_received_idx ON whatsapp_inbox (received_at);

CREATE TABLE IF NOT EXISTS whatsapp_contact (
  phone text PRIMARY KEY,
  last_auto_reply_at timestamp,
  is_muted boolean NOT NULL DEFAULT false,
  updated_by text,
  updated_at timestamp NOT NULL DEFAULT now()
);

-- Check (must return 7 rows):
SELECT table_name, column_name FROM information_schema.columns
WHERE (table_name = 'whatsapp_settings' AND column_name IN ('auto_reply_on','auto_reply_text'))
   OR (table_name = 'whatsapp_recipient' AND column_name IN ('last_message_id','last_status','last_status_at'))
   OR (table_name IN ('whatsapp_inbox','whatsapp_contact') AND column_name IN ('wa_message_id','is_muted'))
ORDER BY table_name, column_name;
