/**
 * POST /api/submit — validate a survey, store it, and return how the hiker
 * compares with others on the same trail.
 * Same-origin only (no CORS headers): the survey form is the only client.
 */
const crypto = require('crypto');
const { validateSurvey, SCHEMA_VERSION } = require('../../../public/lib/survey-schema');
const { getDb, COLLECTIONS } = require('./db');
const { comparisonFor, addPeer } = require('./peers');
const { json, methodNotAllowed, readJsonBody } = require('./http');
const { spamReason, humanCheckFailure, isThrottled, clientIp } = require('./spam');
const { checkTurnstile } = require('./turnstile');
const { createDeletionCode } = require('./deletion');
const { notePublicChange } = require('./rebuild');

// A complete survey is about 3 KB of JSON; anything far larger isn't a survey.
const MAX_BODY_BYTES = 20 * 1024;

const THANK_YOU = 'Thanks, your hike is saved.';

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return methodNotAllowed('POST');

  const parsed = readJsonBody(event, MAX_BODY_BYTES);
  if (!parsed.body) return json(parsed.status, { success: false, errors: [parsed.message] });
  const body = parsed.body;

  // A page loaded before a new version went live would fail the proof of work
  // (it covers the list of questions) and be dropped as a bot. Tell the hiker
  // to reload instead; their draft is kept in the browser.
  if (body.schemaVersion !== undefined && body.schemaVersion !== SCHEMA_VERSION) {
    return json(409, { success: false, outdated: true, errors: ['The survey was updated while you were filling it in. Please reload the page: your answers are saved in this browser.'] });
  }

  // Bots get the same success response as people so they don't adapt.
  // (Real browsers only send after the trail check and proof of work pass.)
  // The log names the check (nothing personal), so you can see whether real people are caught.
  // The page treats a success without a deletion code as "not confirmed" and keeps the answers.
  const botReason = spamReason(body) || humanCheckFailure(body);
  if (botReason) {
    console.log(`Likely bot submission discarded (${botReason}).`);
    return json(200, { success: true, message: THANK_YOU });
  }

  const now = new Date();
  const validation = validateSurvey(body, { now, formElapsedSeconds: Number(body.formElapsedSeconds) });
  if (!validation.isValid) {
    return json(400, { success: false, errors: validation.errors, fieldErrors: validation.fieldErrors });
  }

  // Cloudflare Turnstile (utils/turnstile.js). Unlike the checks above, a failure
  // is shown: a real person can simply press Submit again.
  const turnstile = await checkTurnstile(body.turnstileToken, clientIp(event));
  if (turnstile === 'missing') {
    return json(400, { success: false, errors: ['The bot check is missing. Please reload the page and submit again: your answers are saved in this browser.'] });
  }
  if (turnstile === 'failed') {
    return json(400, { success: false, errors: ["Cloudflare's bot check didn't go through. Please press Submit again."] });
  }

  let db;
  try {
    db = await getDb();
  } catch (err) {
    console.error('Database connection failed:', err.message);
    return json(503, { success: false, errors: ['Database temporarily unavailable. Please try again shortly.'] });
  }

  if (await isThrottled(db, event, now)) {
    return json(429, { success: false, errors: ['Too many submissions from your network. Please try again in an hour.'] });
  }

  // Read the peers before inserting so the hiker is not compared with themselves.
  const { comparison, comparisonAll, table, fingerprint } = await comparisonFor(db, validation.data);

  let deletionCode;
  let insertedId = null;
  try {
    // A random id: MongoDB's default ObjectId would contain the submission time.
    // (Also a copy, so validation.data stays without _id.)
    ({ insertedId } = await db.collection(COLLECTIONS.surveys).insertOne(Object.assign({ _id: crypto.randomUUID() }, validation.data)));
    deletionCode = await createDeletionCode(db, insertedId);
  } catch (err) {
    console.error('Failed to save survey:', err.message);
    // Never keep a record the hiker can't delete: they will retry, which would create a duplicate.
    if (insertedId) {
      await db.collection(COLLECTIONS.surveys).deleteOne({ _id: insertedId }).catch(e => {
        console.error('Could not remove the record without a deletion code:', e.message);
      });
    }
    return json(503, { success: false, errors: ['Database temporarily unavailable. Please try again shortly.'] });
  }

  // Keep this instance's peer cache current without another read.
  addPeer(db, validation.data, insertedId);

  // Counts towards the next snapshot rebuild (see utils/rebuild.js).
  await notePublicChange(db, now);

  // The deletion code is shown to the hiker once and never stored in readable form.
  return json(201, { success: true, data: validation.data, comparison, comparisonAll, table, fingerprint, deletionCode, message: THANK_YOU });
};
