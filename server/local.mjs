import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { api } from './api.mjs';
import { assets } from './assets.mjs';

const root = new URL('../', import.meta.url);
const host = process.env.TABLEMATE_HOST || '127.0.0.1';
const port = Number(process.env.PORT || 8765);
const code = process.env.TABLEMATE_EDIT_CODE;
if (!code) throw new Error('Set TABLEMATE_EDIT_CODE before starting Tablemate.');
const directory = resolve(process.env.TABLEMATE_DATA_DIR || '.tablemate');
mkdirSync(directory, { recursive: true });
const database = new DatabaseSync(resolve(directory, 'games.sqlite'));
database.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
if (!database.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'games'").get()) {
  database.exec('BEGIN IMMEDIATE');
  try {
    database.exec(readFileSync(new URL('drizzle/0000_games.sql', root), 'utf8'));
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}
const DB = {
  prepare(sql) {
    const statement = database.prepare(sql);
    return { bind: (...values) => ({ all: () => ({ results: statement.all(...values) }) }) };
  },
};

createServer(async (incoming, outgoing) => {
  try {
    const url = new URL(incoming.url, 'http://localhost:' + port);
    const method = incoming.method;
    if (url.pathname.startsWith('/api/')) {
      const request = new Request(url, {
        method, headers: incoming.headers,
        ...(['GET', 'HEAD'].includes(method) ? {} : { body: Readable.toWeb(incoming), duplex: 'half' }),
      });
      const response = await api(request, { DB, TABLEMATE_EDIT_CODE: code });
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    const asset = Object.hasOwn(assets, url.pathname) ? assets[url.pathname] : null;
    if (!asset || !['GET', 'HEAD'].includes(method)) {
      outgoing.writeHead(404).end('Not found');
      return;
    }
    outgoing.writeHead(200, {
      'Content-Type': asset[1] + '; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    });
    outgoing.end(method === 'HEAD' ? undefined : readFileSync(new URL(asset[0], root)));
  } catch (error) {
    console.error(error);
    outgoing.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      .end(JSON.stringify({ error: 'Game storage is temporarily unavailable.' }));
  }
}).listen(port, host, () => console.log(`Tablemate listening at http://${host}:${port}`));
