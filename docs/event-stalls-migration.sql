-- Event Stalls, phase 1: events, stalls and devotee teams (run once in the Neon SQL Editor).
-- Additive only: nothing existing changes. Safe to run twice.
-- The feature stays OFF for every Dham until the Chakra Sevak turns on "Event Stalls" in Dham Settings.
-- Run this BEFORE the code is deployed (the app reads the new dham column).

ALTER TABLE dham ADD COLUMN IF NOT EXISTS event_stalls_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS book_event (
  id serial PRIMARY KEY,
  dham_id integer NOT NULL,
  name text NOT NULL,
  place text,
  start_date date NOT NULL,
  end_date date NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_by text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS book_event_dham_idx ON book_event (dham_id, start_date);

CREATE TABLE IF NOT EXISTS event_stall (
  id serial PRIMARY KEY,
  event_id integer NOT NULL,
  dham_id integer NOT NULL,
  name text NOT NULL,
  place_note text,
  in_charge_id text,
  is_closed boolean NOT NULL DEFAULT false,
  created_by text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS event_stall_event_idx ON event_stall (event_id);

CREATE TABLE IF NOT EXISTS event_stall_member (
  id serial PRIMARY KEY,
  event_id integer NOT NULL,
  stall_id integer NOT NULL,
  user_id text NOT NULL,
  added_by text NOT NULL,
  added_at timestamp NOT NULL DEFAULT now(),
  removed_at timestamp,
  removed_by text
);
CREATE INDEX IF NOT EXISTS event_member_stall_idx ON event_stall_member (stall_id);
CREATE INDEX IF NOT EXISTS event_member_user_idx ON event_stall_member (user_id);
-- A devotee is on at most one stall of an event at a time.
CREATE UNIQUE INDEX IF NOT EXISTS event_member_one_stall ON event_stall_member (event_id, user_id) WHERE removed_at IS NULL;
