import { readFileSync } from 'node:fs';

const directory = new URL('../drizzle/', import.meta.url);
const journal = JSON.parse(readFileSync(new URL('meta/_journal.json', directory), 'utf8'));

export function migrate(database) {
  database.exec('BEGIN IMMEDIATE');
  try {
    database.exec('CREATE TABLE IF NOT EXISTS tablemate_migrations (tag TEXT PRIMARY KEY)');
    const applied = database.prepare('SELECT 1 FROM tablemate_migrations WHERE tag = ?');
    const record = database.prepare('INSERT INTO tablemate_migrations (tag) VALUES (?)');
    for (const { tag } of journal.entries) {
      if (applied.get(tag)) continue;
      database.exec(readFileSync(new URL(tag + '.sql', directory), 'utf8'));
      record.run(tag);
    }
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}
