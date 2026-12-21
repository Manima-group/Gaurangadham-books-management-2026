-- Feedback popup tracking (App Feedback page: shown / ignored / logged out / given / Google review).
-- Additive only, safe to run twice. Run in the Neon SQL Editor on the production branch.
-- Until this is run, the app works exactly as before; the tracking section just asks for this SQL.

CREATE TABLE IF NOT EXISTS feedback_popup_event (
  id serial PRIMARY KEY,
  user_id text NOT NULL,
  kind text NOT NULL,          -- shown | dismissed | logout | given | google
  via text,                    -- shown: login | logout · dismissed: later | close
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS feedback_popup_event_user_idx ON feedback_popup_event (user_id, created_at);

SELECT count(*) AS popup_events FROM feedback_popup_event;
