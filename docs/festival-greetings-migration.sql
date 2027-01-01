-- Festival greetings: an animated devotional greeting each person sees once (New Year 2027 is the first).
-- Additive only, safe to run twice. Run in the Neon SQL Editor on the production branch.
-- Until this is run, the app works exactly as before and nobody sees a greeting.

CREATE TABLE IF NOT EXISTS greeting (
  id serial PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  name text NOT NULL,                       -- shown only to the Chakra Sevak
  photo text NOT NULL,                      -- picture path inside the app
  title text NOT NULL,
  title_te text,
  title_hi text,
  message text NOT NULL,
  verse text,
  show_prabhupada boolean NOT NULL DEFAULT true,
  from_date date NOT NULL,                  -- IST, both days included
  to_date date NOT NULL,
  is_on boolean NOT NULL DEFAULT false,
  notified_at timestamp,                    -- when the phone notification was sent (once)
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS greeting_seen (
  greeting_id integer NOT NULL REFERENCES greeting(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  seen_at timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY (greeting_id, user_id)
);

INSERT INTO greeting (slug, name, photo, title, title_te, title_hi, message, verse, from_date, to_date, is_on)
VALUES (
  'new-year-2027', 'New Year 2027', '/greetings/radha-krishna.webp', 'Happy New Year 2027',
  'నూతన సంవత్సర శుభాకాంక్షలు', 'नव वर्ष 2027 की हार्दिक शुभकामनाएँ',
  'May Sri Krishna bless you and your family. May every book you share this year bring His light to one more home.',
  '“Whatever you do… do that, O son of Kuntī, as an offering to Me.” Bhagavad-gītā 9.27',
  '2027-01-01', '2027-01-07', true
)
ON CONFLICT (slug) DO NOTHING;

SELECT name, from_date, to_date, is_on FROM greeting;
