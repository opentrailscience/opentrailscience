/**
 * Schema 1.16.0: fills in firstInjury for hikes collected before the question existed
 * (`npm run db:migrate-first-injury`, then `-- --apply` to write).
 *
 * A hike with exactly one kind of injury had that one first: firstInjury is set to it and
 * firstInjuryDerived is true, the same as the survey now does for new hikes with one kind. With
 * several kinds the first is unknown, and without an injury there is none: both are null. Hikes
 * that already have firstInjuryDerived are left alone, so running it twice changes nothing.
 * Without --apply it only prints what it would do.
 */
require('dotenv').config({ quiet: true });

/** The change for one record, or null if it already has the new columns. */
function firstInjuryUpdate(record) {
  if (Object.prototype.hasOwnProperty.call(record, 'firstInjuryDerived')) return null;
  const kinds = record.severeInjuryOccurred === true && Array.isArray(record.injuryLocations) ? record.injuryLocations : [];
  return kinds.length === 1
    ? { firstInjury: kinds[0], firstInjuryDerived: true }
    : { firstInjury: null, firstInjuryDerived: null };
}

async function migrate(surveys, { apply }) {
  const records = await surveys.find({ firstInjuryDerived: { $exists: false } }).toArray();
  const changes = records.map(r => ({ r, set: firstInjuryUpdate(r) })).filter(c => c.set);
  if (apply) {
    for (const { r, set } of changes) await surveys.updateOne({ _id: r._id, firstInjuryDerived: { $exists: false } }, { $set: set });
  }
  const injured = c => c.r.severeInjuryOccurred === true;
  return {
    filled: changes.filter(c => c.set.firstInjuryDerived === true).length,
    severalKinds: changes.filter(c => c.set.firstInjuryDerived === null && injured(c)).length,
    noInjury: changes.filter(c => !injured(c)).length,
    synthetic: changes.filter(c => c.r.isSynthetic).length
  };
}

async function main() {
  const { getDb, closeDatabase, COLLECTIONS } = require('../netlify/functions/utils/db');
  const apply = process.argv.includes('--apply');
  try {
    const result = await migrate((await getDb()).collection(COLLECTIONS.surveys), { apply });
    console.log(`${apply ? 'Updated' : 'Would update'}: ${result.filled} hikes with one kind of injury get it as firstInjury (firstInjuryDerived true), ` +
      `${result.severalKinds} with several kinds and ${result.noInjury} without an injury get null` +
      `${result.synthetic ? ` (${result.synthetic} of them synthetic)` : ''}.`);
    if (!apply) console.log('Nothing was written. Run again with --apply to write.');
  } finally {
    await closeDatabase();
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error('Migration failed:', err.message);
    process.exitCode = 1;
  });
}

module.exports = { firstInjuryUpdate, migrate };
