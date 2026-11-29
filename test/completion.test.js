const test = require('node:test');
const assert = require('node:assert');
const { createCompletion } = require('../src/completion');

const flush = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
};

function setup(raPlaytime) {
  const cache = { ra: {} };
  const calls = [];
  const completion = createCompletion({
    config: () => ({ raUser: 'x' }),
    cache: () => cache,
    saveCache: () => {},
    library: () => ({ games: [] }),
    proofPayload: async () => {
      throw new Error('pas de preuve dans les tests');
    },
    notify: () => {},
    twitchAnnounce: () => false,
    onCompleted: () => {},
    raPlaytime: (id) => {
      calls.push(id);
      return raPlaytime(id);
    },
  });
  return { cache, calls, completion };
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
