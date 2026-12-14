const test = require('node:test');
const assert = require('node:assert/strict');
const submit = require('../netlify/functions/utils/submit');
const myHike = require('../netlify/functions/utils/my-hike');
const { THROTTLE_MAX } = require('../netlify/functions/utils/spam');
const { freshDb, submission, get, post } = require('./helpers');

// Distinct networks, so the submissions are not throttled.
const from = i => ({ 'x-nf-client-connection-ip': `10.9.0.${i}` });

async function submitHikes(count) {
  const codes = [];
  for (let i = 0; i < count; i++) {
    const res = await post(submit, submission({ baseWeightLbs: 8 + i }), from(i));
    codes.push(JSON.parse(res.body).deletionCode);
  }
  return codes;
}

test('the deletion code shows the hike and an up-to-date comparison', async () => {
  freshDb();
  const [first] = await submitHikes(1);
  const early = JSON.parse((await post(myHike, { code: first }, from(200))).body);
  assert.equal(early.success, true);
  assert.equal(early.comparison, null, 'nobody to compare with yet');

  await submitHikes(12);
  const later = JSON.parse((await post(myHike, { code: first.toLowerCase() }, from(201))).body);
  assert.ok(later.comparison, 'compared once others have answered');
  assert.equal(later.comparison.peerCount, 12, 'the hiker is not compared with their own hike');
  assert.equal(later.data.baseWeightLbs, 8);
  assert.equal(early.fingerprint.all, null, 'no medians without enough hikes');
  assert.equal(later.fingerprint.all.count, 12);
  assert.equal(later.fingerprint.mine[0], 8, 'base weight is the first spoke');
  assert.equal(later.fingerprint.mine.length, later.fingerprint.all.values.length);
  const Stats = require('../public/lib/survey-stats');
  assert.ok(Stats.FINGERPRINT_SPOKES.every(s => s.row && Stats.TABLE_ROWS.includes(s.row)), 'the radar uses the rows (labels, definitions) of the table beside it');
  assert.ok(!('_id' in later.data) && !('isSynthetic' in later.data));
});

test('unknown or malformed codes, and other methods, are refused', async () => {
  freshDb();
  assert.equal((await post(myHike, { code: '7K3Q-M9XD-2WPA-HV4T' })).statusCode, 404);
  assert.equal((await post(myHike, { code: 'nope' })).statusCode, 404);
  assert.equal((await post(myHike, 'not json')).statusCode, 400);
  assert.equal((await get(myHike)).statusCode, 405);
});

test('lookups are limited per network and hour', async () => {
  freshDb();
  for (let i = 0; i < THROTTLE_MAX; i++) assert.equal((await post(myHike, { code: '7K3Q-M9XD-2WPA-HV4T' })).statusCode, 404);
  assert.equal((await post(myHike, { code: '7K3Q-M9XD-2WPA-HV4T' })).statusCode, 429);
});

test('a hike removed because it spans several trips: its code tells its owner why, and is forgotten on deletion', async () => {
  const db = freshDb();
  const { removeForReason, REMOVED_MESSAGES } = require('../netlify/functions/utils/deletion');
  const { COLLECTIONS } = require('../netlify/functions/utils/db');
  const deleteFn = require('../netlify/functions/utils/delete');
  const [code] = await submitHikes(1);
  const entry = await db.collection(COLLECTIONS.deletionCodes).findOne({});
  await removeForReason(db, entry.surveyId, 'multi_trip');
  assert.equal(await db.collection(COLLECTIONS.surveys).findOne({ _id: entry.surveyId }), null, 'the answers are gone');
  const left = await db.collection(COLLECTIONS.deletionCodes).findOne({ _id: entry._id });
  assert.deepEqual(Object.keys(left).sort(), ['_id', 'codeHash', 'removedReason'], 'only the code hash and the reason stay');
  const lookup = await post(myHike, { code }, from(210));
  assert.equal(lookup.statusCode, 410);
  assert.equal(JSON.parse(lookup.body).error, REMOVED_MESSAGES.multi_trip);
  const del = await post(deleteFn, { code }, from(211));
  assert.equal(del.statusCode, 410);
  assert.equal(JSON.parse(del.body).error, REMOVED_MESSAGES.multi_trip);
  assert.equal(await db.collection(COLLECTIONS.deletionCodes).findOne({ _id: entry._id }), null, 'deleting forgets the code too');
  assert.equal((await post(myHike, { code }, from(212))).statusCode, 404);
});
