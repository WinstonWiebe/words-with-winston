-- Motocross / supercross stats. Filled by scraper/, read by src/worker.js.
-- A "race" is one session at an event: a main event, a moto, an overall, a heat, an LCQ or qualifying.
-- Columns the source doesn't have for a race stay NULL, and the site hides stats with no data.
CREATE TABLE IF NOT EXISTS riders (
  id INTEGER PRIMARY KEY,
  src_id TEXT UNIQUE,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  country TEXT,
  hometown TEXT,
  state TEXT,
  birthdate TEXT                 -- YYYY-MM-DD
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  src_id TEXT UNIQUE,
  discipline TEXT NOT NULL,      -- 'SX' supercross, 'MX' outdoors, 'SMX' playoffs/finals, 'MXGP', 'MXoN', ...
  series TEXT NOT NULL,          -- 'AMA Supercross', 'Pro Motocross', 'SuperMotocross', ...
  season INTEGER NOT NULL,
  round INTEGER,
  name TEXT,
  venue TEXT,
  city TEXT,
  state TEXT,
  country TEXT,
  date TEXT,                     -- YYYY-MM-DD
  conditions TEXT                -- 'Mud', 'Dry', ... when known
);
CREATE TABLE IF NOT EXISTS races (
  id INTEGER PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES events(id),
  class TEXT NOT NULL,           -- '450', '250', '500cc', '125'
  region TEXT,                   -- 'East', 'West', 'Showdown' for 250 supercross
  kind TEXT NOT NULL,            -- 'main' | 'overall' | 'moto' | 'heat' | 'semi' | 'lcq' | 'qualifying'
  label TEXT,                    -- 'Main Event', 'Moto 1', 'Heat 2', 'Triple Crown Race 3'
  laps INTEGER,
  UNIQUE (event_id, class, kind, label)
);
CREATE TABLE IF NOT EXISTS results (
  race_id INTEGER NOT NULL REFERENCES races(id),
  rider_id INTEGER NOT NULL REFERENCES riders(id),
  pos INTEGER,                   -- NULL for DNS / DQ
  status TEXT,                   -- 'DNF', 'DNS', 'DQ' or NULL
  number TEXT,
  bike TEXT,                     -- brand
  team TEXT,
  points INTEGER,
  laps INTEGER,                  -- laps completed
  laps_led INTEGER,
  holeshot INTEGER,              -- 1 if they took the holeshot
  start_pos INTEGER,             -- position after lap 1
  best_lap_ms INTEGER,
  best_lap_rank INTEGER,         -- 1 = fastest lap of the race
  total_ms INTEGER,
  gap TEXT,                      -- as published: '+4.312', '1 lap'
  PRIMARY KEY (race_id, rider_id)
);
-- Lap-by-lap running order, when the source has it. laps_led is computed from it.
CREATE TABLE IF NOT EXISTS laps (
  race_id INTEGER NOT NULL,
  rider_id INTEGER NOT NULL,
  lap INTEGER NOT NULL,
  pos INTEGER,
  time_ms INTEGER,
  PRIMARY KEY (race_id, rider_id, lap)
);
CREATE TABLE IF NOT EXISTS standings (
  discipline TEXT NOT NULL,
  series TEXT NOT NULL,
  season INTEGER NOT NULL,
  class TEXT NOT NULL,
  region TEXT NOT NULL DEFAULT '',
  rider_id INTEGER NOT NULL REFERENCES riders(id),
  pos INTEGER NOT NULL,
  points INTEGER,
  PRIMARY KEY (series, season, class, region, rider_id)
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE INDEX IF NOT EXISTS results_rider ON results(rider_id);
CREATE INDEX IF NOT EXISTS races_event ON races(event_id);
CREATE INDEX IF NOT EXISTS races_kind ON races(kind, class);
CREATE INDEX IF NOT EXISTS events_season ON events(discipline, season);
CREATE INDEX IF NOT EXISTS standings_rider ON standings(rider_id);
CREATE INDEX IF NOT EXISTS riders_name ON riders(name COLLATE NOCASE);
