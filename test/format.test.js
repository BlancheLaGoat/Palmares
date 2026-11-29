const test = require('node:test');
const assert = require('node:assert');
const { fmtDuration, timeText } = require('../src/renderer/format');

test('fmtDuration', () => {
  assert.equal(fmtDuration(0), '');
  assert.equal(fmtDuration(null), '');
  assert.equal(fmtDuration(20), '1 min');
  assert.equal(fmtDuration(2040), '34 min');
  assert.equal(fmtDuration(3599), '1 h');
  assert.equal(fmtDuration(7500), '2 h 05');
  assert.equal(fmtDuration(7800), '2 h 10');
  assert.equal(fmtDuration(10800), '3 h');
});

test('timeText without medians', () => {
  assert.equal(timeText('beaten', { beaten: 2040 }), 'Battu en 34 min');
  assert.equal(timeText('completed', { completed: 0 }), '');
  assert.equal(timeText('perfect', { perfect: 64800 }), '100 % en 18 h');
  assert.equal(timeText('mastered', undefined), '');
});

const medians = {
  beaten: { median: 3904, count: 51 },
  beatenHc: { median: 4115, count: 569 },
  completed: { median: 4526, count: 4 },
  mastered: { median: 5101, count: 519 },
};

test('timeText with medians', () => {
  assert.equal(timeText('mastered', { mastered: 2100 }, medians), 'Maîtrisé en 35 min (médiane : 1 h 25)');
  assert.equal(timeText('beaten', { beaten: 2040, beatenHc: true }, medians), 'Battu en 34 min (médiane : 1 h 09)');
  assert.equal(timeText('beaten', { beaten: 2040 }, medians), 'Battu en 34 min (médiane : 1 h 05)');
  // moins de 5 joueurs : pas de médiane
  assert.equal(timeText('completed', { completed: 2040 }, medians), 'Complété en 34 min');
  assert.equal(timeText('mastered', { mastered: 2100 }, null), 'Maîtrisé en 35 min');
  assert.equal(timeText('mastered', {}, medians), '');
});

const { awardMedianText } = require('../src/renderer/format');

test('awardMedianText for a finished game without frozen time', () => {
  assert.equal(awardMedianText('mastered', medians), 'médiane pour maîtriser : 1 h 25');
  assert.equal(awardMedianText('beaten-hardcore', medians), 'médiane pour battre : 1 h 09');
  assert.equal(awardMedianText('beaten-softcore', medians), 'médiane pour battre : 1 h 05');
  assert.equal(awardMedianText('completed', medians), ''); // moins de 5 joueurs
  assert.equal(awardMedianText('perfect', medians), '');
  assert.equal(awardMedianText('mastered', null), '');
});


const { timeRows, summaryTime } = require('../src/renderer/format');

test('timeRows RA hardcore, old game: total playtime on the reached level', () => {
  const g = { source: 'ra', award: 'mastered', unlocked: 4, unlockedHc: 4, times: null };
  assert.deepEqual(timeRows(g, { playtime: 2075, medians }), [
    { label: 'Battre', you: null, approx: false, median: 4115 },
    { label: 'Maîtriser', you: 2075, approx: true, median: 5101 },
  ]);
});

test('timeRows RA with frozen times, softcore only', () => {
  const g = { source: 'ra', award: 'completed', unlocked: 4, unlockedHc: 0, times: { beaten: 1000, completed: 2040 } };
  assert.deepEqual(timeRows(g, { playtime: 9999, medians }), [
    { label: 'Battre', you: 1000, approx: false, median: 3904 },
    { label: 'Compléter', you: 2040, approx: false, median: null }, // 4 joueurs seulement
  ]);
});

test('timeRows Steam', () => {
  const g = { source: 'steam', award: 'perfect', playtime: 21270, times: null };
  assert.deepEqual(timeRows(g, null), [{ label: '100 %', you: 21270 * 60, approx: true, median: null }]);
  assert.deepEqual(timeRows({ ...g, award: null }, null), [{ label: '100 %', you: null, approx: false, median: null }]);
  assert.deepEqual(timeRows({ ...g, times: { perfect: 64800 } }, null), [{ label: '100 %', you: 64800, approx: false, median: null }]);
});

test('summaryTime for the Temps tab', () => {
  assert.deepEqual(summaryTime({ source: 'ra', award: 'mastered', times: null }, 2075, medians), { you: 2075, approx: true, median: 5101 });
  assert.deepEqual(summaryTime({ source: 'ra', award: 'beaten-hardcore', times: { beaten: 2040, beatenHc: true } }, 9999, medians), { you: 2040, approx: false, median: 4115 });
  assert.deepEqual(summaryTime({ source: 'steam', award: 'perfect', times: { perfect: 64800 } }, 99, null), { you: 64800, approx: false, median: null });
});

const { fmtClock, clockSeconds } = require('../src/renderer/format');

test('fmtClock like LiveSplit', () => {
  assert.equal(fmtClock(0), '0:00:00');
  assert.equal(fmtClock(65), '0:01:05');
  assert.equal(fmtClock(1019647), '283:14:07');
  assert.equal(fmtClock(-5), '0:00:00');
});

test('clockSeconds counts from the session start only while running', () => {
  const now = 1_000_000_000;
  assert.equal(clockSeconds({ base: 100, startedAt: now - 30_500, running: true }, now), 130);
  assert.equal(clockSeconds({ base: 100, startedAt: now - 30_000, running: false }, now), 100);
  assert.equal(clockSeconds(null, now), null);
});
