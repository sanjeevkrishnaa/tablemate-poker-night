ALTER TABLE games ADD COLUMN creation_key TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX games_creation_key ON games (creation_key);
--> statement-breakpoint
UPDATE games
SET state = json_set(state, '$.ended', json('true')), revision = revision + 1
WHERE id < (SELECT MAX(id) FROM games) AND json_extract(state, '$.ended') = 0;
