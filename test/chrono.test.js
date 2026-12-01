const test = require('node:test');
const assert = require('node:assert');
const { runStatus, finalTime, clockFor } = require('../src/chrono');

test('runStatus : fini quand toutes les entrées sont à 100 %', () => {
  assert.deepStrictEqual(runStatus([{ unlocked: 5, total: 5, lastUnlockMs: 10 }, { unlocked: 3, total: 3, lastUnlockMs: 20 }]), { done: true, lastUnlockMs: 20 });
});

test('runStatus : pas fini si incomplet, sans succès ou entrée inconnue', () => {
  assert.strictEqual(runStatus([{ unlocked: 4, total: 5 }]).done, false);
  assert.strictEqual(runStatus([{ unlocked: 0, total: 0 }]).done, false);
  assert.strictEqual(runStatus([{ unlocked: 1, total: 1 }, undefined]).done, false);
  assert.strictEqual(runStatus([]).done, false);
});

test('finalTime : base + durée jusqu au dernier succès', () => {
  assert.strictEqual(finalTime({ base: 100, startedAt: 1000 }, 61000), 160);
  assert.strictEqual(finalTime({ base: 100, startedAt: 5000 }, 1000), null);
});

const session = { base: 100, startedAt: 1000 };

test('clockFor : run en cours, la valeur figée est effacée', () => {
  const r = clockFor({ title: 'J', session, entries: [{ unlocked: 1, total: 2 }], stored: 42, fallback: null });
  assert.deepStrictEqual(r.clock, { title: 'J', base: 100, startedAt: 1000, running: true });
  assert.strictEqual(r.stored, null);
});

test('clockFor : run finie pendant la session', () => {
  const r = clockFor({ title: 'J', session, entries: [{ unlocked: 2, total: 2, lastUnlockMs: 61000 }], stored: null, fallback: 999 });
  assert.deepStrictEqual(r.clock, { title: 'J', base: 160, running: false, done: true });
  assert.strictEqual(r.stored, 160);
});

test('clockFor : valeur déjà figée prioritaire', () => {
  const r = clockFor({ title: 'J', session, entries: [{ unlocked: 2, total: 2, lastUnlockMs: 61000 }], stored: 500, fallback: 300 });
  assert.strictEqual(r.clock.base, 500);
  assert.strictEqual(r.stored, 500);
});

test('clockFor : jeu fini avant la session -> repli puis base', () => {
  const done = [{ unlocked: 2, total: 2, lastUnlockMs: 500 }];
  assert.strictEqual(clockFor({ title: 'J', session, entries: done, stored: null, fallback: 300 }).clock.base, 300);
  assert.strictEqual(clockFor({ title: 'J', session, entries: done, stored: null, fallback: null }).clock.base, 100);
});

test('validRunSets : accepte des identifiants RA, refuse le reste', () => {
  const { validRunSets } = require('../src/chrono');
  assert.strictEqual(validRunSets('ra:12345', ['ra:678', 'ra:9']), true);
  assert.strictEqual(validRunSets('ra:12345', []), true);
  assert.strictEqual(validRunSets('ra:d', []), false);
  assert.strictEqual(validRunSets('ra:1', ['steam:2']), false);
  assert.strictEqual(validRunSets('ra:1', 'ra:2'), false);
});

test('source OBS Chrono : le return de « Ne rien afficher » n est pas dans un commentaire', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../src/obs-page/obs.js'), 'utf8');
  const line = src.split('\n').find((l) => l.includes("S.idle === 'hide'"));
  assert.match(line, /S\.idle === 'hide'\)\)\s*return \(\$m\.innerHTML = ''\);/);
});

test('clockFor : subset déjà fini coché après coup -> temps final recalculé', () => {
  const entries = [{ unlocked: 2, total: 2, lastUnlockMs: 61000 }, { unlocked: 3, total: 3, lastUnlockMs: 121000 }];
  const r = clockFor({ title: 'J', session, entries, stored: 160, fallback: null });
  assert.strictEqual(r.clock.base, 220);
  assert.strictEqual(r.stored, 220);
});

test('idleClock : hors jeu, run incomplète -> figé au dernier moment vu en jeu', () => {
  const { idleClock } = require('../src/chrono');
  const last = { title: 'J', session, seenAt: 31000 };
  const r = idleClock({ last, entries: [{ unlocked: 1, total: 2 }], stored: 160, fallback: null });
  assert.deepStrictEqual(r.clock, { title: 'J', base: 130, running: false });
  assert.strictEqual(r.stored, null);
});

test('idleClock : hors jeu, subset fini coché après coup -> temps final recalculé', () => {
  const { idleClock } = require('../src/chrono');
  const last = { title: 'J', session, seenAt: 200000 };
  const entries = [{ unlocked: 2, total: 2, lastUnlockMs: 61000 }, { unlocked: 3, total: 3, lastUnlockMs: 121000 }];
  const r = idleClock({ last, entries, stored: 160, fallback: null });
  assert.deepStrictEqual(r.clock, { title: 'J', base: 220, running: false, done: true });
  assert.strictEqual(r.stored, 220);
});

test('idleClock : dernier signe de vie avant le début de session -> pas de temps négatif', () => {
  const { idleClock } = require('../src/chrono');
  const r = idleClock({ last: { title: 'J', session, seenAt: 0 }, entries: [{ unlocked: 1, total: 2 }], stored: null, fallback: null });
  assert.strictEqual(r.clock.base, 100);
});
