const test = require('node:test');
const assert = require('node:assert');
const { fmtDuration, raTimesText } = require('../src/renderer/format');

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

test('raTimesText', () => {
  assert.deepEqual(raTimesText(undefined), []);
  assert.deepEqual(raTimesText({ mastered: 7800, beaten: 2040 }), ['Battu en 34 min', 'Maîtrisé en 2 h 10']);
  assert.deepEqual(raTimesText({ completed: 0 }), []);
});
