const test = require('node:test');
const assert = require('node:assert');
const { fmtDuration, timeText, timesText } = require('../src/renderer/format');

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

test('timesText', () => {
  assert.deepEqual(timesText(undefined), []);
  assert.deepEqual(timesText({ mastered: 7800, beaten: 2040 }), ['Battu en 34 min', 'Maîtrisé en 2 h 10']);
  assert.deepEqual(timesText({ completed: 0 }), []);
  assert.deepEqual(timesText({ perfect: 64800 }), ['100 % en 18 h']);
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

const { awardMedianText, goalMediansText } = require('../src/renderer/format');

test('awardMedianText for a finished game without frozen time', () => {
  assert.equal(awardMedianText('mastered', medians), 'médiane pour maîtriser : 1 h 25');
  assert.equal(awardMedianText('beaten-hardcore', medians), 'médiane pour battre : 1 h 09');
  assert.equal(awardMedianText('beaten-softcore', medians), 'médiane pour battre : 1 h 05');
  assert.equal(awardMedianText('completed', medians), ''); // moins de 5 joueurs
  assert.equal(awardMedianText('perfect', medians), '');
  assert.equal(awardMedianText('mastered', null), '');
});

test('goalMediansText for a game not finished yet', () => {
  assert.equal(goalMediansText(medians, true), 'Médianes : battre 1 h 09 · maîtriser 1 h 25');
  assert.equal(goalMediansText(medians, false), 'Médianes : battre 1 h 05');
  assert.equal(goalMediansText(null, true), '');
});
