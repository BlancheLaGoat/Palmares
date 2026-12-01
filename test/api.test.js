const test = require('node:test');
const assert = require('node:assert');
const { parseMedians } = require('../src/api');

test('parseMedians maps RA progression fields', () => {
  const m = parseMedians({
    MedianTimeToBeat: 3904,
    TimesUsedInBeatMedian: 51,
    MedianTimeToBeatHardcore: 4115,
    TimesUsedInHardcoreBeatMedian: 569,
    MedianTimeToComplete: 4526,
    TimesUsedInCompletionMedian: 34,
    MedianTimeToMaster: 5101,
    TimesUsedInMasteryMedian: 519,
  });
  assert.deepEqual(m, {
    beaten: { median: 3904, count: 51 },
    beatenHc: { median: 4115, count: 569 },
    completed: { median: 4526, count: 34 },
    mastered: { median: 5101, count: 519 },
  });
});

test('parseMedians tolerates missing values', () => {
  const m = parseMedians({ MedianTimeToMaster: null });
  assert.deepEqual(m.mastered, { median: 0, count: 0 });
  assert.deepEqual(parseMedians(null).beaten, { median: 0, count: 0 });
});

// ---------- Appels RA simulés ----------

const api = require('../src/api');
function fakeFetch(routes) {
  const real = global.fetch;
  global.fetch = async (url) => {
    const hit = Object.keys(routes).find((k) => url.includes(k));
    if (!hit) throw new Error('URL inattendue : ' + url);
    return { ok: true, status: 200, json: async () => routes[hit], text: async () => JSON.stringify(routes[hit]) };
  };
  return () => (global.fetch = real);
}

test('syncRA reads the game detail when RA reports 0 achievements', async () => {
  const restore = fakeFetch({
    API_GetUserCompletionProgress: {
      Total: 1,
      Results: [{ GameID: 6869, Title: 'Solitaire', ConsoleName: 'NES', MaxPossible: 0, NumAwarded: 0, NumAwardedHardcore: 0, MostRecentAwardedDate: '2026-11-29T13:22:21+00:00', HighestAwardKind: 'beaten-hardcore' }],
    },
    API_GetGameInfoAndUserProgress: {
      Title: 'Solitaire', ConsoleName: 'NES', NumAchievements: 2, NumAwardedToUser: 2, NumAwardedToUserHardcore: 2, HighestAwardKind: 'beaten-hardcore', UserTotalPlaytime: 2075,
      Achievements: { 1: { ID: 1, DisplayOrder: 1, Points: 5, BadgeName: 'a', DateEarnedHardcore: '2026-11-29 13:00:00' }, 2: { ID: 2, DisplayOrder: 2, Points: 5, BadgeName: 'b', DateEarnedHardcore: '2026-11-29 13:22:21' } },
    },
  });
  try {
    const out = await api.syncRA({ raUser: 'x', raKey: 'k' });
    assert.equal(out[6869].total, 2);
    assert.equal(out[6869].unlocked, 2);
    assert.equal(out[6869].award, 'mastered');
  } finally {
    restore();
  }
});

test('raProfile avatar URL changes on each read (RA caches it for 31 days)', async () => {
  const restore = fakeFetch({ API_GetUserProfile: { User: 'Blanche', UserPic: '/UserPic/Blanche.png' } });
  try {
    const p = await api.raProfile({ raUser: 'Blanche', raKey: 'k' });
    assert.match(p.avatar, /^https:\/\/media\.retroachievements\.org\/UserPic\/Blanche\.png\?v=\d+$/);
  } finally {
    restore();
  }
});

test('raPlaying : en jeu si la présence date de moins de 3 min, avec l heure du dernier envoi', () => {
  const { raPlaying } = require('../src/api');
  const now = Date.parse('2026-12-01T09:26:00Z');
  assert.deepStrictEqual(raPlaying({ Status: 'Offline', LastGameID: 38665, RichPresenceMsgDate: '2026-12-01 09:24:03' }, now), { gameId: 38665, ping: Date.parse('2026-12-01T09:24:03Z') });
  assert.strictEqual(raPlaying({ Status: 'Offline', LastGameID: 38665, RichPresenceMsgDate: '2026-12-01 09:22:59' }, now), null);
  assert.strictEqual(raPlaying({ Status: 'Online', LastGameID: 38665, RichPresenceMsgDate: '2026-12-01 09:10:00' }, now), null);
  assert.deepStrictEqual(raPlaying({ Status: 'Online', LastGameID: 7 }, now), { gameId: 7, ping: null });
  assert.strictEqual(raPlaying({ Status: 'Online', LastGameID: 0, RichPresenceMsgDate: '2026-12-01 09:25:00' }, now), null);
});
