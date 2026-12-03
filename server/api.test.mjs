import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { api } from './api.mjs';
import { migrate } from './migrations.mjs';

test('multiple live games are independent and past ledgers remain editable', async () => {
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
    migrate(db);
    const first = await (await visit()).json();
    const state = {
      ...first.game.state,
      defaultBuyIn: 50000,
      chipsPerRupee: 2500,
      players: [{ id: 'alex', name: 'Alex', active: true }],
      entries: [{ kind: 'transfer', from: 'bank', to: 'alex', amount: 2500, createdAt: '2026-12-03T12:00:00Z' }],
    };
    const update = { id: first.game.id, revision: first.game.revision, state };
    assert.equal((await visit('/api/games', 'PUT', update, 'wrong')).status, 401);
    for (const invalid of [0, -1, 10.2, '2500']) {
      assert.equal((await edit('PUT', { ...update, state: { ...state, chipsPerRupee: invalid } })).status, 400);
    }
    const [one, two] = await Promise.all([edit('PUT', update), edit('PUT', update)]);
    assert.deepEqual([one.status, two.status].sort(), [200, 409]);

    const shared = await (await visit()).json();
    assert.deepEqual(shared.game.state, state);
    const next = { ...first.game.state, title: 'Second table' };
    const create = { creationKey: 'creation-request-2', state: next };
    const [created, duplicate, other] = await Promise.all([
      edit('POST', create),
      edit('POST', create),
      edit('POST', { creationKey: 'creation-request-3', state: { ...next, title: 'Third table' } }),
    ]);
    const second = await created.json();
    const third = await other.json();
    assert.equal((await duplicate.json()).id, second.id);
    assert.notEqual(third.id, second.id);
    assert.deepEqual([created.status, duplicate.status].sort(), [200, 201]);
    const inherited = { ...next, defaultBuyIn: state.defaultBuyIn, chipsPerRupee: state.chipsPerRupee };
    assert.deepEqual(second.state, inherited);
    assert.equal(third.state.chipsPerRupee, state.chipsPerRupee);

    const firstAfterCreation = await (await visit('/api/games?id=' + first.game.id)).json();
    assert.equal(firstAfterCreation.games.filter(game => !game.ended).length, 3);
    assert.deepEqual(firstAfterCreation.game.state, state);
    const ended = { ...state, ended: true };
    const target = { id: first.game.id, revision: shared.game.revision, state: ended };
    const end = await edit('PUT', target);
    assert.equal(end.status, 200);
    const revision = (await end.json()).revision;
    const revised = { ...ended, title: 'Edited past table',
      entries: [...ended.entries, { ...ended.entries[0], amount: 750 }] };
    assert.equal((await edit('PUT', { ...target, revision, state: revised })).status, 200);
    assert.equal((await edit('PUT', target)).status, 409);

    db.close();
    db = new DatabaseSync(path);
    migrate(db);
    const live = await (await visit()).json();
    assert.equal(live.games.filter(game => !game.ended).length, 2);
    assert.equal(live.games.find(game => game.id === first.game.id).ended, true);
    assert.notEqual(live.game.id, first.game.id);
    const archived = await (await visit('/api/games?id=' + first.game.id)).json();
    assert.deepEqual(archived.game.state, revised);
    assert.deepEqual((await (await visit('/api/games?id=' + second.id)).json()).game.state, inherited);
    assert.equal((await visit('/api/games?id=999')).status, 404);

    const current = live.game;
    const changedSettings = { ...current.state, defaultBuyIn: 60000, chipsPerRupee: null };
    assert.equal((await edit('PUT', { id: current.id, revision: current.revision, state: changedSettings })).status, 200);
    const later = await (await edit('POST', { creationKey: 'creation-request-4', state: next })).json();
    assert.equal(later.state.defaultBuyIn, 60000);
    assert.equal(later.state.chipsPerRupee, null);
    assert.equal((await (await visit('/api/games?id=' + first.game.id)).json()).game.state.chipsPerRupee, 2500);
  } finally {
    db.close();
    unlinkSync(path);
    rmdirSync(directory);
  }
});

test('upgrading preserves old ledgers and puts previously archived games under Past games', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(readFileSync(new URL('../drizzle/0000_games.sql', import.meta.url), 'utf8'));
    const original = db.prepare('SELECT state FROM games WHERE id = 1').get().state;
    db.prepare('INSERT INTO games (title, created_at, state) VALUES (?, ?, ?)')
      .run('Latest live table', '2026-12-03T12:00:00Z', original);
    migrate(db);
    const rows = db.prepare('SELECT revision, state FROM games ORDER BY id').all();
    assert.deepEqual(JSON.parse(rows[0].state), { ...JSON.parse(original), ended: true });
    assert.equal(rows[0].revision, 1);
    assert.deepEqual(JSON.parse(rows[1].state), JSON.parse(original));
  } finally {
    db.close();
  }
});

test('default names use the India date and each daypart boundary', () => {
  const source = readFileSync(new URL('../ledger.js', import.meta.url), 'utf8');
  const { defaultTitle } = runInNewContext(source + '\nLedger');
  for (const [utc, name] of [
    ['2026-12-03T18:29:00Z', '3 Dec 2026 Late Night'],
    ['2026-12-03T18:30:00Z', '4 Dec 2026 Late Night'],
    ['2026-12-03T23:30:00Z', '4 Dec 2026 Morning'],
    ['2026-12-04T06:30:00Z', '4 Dec 2026 Afternoon'],
    ['2026-12-04T11:30:00Z', '4 Dec 2026 Evening'],
    ['2026-12-04T16:30:00Z', '4 Dec 2026 Late Night'],
  ]) {
    assert.equal(defaultTitle(new Date(utc)), name);
  }
});

test('buy-in defaults use ungrouped chip values and rupee estimates round to paise', () => {
  const source = readFileSync(new URL('../ledger.js', import.meta.url), 'utf8');
  const { inputAmount, formatRupees, parseAmount } = runInNewContext(source + '\nLedger');
  assert.equal(inputAmount(null), '');
  assert.equal(inputAmount(250000), '2500');
  assert.equal(inputAmount(25050), '250.5');
  assert.equal(parseAmount(inputAmount(25001)), 25001);
  assert.equal(formatRupees(-50000, 2500), '₹20.00');
  assert.equal(formatRupees(201, 200), '₹1.01');
  assert.equal(formatRupees(0, 2500), '₹0.00');
});

test('player carryover includes settled players and deduplicates rejoined names', () => {
  const source = readFileSync(new URL('../ledger.js', import.meta.url), 'utf8');
  const { carryPlayerNames, empty } = runInNewContext(source + '\nLedger');
  const players = [
    { id: '1', name: 'Alex', active: false },
    { id: '2', name: 'alex', active: true },
    { id: '3', name: 'Sam', active: true },
  ];
  assert.deepEqual([...carryPlayerNames(players)], ['Alex', 'Sam']);
  assert.deepEqual([...empty().entries], []);
});
