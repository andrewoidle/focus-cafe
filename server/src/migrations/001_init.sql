-- Seats, tables and events. Store only what the café needs: a random seat ID, a coarse timezone offset, events.
-- No names, no locations.

CREATE TABLE tables (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('public', 'private')),
  -- Join code, private tables only.
  code TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  last_active_at INTEGER NOT NULL
);

CREATE TABLE seats (
  id TEXT PRIMARY KEY,
  secret_hash BLOB NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  tz_offset INTEGER NOT NULL DEFAULT 0,
  present INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'sitting' CHECK (state IN ('sitting', 'focusing', 'on_break')),
  timer_start INTEGER,
  timer_duration INTEGER
);

-- A seat sits at one table at a time; the row stays across days (seats are sticky).
CREATE TABLE table_members (
  table_id TEXT NOT NULL REFERENCES tables (id) ON DELETE CASCADE,
  seat_id TEXT NOT NULL UNIQUE REFERENCES seats (id) ON DELETE CASCADE,
  joined_at INTEGER NOT NULL,
  last_active_at INTEGER NOT NULL,
  PRIMARY KEY (table_id, seat_id)
);

-- The id is monotonic: it is the sync cursor.
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  table_id TEXT NOT NULL,
  seat_id TEXT NOT NULL,
  type TEXT NOT NULL,
  t INTEGER NOT NULL,
  received_at INTEGER NOT NULL,
  data TEXT
);

CREATE INDEX events_table_id ON events (table_id, id);
CREATE INDEX events_received_at ON events (received_at);
CREATE INDEX members_last_active ON table_members (last_active_at);
CREATE INDEX seats_last_seen ON seats (last_seen_at);
CREATE INDEX seats_present ON seats (present);
CREATE INDEX tables_last_active ON tables (last_active_at);
