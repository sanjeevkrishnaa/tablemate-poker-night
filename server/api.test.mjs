import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { api } from './api.mjs';

test('devices share the live table and previous games survive a restart', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'tablemate-test-'));
  const path = join(directory, 'games.sqlite');
  let db = new DatabaseSync(path);
  const env = {
    DB: {
      prepare: sql => ({ bind: (...values) => ({ all: () => ({ results: db.prepare(sql).all(...values) }) }) }),
    },
    TABLEMATE_EDIT_CODE: 'test-only-edit-code',
  };
  const visit = (url = '/api/games', method = 'GET', body, code) => api(new Request('https://tablemate.test' + url, {
    method, body: body && JSON.stringify(body),
    headers: code ? { Authorization: 'Bearer ' + code } : {},
  }), env);
  const edit = (method, body) => visit('/api/games', method, body, env.TABLEMATE_EDIT_CODE);

  try {
    db.exec(readFileSync(new URL('../drizzle/0000_games.sql', import.meta.url), 'utf8'));
    const first = await (await visit()).json();
    const state = {
      ...first.game.state,
      players: [{ id: 'alex', name: 'Alex', active: true }],
      entries: [{ kind: 'transfer', from: 'bank', to: 'alex', amount: 2500, createdAt: '2026-12-03T12:00:00Z' }],
    };
    const update = { id: first.game.id, revision: first.game.revision, state };
    assert.equal((await visit('/api/games', 'PUT', update, 'wrong')).status, 401);
    const [one, two] = await Promise.all([edit('PUT', update), edit('PUT', update)]);
    assert.deepEqual([one.status, two.status].sort(), [200, 409]);

    const shared = await (await visit()).json();
    assert.deepEqual(shared.game.state, state);
    const next = { ...first.game.state, title: 'Second table' };
    const create = { id: shared.activeId, revision: shared.activeRevision, state: next };
    const [created, conflict] = await Promise.all([edit('POST', create), edit('POST', create)]);
    assert.deepEqual([created.status, conflict.status].sort(), [200, 409]);
    assert.equal((await edit('PUT', { ...update, revision: shared.game.revision })).status, 409);

    db.close();
    db = new DatabaseSync(path);
    const live = await (await visit()).json();
    assert.deepEqual(live.game.state, next);
    assert.equal(live.games.length, 2);
    const archived = await (await visit('/api/games?id=' + first.game.id)).json();
    assert.notEqual(archived.activeId, archived.game.id);
    assert.deepEqual(archived.game.state, state);
    assert.equal((await visit('/api/games?id=999')).status, 404);
  } finally {
    db.close();
    unlinkSync(path);
    rmdirSync(directory);
  }
});
