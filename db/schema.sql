-- Client CRM database schema (SQLite).
-- The server runs this file on every start; every statement is safe to repeat.

CREATE TABLE IF NOT EXISTS contacts (
  id               TEXT PRIMARY KEY,
  name             TEXT    NOT NULL,
  company          TEXT    NOT NULL DEFAULT '',
  email            TEXT    NOT NULL DEFAULT '',
  phone            TEXT    NOT NULL DEFAULT '',
  stage            TEXT    NOT NULL DEFAULT 'Lead'
                   CHECK (stage IN ('Lead', 'Qualified', 'Proposal', 'Won', 'Lost')),
  value            INTEGER NOT NULL DEFAULT 0 CHECK (value >= 0),  -- deal value in whole US dollars
  notes            TEXT    NOT NULL DEFAULT '',
  sample           INTEGER NOT NULL DEFAULT 0,                     -- 1 = demo row, removable from the UI
  created_at       INTEGER NOT NULL,                               -- Unix time in milliseconds
  updated_at       INTEGER NOT NULL,
  last_activity_at INTEGER
);

CREATE TABLE IF NOT EXISTS activities (
  id         TEXT PRIMARY KEY,
  contact_id TEXT    NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  kind       TEXT    NOT NULL CHECK (kind IN ('Note', 'Call', 'Email', 'Meeting')),
  text       TEXT    NOT NULL,
  at         INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_activities_contact ON activities (contact_id, at DESC);

-- Small key/value table, used to remember that sample data was loaded once.
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
