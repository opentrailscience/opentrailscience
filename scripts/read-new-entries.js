/**
 * Prints the survey entries that are in the database but not yet on the live site
 * (`npm run new-entries`): trail, distance hiked (and planned, if it differs), home region, how long
 * the survey took, and anything worth a second look before it is published
 * (scripts/lib/plausibility.js). Then the text of their share cards: the sentence and the stones,
 * for their own trail and for all hikers. Read-only.
 *
 * The cards are not stored: they are worked out from the other hikes when someone submits, and the
 * database keeps no times. So this script remembers, on this computer only, the order it first sees new
 * entries in (.cache/new-entries-order.json: a fingerprint of each entry's answers, no answers, no times).
 * A card is rebuilt from the published hikes plus the new entries seen before it: the card the hiker got.
 * Entries that first appear in the same run came in between two runs, in an order that can't be known;
 * their cards leave each other out and are marked. Run it often to keep that rare. Hikes deleted since
 * someone submitted were in their comparison but can't be put back, so a card can be off by those.
 *
 * Records have no timestamps on purpose, so "new" means "not in the published
 * dataset": each database record is matched against a record of
 * opentrailscience.org/data/thru_hiker_survey_dataset.json with the same answers
 * (the published file adds metric columns, which are ignored). The order is
 * arbitrary, never the order the surveys came in.
 */
require('dotenv').config({ quiet: true });
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { isDeepStrictEqual } = require('util');
const { closeDatabase } = require('../netlify/functions/utils/db');
const { fetchPublicRecords } = require('../netlify/functions/utils/dataset');
const Schema = require('../public/lib/survey-schema');
const { plausibilityNotes } = require('./lib/plausibility');
const { compareToPeers } = require('../public/lib/survey-stats');

const LIVE_DATASET = 'https://opentrailscience.org/data/thru_hiker_survey_dataset.json';
const ORDER_FILE = path.join(__dirname, '../.cache/new-entries-order.json');

/** A fingerprint of one entry's answers (keys sorted); "#2" etc. tells identical answers apart. */
function fingerprints(records) {
  const seen = {};
  return records.map(r => {
    const json = JSON.stringify(Object.keys(r).sort().map(k => [k, r[k]]));
    const hash = crypto.createHash('sha256').update(json).digest('hex').slice(0, 24);
    seen[hash] = (seen[hash] || 0) + 1;
    return `${hash}#${seen[hash]}`;
  });
}

/**
 * The new entries in the order they came in, as far as known: [{ record, batch }], where entries with the
 * same batch number first showed up in the same run (their order among each other is unknown).
 * Updates the local order file.
 */
function arrivalOrder(newRecords) {
  let saved = { order: [], batches: [] };
  try { saved = JSON.parse(fs.readFileSync(ORDER_FILE, 'utf8')); } catch (err) { /* first run */ }
  const prints = fingerprints(newRecords);
  const byPrint = new Map(prints.map((p, i) => [p, newRecords[i]]));
  // Published or deleted since: no longer new, forgotten.
  const kept = saved.order.map((p, i) => [p, saved.batches[i]]).filter(([p]) => byPrint.has(p));
  const nextBatch = Math.max(0, ...kept.map(([, b]) => b)) + 1;
  prints.filter(p => !kept.some(([k]) => k === p)).forEach(p => kept.push([p, nextBatch]));
  fs.mkdirSync(path.dirname(ORDER_FILE), { recursive: true });
  fs.writeFileSync(ORDER_FILE, JSON.stringify({ order: kept.map(([p]) => p), batches: kept.map(([, b]) => b) }));
  return kept.map(([p, batch]) => ({ record: byPrint.get(p), batch }));
}

// The sentence at the top of the share card, as public/share-card.js writes it (keep the two in step).
function hikeNoun(record) {
  if (record.completionStatus === 'section_hike') return 'section hike';
  if (record.completionStatus === 'quit_early') return 'hike';
  return 'thru-hike';
}
function cardSentence(record, comparison) {
  const trail = Schema.trailName(record.trail) || 'long-distance';
  const hasStones = comparison && comparison.highlights.length > 0;
  let note = 'one of the first in the dataset';
  if (comparison) note = `${hasStones ? 'out of' : 'compared with'} ${comparison.peerCount} other ${comparison.peerNoun}`;
  return `My ${record.hikeYear} ${trail} ${hikeNoun(record)}, ${note}.`;
}

/** The text of one share card: its sentence, then the stones from the top (the best) down. */
function cardLines(record, comparison) {
  const lines = [`"${cardSentence(record, comparison)}"`];
  if (comparison && comparison.highlights.length) comparison.highlights.forEach(h => lines.push(`${String(h.percent).padStart(3)}% ${h.cardLine}`));
  else lines.push('(no stones to compare yet: the card shows their own numbers instead)');
  return lines;
}

async function main() {
  const res = await fetch(LIVE_DATASET);
  if (!res.ok) throw new Error(`could not load the live dataset (HTTP ${res.status})`);
  const published = await res.json();
  const stored = await fetchPublicRecords();

  // Each published record can match one stored record only (two hikers can give identical answers).
  const unmatched = [...published];
  const isNew = stored.filter(record => {
    const i = unmatched.findIndex(p => Object.keys(record).every(k => isDeepStrictEqual(record[k], p[k])));
    if (i === -1) return true;
    unmatched.splice(i, 1);
    return false;
  });
  // The new entries in the order they came in (see the top of this file).
  const arrivals = arrivalOrder(isNew);
  // `-- --all`: every entry in the database, not only the new ones.
  const all = process.argv.includes('--all');
  const fresh = all ? stored : arrivals.map(a => a.record);

  console.log(`Database: ${stored.length}. Live site: ${published.length}.${all ? ` Showing all ${stored.length} (${isNew.length} not yet on the live site).` : ''}`);
  if (!fresh.length) console.log('No new entries: the live site is up to date. (npm run new-entries -- --all lists every entry.)');
  else {
    const show = v => (v == null ? '-' : String(v).replace(/_/g, ' '));
    // "490 mi / 789 km", plus the planned distance when it differs ("of 600 mi planned").
    const miles = v => `${Math.round(v).toLocaleString('en-US')} mi`;
    const hiked = r => (typeof r.totalDistanceMiles !== 'number' ? '-'
      : `${miles(r.totalDistanceMiles)} / ${Math.round(r.totalDistanceKm ?? r.totalDistanceMiles * 1.609344).toLocaleString('en-US')} km` +
        (typeof r.plannedDistanceMiles === 'number' && Math.round(r.plannedDistanceMiles) !== Math.round(r.totalDistanceMiles) ? ` (of ${miles(r.plannedDistanceMiles)} planned)` : ''));
    const rows = fresh.map((r, i) => [String(i + 1), Schema.trailName(r.trail) || show(r.trail), hiked(r), show(r.homeRegion), show(r.surveyMinutesBand && `${r.surveyMinutesBand} min`),
      plausibilityNotes(r, fresh).join(', ') || '-']);
    const head = ['#', 'Trail', 'Hiked', 'Home region', 'Survey time', 'Worth a second look'];
    const width = head.map((h, i) => Math.max(h.length, ...rows.map(r => r[i].length)));
    const line = cells => cells.map((c, i) => c.padEnd(width[i])).join('   ');
    console.log(all ? '' : `\n${fresh.length} new ${fresh.length === 1 ? 'entry' : 'entries'}, not yet on the live site:\n`);
    console.log(line(head));
    rows.forEach(r => console.log(line(r)));
    const flagged = rows.filter(r => r[5] !== '-').length;
    if (flagged) console.log(`\n${flagged} of ${fresh.length} worth a second look; real hikes can be unusual too.`);

    // The cards they got: the published hikes plus the new entries that came in before them.
    if (arrivals.length) console.log(`\nThe share cards they got${all ? ' (new entries only)' : ''}, oldest first:`);
    const before = stored.filter(r => !isNew.includes(r));
    arrivals.forEach(({ record: r, batch }) => {
      const others = before.concat(arrivals.filter(a => a.batch < batch).map(a => a.record));
      const together = arrivals.filter(a => a.batch === batch).length;
      const own = compareToPeers(r, others);
      const everyone = own && own.group !== 'all hikers' ? compareToPeers(r, others, { group: 'all' }) : null;
      const n = fresh.indexOf(r) + 1;
      console.log(`\n${n}. ${Schema.trailName(r.trail) || show(r.trail)}, ${r.hikeYear}` +
        (together > 1 ? ` (came in with ${together - 1} other${together > 2 ? 's' : ''} between two runs: their order is unknown, so this card leaves them out and may be a hiker or two short)` : ''));
      const cards = everyone ? [[own.group, own], ['all hikers', everyone]] : [[own ? own.group : 'no comparison', own]];
      cards.forEach(([label, comparison]) => {
        console.log(`   ${label[0].toUpperCase()}${label.slice(1)}:`);
        cardLines(r, comparison).forEach(line => console.log(`     ${line}`));
      });
    });
  }
  // Published records with no match left were deleted (with a personal code) since the last rebuild.
  if (unmatched.length) console.log(`\n${unmatched.length} on the live site ${unmatched.length === 1 ? 'was' : 'were'} deleted since the last rebuild.`);
  const uncoloured = trailsWithoutColour(stored);
  if (uncoloured.length) {
    console.log(`\nTrails with ${TRAIL_COLOUR_FROM} or more hikes and no colour of their own yet: ${uncoloured.map(([t, n]) => `${Schema.trailName(t) || t} (${n})`).join(', ')}.` +
      ' Give each one in public/styles.css (--chart-trail-…, .trail-chip) and TRAILS_WITH_COLOR in public/insights.js.');
  }
}

// Every trail with this many hikes gets its own colour, the same everywhere; the "Other …" catch-alls stay grey.
const TRAIL_COLOUR_FROM = 3;
/** [trail, hikes] for trails with TRAIL_COLOUR_FROM+ hikes that have no --chart-trail-* colour in styles.css, most hikes first. */
function trailsWithoutColour(records) {
  const css = fs.readFileSync(path.join(__dirname, '../public/styles.css'), 'utf8');
  const coloured = new Set([...css.matchAll(/--chart-trail-([a-z0-9-]+):/g)].map(m => m[1]));
  const counts = {};
  records.forEach(r => { if (r.trail) counts[r.trail] = (counts[r.trail] || 0) + 1; });
  return Object.entries(counts)
    .filter(([t, n]) => n >= TRAIL_COLOUR_FROM && !t.startsWith('Other ') && !coloured.has(t.toLowerCase().replace(/[^a-z0-9]+/g, '-')))
    .sort((a, b) => b[1] - a[1]);
}

main()
  .catch(err => {
    console.error('Reading new entries failed:', err.message);
    process.exitCode = 1;
  })
  .finally(closeDatabase);
