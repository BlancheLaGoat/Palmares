const test = require('node:test');
const assert = require('node:assert');
const { buildMessage } = require('../src/discord');

const payload = (game = {}, data = {}) => ({
  game: { source: 'ra', title: 'Solitaire', platform: 'NES', award: 'mastered', unlocked: 4, total: 4, ...game },
  data: { url: 'u', achievements: [], ...data },
});
const desc = (p) => buildMessage(p, { name: 'B' }).embeds[0].description;

test('buildMessage shows the announced level time', () => {
  const d = desc(payload({ times: { beaten: 2040, mastered: 7800 } }));
  assert.match(d, /maîtrisé en 2 h 10/);
  assert.doesNotMatch(d, /battu en/);
});

test('buildMessage adds the RA median', () => {
  const medians = { mastered: { median: 5101, count: 519 } };
  assert.match(desc(payload({ times: { mastered: 2100 } }, { medians })), /maîtrisé en 35 min \(médiane : 1 h 25\)/);
});

test('buildMessage falls back to total playtime', () => {
  assert.match(desc(payload({}, { playtime: 43200 })), /12 h de jeu/);
});

test('buildMessage without any time', () => {
  const d = desc(payload());
  assert.doesNotMatch(d, / en \d/);
  assert.doesNotMatch(d, /de jeu/);
});

test('buildMessage Steam 100 % time', () => {
  const steam = { source: 'steam', platform: 'Steam', award: 'perfect', playtime: 2000 };
  assert.match(desc(payload({ ...steam, times: { perfect: 64800 } })), /100 % en 18 h/);
  const d = desc(payload(steam));
  assert.match(d, /33 h de jeu/);
  assert.doesNotMatch(d, /100 % en/);
});

test('buildMessage old game: total playtime and median of the level', () => {
  const medians = { mastered: { median: 5101, count: 519 } };
  assert.match(desc(payload({}, { playtime: 2075, medians })), /35 min de jeu · médiane pour maîtriser : 1 h 25/);
});
