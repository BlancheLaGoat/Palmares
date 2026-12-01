const test = require('node:test');
const assert = require('node:assert');
const { createCompletion } = require('../src/completion');

const flush = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
};

function setup(raPlaytime, steamPlaying = () => null) {
  const cache = { ra: {}, steam: {} };
  const calls = [];
  const refreshed = [];
  const completion = createCompletion({
    config: () => ({ raUser: 'x', steamId: 'S' }),
    steamPlaying,
    cache: () => cache,
    saveCache: () => {},
    library: () => ({ games: [] }),
    proofPayload: async () => {
      throw new Error('pas de preuve dans les tests');
    },
    notify: () => {},
    twitchAnnounce: () => false,
    onCompleted: () => {},
    onTimes: (id) => refreshed.push(id),
    raPlaytime: (id) => {
      calls.push(id);
      return raPlaytime(id);
    },
  });
  return { cache, calls, completion, refreshed };
}

test('checkGame records from summary', async () => {
  const { cache, calls, completion } = setup(async () => 9999);
  completion.afterSync(['ra']); // première synchro : base « déjà annoncés »
  completion.checkGame('ra', { gameId: 5, award: 'beaten-hardcore', playtime: 2040 });
  await flush();
  assert.equal(cache.raTimes[5].beaten, 2040);
  assert.deepEqual(calls, []);
});

test('sync fetches missing playtime', async () => {
  const { cache, calls, completion } = setup(async () => 7800);
  completion.afterSync(['ra']);
  cache.ra = { 5: { gameId: 5, award: 'mastered' } };
  completion.afterSync(['ra']);
  await flush();
  assert.equal(cache.raTimes[5].mastered, 7800);
  assert.deepEqual(calls, [5]);
});

test('baseline does not record', async () => {
  const { cache, calls, completion } = setup(async () => 7800);
  cache.ra = { 5: { gameId: 5, award: 'mastered', playtime: 7800 } };
  completion.afterSync(['ra']);
  await flush();
  assert.ok(!cache.raTimes || !cache.raTimes[5]);
  assert.deepEqual(calls, []);
});

test('consider survives raPlaytime failure', async () => {
  const { cache, completion } = setup(async () => {
    throw new Error('réseau indisponible');
  });
  completion.afterSync(['ra']);
  cache.ra = { 5: { gameId: 5, award: 'mastered' } };
  completion.afterSync(['ra']);
  await flush();
  assert.ok(!cache.raTimes || !cache.raTimes[5]);
});

// ---------- Steam : 100 % en attente du temps de jeu ----------

const perfect = { appid: 730, total: 2, unlocked: 2, playtime: 100 };

test('steam perfect waits for the end of the session', async () => {
  const { cache, completion } = setup(async () => null);
  completion.afterSync(['steam']);
  completion.checkGame('steam', perfect);
  await flush();
  assert.ok(cache.steamPending[730]);
  assert.ok(!cache.steamTimes || !cache.steamTimes[730]);
  assert.deepEqual(completion.steamPending(), [730]);
});

test('settleSteam records the playtime once', () => {
  const { cache, completion } = setup(async () => null);
  completion.afterSync(['steam']);
  completion.checkGame('steam', perfect);
  assert.equal(completion.settleSteam(730, 1080), true);
  assert.equal(cache.steamTimes[730].perfect, 64800);
  assert.deepEqual(completion.steamPending(), []);
  assert.equal(completion.settleSteam(730, 2000), false);
  assert.equal(cache.steamTimes[730].perfect, 64800);
});

test('sync settles pending games not being played', () => {
  let playing = 730;
  const { cache, completion } = setup(async () => null, () => playing);
  completion.afterSync(['steam']);
  completion.checkGame('steam', perfect);
  cache.steam = { 730: { ...perfect, playtime: 1080 } };
  completion.afterSync(['steam']); // toujours en jeu : on attend
  assert.deepEqual(completion.steamPending(), [730]);
  playing = null;
  completion.afterSync(['steam']);
  assert.equal(cache.steamTimes[730].perfect, 64800);
  assert.deepEqual(completion.steamPending(), []);
});

test('steam baseline does not wait', () => {
  const { cache, completion } = setup(async () => null);
  cache.steam = { 730: { ...perfect } };
  completion.afterSync(['steam']);
  assert.deepEqual(completion.steamPending(), []);
  assert.ok(!cache.steamTimes);
});

test('onTimes appelé quand le temps RA est figé', async () => {
  const { completion, refreshed } = setup(async () => 9999);
  completion.afterSync(['ra']);
  completion.checkGame('ra', { gameId: 7, award: 'mastered', playtime: 600 });
  await flush();
  assert.deepEqual(refreshed, ['ra:7']);
  completion.checkGame('ra', { gameId: 7, award: 'mastered', playtime: 600 });
  await flush();
  assert.deepEqual(refreshed, ['ra:7']);
});
