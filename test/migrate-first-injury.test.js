const test = require('node:test');
const assert = require('node:assert/strict');
const { migrate } = require('../scripts/migrate-first-injury');
const { freshDb, submission, post } = require('./helpers');
const submit = require('../netlify/functions/utils/submit');

test('1.16.0 migration: one kind of injury becomes firstInjury, several stay unknown, and it runs once', async () => {
  const surveys = freshDb().collection('surveys');
  await surveys.insertMany([
    { _id: 'a', severeInjuryOccurred: true, injuryLocations: ['ankle_sprain'] },
    { _id: 'b', severeInjuryOccurred: true, injuryLocations: ['achilles_tendon', 'blisters_severe'] },
    { _id: 'c', severeInjuryOccurred: false, injuryLocations: [] },
    { _id: 'd', severeInjuryOccurred: true, injuryLocations: ['knee_it_band', 'shin_splints'], firstInjury: 'shin_splints', firstInjuryDerived: false }
  ]);

  const dry = await migrate(surveys, { apply: false });
  assert.deepEqual(dry, { filled: 1, severalKinds: 1, noInjury: 1, synthetic: 0 });
  assert.equal((await surveys.findOne({ _id: 'a' })).firstInjuryDerived, undefined, 'a dry run writes nothing');

  assert.deepEqual(await migrate(surveys, { apply: true }), dry);
  const get = async id => { const r = await surveys.findOne({ _id: id }); return [r.firstInjury, r.firstInjuryDerived]; };
  assert.deepEqual(await get('a'), ['ankle_sprain', true]);
  assert.deepEqual(await get('b'), [null, null], 'several kinds: which came first is unknown');
  assert.deepEqual(await get('c'), [null, null], 'no injury');
  assert.deepEqual(await get('d'), ['shin_splints', false], 'an answered question is never overwritten');

  assert.deepEqual(await migrate(surveys, { apply: true }), { filled: 0, severalKinds: 0, noInjury: 0, synthetic: 0 }, 'a second run changes nothing');
});

test('new hikes: firstInjuryDerived is false when asked, true with one kind, null without an injury', async () => {
  const db = freshDb();
  const base = { severeInjuryOccurred: true, injuryMilestoneMiles: 300 };
  await post(submit, submission({ ...base, injuryLocations: ['knee_it_band', 'shin_splints'], firstInjury: 'knee_it_band' }));
  await post(submit, submission({ ...base, injuryLocations: ['ankle_sprain'] }));
  await post(submit, submission({ severeInjuryOccurred: false }));
  const rows = db.collection('surveys').docs.map(r => [r.firstInjury, r.firstInjuryDerived]);
  assert.deepEqual(rows, [['knee_it_band', false], ['ankle_sprain', true], [null, null]]);
});
