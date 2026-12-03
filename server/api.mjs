const maxBytes = 512 * 1024;
const bank = 'bank';

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

function validTitle(title) {
  return typeof title === 'string' && title.trim() === title && title.length > 0 && title.length <= 70;
}

function validChipSetting(amount) {
  return amount == null || (Number.isSafeInteger(amount) && amount > 0);
}

function validGame(game) {
  if (!game || game.version !== 2 || !validTitle(game.title) || typeof game.ended !== 'boolean' ||
      !validChipSetting(game.defaultBuyIn) || !validChipSetting(game.chipsPerRupee) ||
      !Array.isArray(game.players) || !Array.isArray(game.entries)) return false;

  const balances = new Map([[bank, 0]]);
  for (const player of game.players) {
    if (!player || typeof player.id !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(player.id) ||
        balances.has(player.id) || typeof player.name !== 'string' || !player.name.trim() ||
        player.name.length > 40 || typeof player.active !== 'boolean') return false;
    balances.set(player.id, 0);
  }
  const move = payment => {
    if (!payment || payment.from === payment.to || !balances.has(payment.from) || !balances.has(payment.to) ||
        !Number.isSafeInteger(payment.amount) || payment.amount <= 0) return false;
    const from = balances.get(payment.from) + payment.amount;
    const to = balances.get(payment.to) - payment.amount;
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) return false;
    balances.set(payment.from, from);
    balances.set(payment.to, to);
    return true;
  };

  return game.entries.every(entry => {
    if (!entry || typeof entry.createdAt !== 'string' || !Number.isFinite(Date.parse(entry.createdAt))) return false;
    if (entry.kind === 'transfer') return move(entry);
    return entry.kind === 'settlement' && balances.has(entry.playerId) && entry.playerId !== bank &&
      typeof entry.wasActive === 'boolean' && Array.isArray(entry.payments) &&
      entry.payments.every(payment => payment && (payment.from === entry.playerId || payment.to === entry.playerId) && move(payment)) &&
      balances.get(entry.playerId) === 0;
  });
}

async function authorized(request, code) {
  const value = request.headers.get('Authorization');
  if (!code || !value?.startsWith('Bearer ') || value.length > 256) return false;
  const hash = text => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(buffer => new Uint8Array(buffer));
  const [provided, expected] = await Promise.all([hash(value.slice(7)), hash(code)]);
  return provided.reduce((difference, byte, index) => difference | (byte ^ expected[index]), 0) === 0;
}

async function readBody(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let bytes = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(await new Blob(chunks).text());
  } catch {
    return null;
  }
}

async function getGames(db, id) {
  const { results } = await db.prepare(`
    SELECT id, title, revision, created_at, json_extract(state, '$.ended') AS ended,
      CASE WHEN id = COALESCE(?, (
        SELECT id FROM games ORDER BY json_extract(state, '$.ended'), id DESC LIMIT 1
      )) THEN state END AS state
    FROM games ORDER BY id DESC
  `).bind(id).all();
  const selected = results.find(row => row.state !== null);
  if (!selected) return json({ error: 'Game unavailable.' }, 404);
  return json({
    game: { id: selected.id, revision: selected.revision, state: JSON.parse(selected.state) },
    games: results.map(({ id, title, created_at, ended }) => ({ id, title, createdAt: created_at, ended: Boolean(ended) })),
  });
}

async function createGame(db, state, creationKey) {
  const { results } = await db.prepare(`
    INSERT INTO games (title, created_at, state, creation_key)
    VALUES (?, ?, json_patch(COALESCE((
      SELECT json_object(
        'defaultBuyIn', json_extract(state, '$.defaultBuyIn'),
        'chipsPerRupee', json_extract(state, '$.chipsPerRupee')
      ) FROM games ORDER BY id DESC LIMIT 1
    ), '{}'), ?), ?)
    ON CONFLICT (creation_key) DO NOTHING
    RETURNING id, revision, state
  `).bind(state.title, new Date().toISOString(), JSON.stringify(state), creationKey).all();
  const row = results[0] ?? (await db.prepare('SELECT id, revision, state FROM games WHERE creation_key = ?')
    .bind(creationKey).all()).results[0];
  return json({ ...row, state: JSON.parse(row.state) }, results.length ? 201 : 200);
}

export async function api(request, env) {
  const url = new URL(request.url);
  if (!env.DB) return json({ error: 'Game storage is unavailable.' }, 503);
  if (url.pathname === '/api/edit' && request.method === 'GET') {
    return await authorized(request, env.TABLEMATE_EDIT_CODE) ? json({ ok: true }) : json({ error: 'Edit code required.' }, 401);
  }
  if (url.pathname !== '/api/games') return json({ error: 'Page unavailable.' }, 404);
  if (request.method === 'GET') {
    const id = url.searchParams.get('id');
    if (id !== null && (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))) {
      return json({ error: 'Invalid game.' }, 400);
    }
    return getGames(env.DB, id === null ? null : Number(id));
  }
  if (request.method !== 'PUT' && request.method !== 'POST') return json({ error: 'Method unavailable.' }, 405);
  if (!await authorized(request, env.TABLEMATE_EDIT_CODE)) return json({ error: 'Edit code required.' }, 401);

  const body = await readBody(request);
  if (!body || !validGame(body.state)) {
    return json({ error: 'The game is invalid or too large.' }, 400);
  }

  if (request.method === 'POST') {
    if (typeof body.creationKey !== 'string' || !/^[a-zA-Z0-9-]{16,64}$/.test(body.creationKey)) {
      return json({ error: 'Invalid game creation request.' }, 400);
    }
    return createGame(env.DB, body.state, body.creationKey);
  }

  const { id, revision, state } = body;
  if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(revision) || revision < 0) {
    return json({ error: 'Invalid game revision.' }, 400);
  }
  const { results } = await env.DB.prepare(`
    UPDATE games SET state = ?, title = ?, revision = revision + 1
    WHERE id = ? AND revision = ?
    RETURNING id, revision
  `).bind(JSON.stringify(state), state.title, id, revision).all();
  if (!results.length) return json({ error: 'This game changed. Review the latest table and try again.' }, 409);
  return json(results[0]);
}
