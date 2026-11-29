const test = require('node:test');
const assert = require('node:assert');
const { recordTime } = require('../src/ratimes');

test('recordTime sets beaten', () => {
  const store = {};
  assert.equal(recordTime(store, 5, 'beaten-hardcore', 2040), true);
  assert.deepEqual(store, { 5: { beaten: 2040, beatenHc: true } });
});

test('recordTime softcore beat and Steam perfect', () => {
  const store = {};
  recordTime(store, 5, 'beaten-softcore', 2040);
  recordTime(store, 730, 'perfect', 64800);
  assert.deepEqual(store, { 5: { beaten: 2040 }, 730: { perfect: 64800 } });
});

test('recordTime keeps existing', () => {
  const store = { 5: { beaten: 2040 } };
  assert.equal(recordTime(store, 5, 'beaten-softcore', 9000), false);
  assert.equal(recordTime(store, 5, 'mastered', 9000), true);
  assert.deepEqual(store, { 5: { beaten: 2040, mastered: 9000 } });
});

test('recordTime ignores empty', () => {
  const store = {};
  assert.equal(recordTime(store, 5, 'mastered', 0), false);
  assert.equal(recordTime(store, 5, 'mastered', null), false);
  assert.deepEqual(store, {});
});

test('recordTime ignores unknown award', () => {
  const store = {};
  assert.equal(recordTime(store, 5, 'foo', 100), false);
  assert.equal(recordTime(store, 5, null, 100), false);
  assert.deepEqual(store, {});
});
