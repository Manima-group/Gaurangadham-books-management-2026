-- Event shared stalls (one pool of Dham books, move books between stalls, one event total).
-- Run this ONCE in the Neon SQL Editor BEFORE deploying the code (the app reads book_event.shared_stalls).
-- Additive only: existing events stay "separate stalls" and work exactly as before.
ALTER TABLE book_event ADD COLUMN IF NOT EXISTS shared_stalls boolean NOT NULL DEFAULT false;
