-- D1 schema for the reports worker (worker.js). Run once in the D1 console, or:
--   npx wrangler d1 execute hamaynq --remote --file=worker/schema.sql
CREATE TABLE IF NOT EXISTS reports (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,   -- shown as Ա-0001
  created      TEXT NOT NULL,                       -- ISO time, UTC
  place        TEXT NOT NULL,                       -- settlement
  cat          TEXT,                                -- area (the municipality's list)
  addr         TEXT,                                -- address or landmark of the problem
  text         TEXT NOT NULL,                       -- as the resident wrote it
  pub_text     TEXT,                                -- shortened or cleaned text for the register, if the NGO edits it
  name         TEXT,                                -- never published; deleted 12 months after closing
  contact      TEXT,                                -- never published; deleted 12 months after closing
  urgent       INTEGER NOT NULL DEFAULT 0,          -- emergency: 24 hours to answer
  status       TEXT NOT NULL DEFAULT 'new',         -- new, forwarded, accepted, other, answered, resolved, duplicate
  status_at    TEXT NOT NULL,
  forwarded_at TEXT,                                -- when the NGO sent it to the municipality; deadlines count from here
  ack_due      TEXT,
  answer_due   TEXT,
  note         TEXT,                                -- public note, e.g. a summary of the municipality's answer
  public       INTEGER NOT NULL DEFAULT 0           -- 0 waiting for the NGO's check, 1 text published, -1 hidden (spam)
);
CREATE INDEX IF NOT EXISTS reports_place ON reports (place, id);

CREATE TABLE IF NOT EXISTS events (                 -- every change, who made it and when
  id INTEGER PRIMARY KEY AUTOINCREMENT, report_id INTEGER NOT NULL, at TEXT NOT NULL, what TEXT NOT NULL, who TEXT
);
CREATE TABLE IF NOT EXISTS admin_msgs (             -- the NGO's Telegram messages per report, kept in step with its status
  report_id INTEGER NOT NULL, chat_id TEXT NOT NULL, message_id INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS hits (                   -- rate limit: a keyed hash of the address, never the address itself
  ip_hash TEXT NOT NULL, at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS hits_ip ON hits (ip_hash, at);

CREATE TABLE IF NOT EXISTS subs (                   -- residents' subscriptions: Telegram chat or e-mail, per settlement ('*' = all)
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, address TEXT NOT NULL, place TEXT NOT NULL,
  created TEXT NOT NULL, confirmed INTEGER NOT NULL DEFAULT 0, token TEXT,
  UNIQUE (kind, address, place)
);
CREATE TABLE IF NOT EXISTS news (                   -- items seen in hamaynq.am/data/news.json, sent once
  url TEXT PRIMARY KEY, kind TEXT, label TEXT, date TEXT, title TEXT, places TEXT, seen TEXT, batch TEXT
);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);

CREATE TABLE IF NOT EXISTS people (                 -- residents registered for news; never published, deleted on /stop
  id INTEGER PRIMARY KEY AUTOINCREMENT, created TEXT NOT NULL, first_name TEXT NOT NULL, last_name TEXT NOT NULL,
  phone TEXT NOT NULL, email TEXT, places TEXT NOT NULL,  -- JSON list of settlements ('*' = all)
  token TEXT UNIQUE,                                -- one-time code for the Telegram link, cleared once used
  chat_id TEXT, activated TEXT                      -- set when the person opens the bot with that code
);
CREATE INDEX IF NOT EXISTS people_chat ON people (chat_id);
