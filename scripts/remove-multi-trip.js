/**
 * Removes hikes that span more than one trip (start and end more than a year apart: a section hike spread
 * over several years, possible before schema 1.14.0). Their answers are deleted; their personal code stays,
 * as its hash with the reason, so its owner is told why when they use it (utils/deletion.js removedMessage).
 *
 *   npm run db:remove-multi-trip            shows what would be removed (read only)
 *   npm run db:remove-multi-trip -- --apply removes it (writes to the database in MONGODB_URI)
 *
 * The public files change at the next rebuild (counted as a change, like a deletion).
 */
require('dotenv').config({ quiet: true });
const { getDb, closeDatabase, COLLECTIONS } = require('../netlify/functions/utils/db');
const { publicFilter } = require('../netlify/functions/utils/dataset');
const { removeForReason } = require('../netlify/functions/utils/deletion');
const { notePublicChange } = require('../netlify/functions/utils/rebuild');
const Schema = require('../public/lib/survey-schema');

async function main() {
  const apply = process.argv.includes('--apply');
  const db = await getDb();
  const records = await db.collection(COLLECTIONS.surveys).find(publicFilter()).toArray();
  const found = records.filter(r => !Schema.isOneTrip(r));
  if (!found.length) { console.log('No hike spans more than one trip.'); return; }
  for (const r of found) {
    const hasCode = await db.collection(COLLECTIONS.deletionCodes).findOne({ surveyId: r._id });
    console.log(`${apply ? 'Removing' : 'Would remove'}: ${Schema.trailName(r.trail) || r.trail} ${r.hikeYear}, ${r.startMonth} to ${r.endMonth}, ` +
      `${r.daysOnTrail} days, ${r.totalDistanceMiles} mi, ${r.completionStatus}${hasCode ? '' : ' (no personal code)'}`);
    if (apply) {
      await removeForReason(db, r._id, 'multi_trip');
      await notePublicChange(db, new Date());
    }
  }
  if (!apply) console.log('\nNothing changed. Run with -- --apply to remove.');
}

main()
  .catch(err => { console.error('Failed:', err.message); process.exitCode = 1; })
  .finally(closeDatabase);
