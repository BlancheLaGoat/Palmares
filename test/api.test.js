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
