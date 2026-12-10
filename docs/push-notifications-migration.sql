-- Phone pop-up notifications (Web Push). Additive only, safe to run twice.
-- Run in the Neon SQL Editor on the production branch.
-- Until this is run, the app works exactly as before (bell only); pop-ups are simply skipped.

CREATE TABLE IF NOT EXISTS push_subscription (
  id serial PRIMARY KEY,
  user_id text NOT NULL,
  endpoint text NOT NULL,
  p256dh text NOT NULL,
  auth text NOT NULL,
  device text,
  created_at timestamp NOT NULL DEFAULT now(),
  last_used_at timestamp
);
CREATE UNIQUE INDEX IF NOT EXISTS push_sub_endpoint_uq ON push_subscription (endpoint);
CREATE INDEX IF NOT EXISTS push_sub_user_idx ON push_subscription (user_id);

SELECT count(*) AS phones_with_popups FROM push_subscription;
