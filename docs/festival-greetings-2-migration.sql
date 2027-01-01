-- Festival greetings, part 2: uploaded pictures and the automatic morning notification.
-- Additive only, safe to run twice. Run in the Neon SQL Editor on the production branch,
-- after docs/festival-greetings-migration.sql. Until it is run, adding greetings with the ready
-- pictures works; only "Upload my own" and "Send by itself" ask for this step.

CREATE TABLE IF NOT EXISTS greeting_photo (
  id text PRIMARY KEY,
  mime text NOT NULL,
  data text NOT NULL,                       -- base64, made small in the browser first
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS greeting_auto_push (
  greeting_id integer PRIMARY KEY REFERENCES greeting(id) ON DELETE CASCADE
);

SELECT 'Festival greetings part 2 is ready' AS result;
