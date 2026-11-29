const test = require('node:test');
const assert = require('node:assert');
const { buildMessage } = require('../src/discord');

const payload = (game = {}, data = {}) => ({
  game: { source: 'ra', title: 'Solitaire', platform: 'NES', award: 'mastered', unlocked: 4, total: 4, ...game },
  data: { url: 'u', achievements: [], ...data },
});
const desc = (p) => buildMessage(p, { name: 'B' }).embeds[0].description;

test('buildMessage shows the announced level time', () => {
  const d = desc(payload({ raTimes: { beaten: 2040, mastered: 7800 } }));
  assert.match(d, /maîtrisé en 2 h 10/);
  assert.doesNotMatch(d, /battu en/);
});

test('buildMessage falls back to total playtime', () => {
  assert.match(desc(payload({}, { playtime: 43200 })), /12 h de jeu/);
});

test('buildMessage without any time', () => {
  const d = desc(payload());
  assert.doesNotMatch(d, / en \d/);
  assert.doesNotMatch(d, /de jeu/);
});
