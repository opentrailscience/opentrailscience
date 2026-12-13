/**
 * Prints the trail suggestions (`npm run trail-suggestions`), grouped by trail,
 * most asked for first, then the suggested categories from the boxes under the
 * survey's other "Other" answers, by question. Read-only, unless run with `-- --clear`, which deletes
 * all of them once you have reviewed them (new ones keep coming in).
 */
require('dotenv').config({ quiet: true });
const { getDb, closeDatabase, COLLECTIONS } = require('../netlify/functions/utils/db');

async function main() {
  const db = await getDb();
  const collection = db.collection(COLLECTIONS.trailSuggestions);
  if (process.argv.includes('--clear')) {
    const { deletedCount } = await collection.deleteMany({});
    return console.log(`Deleted ${deletedCount} ${deletedCount === 1 ? 'suggestion' : 'suggestions'}.`);
  }

  const suggestions = await collection.find({}).toArray();
  if (!suggestions.length) return console.log('No suggestions yet.');
  const TITLES = {
    trail: 'Trails',
    priorInjuryAreas: 'Injury areas before the hike',
    footwearCategory: 'Footwear',
    deadlineReasons: 'Deadlines',
    quitReason: 'Reasons for leaving the trail',
    injuryLocations: 'Injuries on the hike',
    illnessTypes: 'Illnesses'
  };
  for (const [kind, title] of Object.entries(TITLES)) {
    const texts = suggestions.filter(s => (s.kind || 'trail') === kind).map(s => s.trail ?? s.suggestion);
    console.log(`${title}:`);
    if (!texts.length) { console.log('   none\n'); continue; }
    // Grouped case-insensitively; the first spelling seen is shown.
    const groups = new Map();
    texts.forEach(text => {
      const key = text.toLowerCase();
      const group = groups.get(key) || { text, count: 0 };
      group.count++;
      groups.set(key, group);
    });
    [...groups.values()].sort((a, b) => b.count - a.count).forEach(g => console.log(`${String(g.count).padStart(4)}  ${g.text}`));
    console.log(`   ${texts.length} ${texts.length === 1 ? 'suggestion' : 'suggestions'}, ${groups.size} different.\n`);
  }
}

main()
  .catch(err => {
    console.error('Reading suggestions failed:', err.message);
    process.exitCode = 1;
  })
  .finally(closeDatabase);
