CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  revision INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL,
  state TEXT NOT NULL
);
--> statement-breakpoint
INSERT OR IGNORE INTO games (id, title, created_at, state)
VALUES (1, 'Tonight’s game', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
  '{"version":2,"title":"Tonight’s game","ended":false,"players":[],"entries":[]}');
