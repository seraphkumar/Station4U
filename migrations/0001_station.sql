-- The Station's tables. Apply with `npm run db:migrate:remote` (and :local for the preview).

-- The Station's own records: the CMS board's cards, what was typed on each post, the
-- series list, hooks read off covers, follower counts. One row per record: a collection
-- name, an id and the record itself as JSON. A new kind of record needs no new table,
-- just a new collection name.
CREATE TABLE station_docs (
  collection TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL,            -- the record, as JSON
  updated_at TEXT NOT NULL,      -- ISO time of the last write
  PRIMARY KEY (collection, id)
);

-- One row per app connected through its API. The tokens come from the login the owner
-- does once at /api/station/connect/<app> (src/server/social.ts).
CREATE TABLE station_tokens (
  provider TEXT PRIMARY KEY,     -- 'tiktok' | 'instagram' | 'youtube'
  access_token TEXT NOT NULL,
  refresh_token TEXT,
  expires_at TEXT,               -- ISO time the access token stops working
  account TEXT,                  -- display name or id of the account
  scope TEXT,
  updated_at TEXT NOT NULL
);

-- One row per post as last pulled from its app, or last read from the Google Sheet.
CREATE TABLE station_social (
  provider TEXT NOT NULL,        -- 'tiktok' | 'instagram' | 'youtube'
  post_id TEXT NOT NULL,
  data TEXT NOT NULL,            -- JSON: url, caption, createdAt, views, likes, comments, shares, saves ...
  fetched_at TEXT NOT NULL,
  PRIMARY KEY (provider, post_id)
);

-- Every pull, with what it found. The newest 200 are kept.
CREATE TABLE station_runs (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,            -- 'social' (a pull) | 'press' (Pull now was pressed)
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL,          -- 'ok' | 'partial' | 'error'
  detail TEXT                    -- one line: posts per app, or the error
);
CREATE INDEX station_runs_started ON station_runs (started_at);

-- Post covers, copied small the first time a post is seen (the apps' own links expire).
-- With the optional R2 bucket the file lives there and `data` stays empty.
CREATE TABLE station_thumbs (
  provider TEXT NOT NULL,
  post_id TEXT NOT NULL,
  mime TEXT NOT NULL,            -- 'none' marks a cover that could not be kept
  data BLOB NOT NULL,
  fetched_at TEXT NOT NULL,
  PRIMARY KEY (provider, post_id)
);

-- A post's first two days, one row per pull, for the "first hours" lines in the hover
-- cards. Folded into the post's own record after two days, then deleted from here.
CREATE TABLE station_hours (
  provider TEXT NOT NULL,
  post_id TEXT NOT NULL,
  at TEXT NOT NULL,              -- ISO time of the pull
  views INTEGER,
  likes INTEGER,
  comments INTEGER,
  shares INTEGER,
  PRIMARY KEY (provider, post_id, at)
);
