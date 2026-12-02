-- App Feedback — additive only. Safe to run more than once.
-- Run on Neon (production branch AND demo branch) BEFORE merging the PR.

-- 1. Chakra Sevak switch (OFF by default)
ALTER TABLE organization ADD COLUMN IF NOT EXISTS feedback_enabled boolean NOT NULL DEFAULT false;

-- 2. Per user: login count (ask starts from 2nd login) + when feedback was given (never asked again)
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS login_count integer NOT NULL DEFAULT 0;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS feedback_at timestamp;

-- Existing users: count their past logins from Activity History (only raises 0 → real count)
UPDATE "user" u SET login_count = a.n
FROM (SELECT user_id, count(*)::int AS n FROM activity_log WHERE action LIKE '% logged in' GROUP BY user_id) a
WHERE a.user_id = u.id AND u.login_count = 0;

-- 3. Feedback rows (anonymous rows keep no user or Dham)
CREATE TABLE IF NOT EXISTS app_feedback (
  id         serial PRIMARY KEY,
  user_id    text,
  role       text      NOT NULL,
  dham_id    integer,
  rating     integer   NOT NULL CHECK (rating BETWEEN 1 AND 5),
  tags       text      NOT NULL DEFAULT '',
  comment    text,
  anonymous  boolean   NOT NULL DEFAULT false,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_feedback_created_idx ON app_feedback (created_at);

-- Check (expect: 1 table, 3 columns)
SELECT 'app_feedback' AS t, count(*) FROM information_schema.tables WHERE table_name = 'app_feedback'
UNION ALL
SELECT 'new columns', count(*) FROM information_schema.columns
WHERE (table_name = 'organization' AND column_name = 'feedback_enabled')
   OR (table_name = 'user' AND column_name IN ('login_count', 'feedback_at'));
