/**
 * The numbers behind the Insights page, computed when the snapshot is built
 * (public/data/insights.json), so the page doesn't have to download the whole
 * dataset. public/insights.js draws them.
 *
 * With a few dozen hikes from many different trails, only descriptions hold up:
 * who answered, what they carried, every hike as a dot, the first four weeks,
 * injuries and illness, how hikes ended (`describe`). They count and list; they
 * don't compare groups. The comparisons (`charts`) need MIN_GROUP hikes in each
 * group, and "things that go together" needs MIN_HIKES_FOR_LINKS hikes, so both
 * appear on their own once the dataset is big enough.
 *
 * A comparison chart is a list of rows { key, label, value, n } (plus `of` for
 * shares of a group); `key` is the category's code, which the page uses for its color.
 */
const Schema = require('../../../public/lib/survey-schema');

const MIN_GROUP = 30;
const MIN_HIKES_FOR_LINKS = 300;
// Hikes of at least this distance count as long trails (the PCT, the AT, the GR10, …);
// shorter ones (the TMB, the GR20, the JMT, …) are shown apart so the two don't mix.
const LONG_TRAIL_MILES = 400; // as the survey's "Veteran thru-hiker" (400+ miles)
// A trail gets its own set of charts on the Insights page (the trail filter) from this many hikes.
// The "Other" choices are many different trails, so they don't get one.
const MIN_TRAIL_FILTER = 3;

function numbers(list, key) {
  return list.map(r => r[key]).filter(v => typeof v === 'number' && Number.isFinite(v));
}

function median(values) {
  const s = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return Math.round((s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2) * 10) / 10;
}

function pct(part, whole) {
  return Math.round((part / whole) * 100);
}

function baseWeightByOutcome(records) {
  return Object.keys(Schema.COMPLETION_LABELS).map(status => {
    const weights = numbers(records.filter(r => r.completionStatus === status), 'baseWeightLbs');
    return { key: status, label: Schema.COMPLETION_LABELS[status], value: weights.length ? median(weights) : null, n: weights.length };
  });
}

function finishRateByTrail(records) {
  const attempts = records.filter(r => r.completionStatus && r.completionStatus !== 'section_hike');
  const byTrail = {};
  attempts.forEach(r => { (byTrail[r.trail] = byTrail[r.trail] || []).push(r); });
  return Object.entries(byTrail)
    .map(([trail, list]) => ({
      key: trail,
      label: Schema.trailName(trail) || 'Other trails',
      value: pct(list.filter(r => Schema.COMPLETED_STATUSES.includes(r.completionStatus)).length, list.length),
      n: list.length
    }))
    .sort((a, b) => b.value - a.value);
}

function injuryRateByFirstWeek(records) {
  const bins = [
    { label: 'Under 10 mi/day', test: v => v < 10 },
    { label: '10 to 14 mi/day', test: v => v >= 10 && v < 15 },
    { label: '15 to 19 mi/day', test: v => v >= 15 && v < 20 },
    { label: '20+ mi/day', test: v => v >= 20 }
  ];
  const known = records.filter(r => typeof r.week1DailyMiles === 'number' && typeof r.severeInjuryOccurred === 'boolean');
  return bins.map((bin, i) => {
    const group = known.filter(r => bin.test(r.week1DailyMiles));
    return {
      key: String(i),
      label: bin.label,
      value: group.length ? pct(group.filter(r => r.severeInjuryOccurred).length, group.length) : null,
      n: group.length
    };
  });
}

const CHARTS = { baseWeightByOutcome, finishRateByTrail, injuryRateByFirstWeek };

// --- Things that go together ---------------------------------------------------
// A fixed list of pairs worth telling (some surprising, some obvious). Each is
// scored with a Pearson correlation; the strongest few are shown, each as a
// plain comparison of two groups. With few hikes these are hints, not findings.

const MIN_PAIRS = 30;       // hikes with both answers
const MIN_SPLIT_GROUP = 10; // hikes on each side of the comparison
const MIN_STRENGTH = 0.2;   // |r| below this is not worth a headline
const TOP_CORRELATIONS = 3;

const round1 = v => Math.round(v * 10) / 10;
const kg = lb => Math.round(lb * 0.4536 * 10) / 10;
const km = mi => Math.round(mi * 1.60934);
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const finished = r => (r.completionStatus === 'section_hike' || !r.completionStatus ? null : Schema.COMPLETED_STATUSES.includes(r.completionStatus) ? 1 : 0);
const weightChange = r => (isNum(r.postTrailWeightLbs) && isNum(r.preTrailWeightLbs) ? r.postTrailWeightLbs - r.preTrailWeightLbs : null);
const bool = v => (typeof v === 'boolean' ? (v ? 1 : 0) : null);
const oneOf = (field, values) => r => (r[field] ? (values.includes(r[field]) ? 1 : 0) : null);
const milesPerShoePair = r => (isNum(r.totalDistanceMiles) && isNum(r.shoePairsUsed) && r.shoePairsUsed > 0 ? r.totalDistanceMiles / r.shoePairsUsed : null);

// y formats: `avg` writes a group's average with its verb (for the sentence),
// `short` writes the bare value (for the bars on the card).
const Y = {
  pace: { avg: v => `hiked ${round1(v)} mi/day (${km(v)} km)`, short: v => `${round1(v)} mi/day` },
  enjoyment: { avg: v => `rated their enjoyment ${round1(v)}/10`, short: v => `${round1(v)}/10` },
  zeros: { avg: v => `took ${round1(v)} zero days`, short: v => `${round1(v)} zeros` },
  weightLoss: { avg: v => `${v <= 0 ? 'lost' : 'gained'} ${round1(Math.abs(v))} lb (${kg(Math.abs(v))} kg)`, short: v => `${v <= 0 ? '−' : '+'}${round1(Math.abs(v))} lb`, magnitude: v => Math.abs(v) },
  alone: { avg: v => `hiked alone ${Math.round(v)}% of the time`, short: v => `${Math.round(v)}% alone` },
  base: { avg: v => `carried a ${round1(v)} lb (${kg(v)} kg) base weight`, short: v => `${round1(v)} lb` },
  shoeMiles: { avg: v => `got ${Math.round(v)} mi (${km(v)} km) per pair`, short: v => `${Math.round(v)} mi/pair` },
  rate: phrase => ({ share: true, phrase, short: v => `${Math.round(v * 100)}%` })
};

// Each pair: x and y read from a public record, how to split the hikers into
// two groups (`split` at the median, or `binary` for yes/no), short bar
// labels, and a headline for each direction. The data decides the direction.
const CANDIDATES = [
  { emoji: '🎒', x: r => r.baseWeightLbs, y: r => r.averageDailyMiles, yf: Y.pace, split: t => [`Hikers with a base weight over ${round1(t)} lb (${kg(t)} kg)`, 'the lighter half'], bars: t => [`Over ${round1(t)} lb`, `${round1(t)} lb or less`], headline: ['Heavier packs, faster pace', 'Lighter packs, faster pace'] },
  { emoji: '😴', x: r => r.sleepQualityRating, y: r => r.overallEnjoymentRating, yf: Y.enjoyment, split: t => [`Hikers who rated their sleep above ${round1(t)}`, 'the others'], bars: t => [`Sleep above ${round1(t)}/10`, `Sleep ${round1(t)}/10 or less`], headline: ['Better sleep, happier hike', 'Better sleep, less enjoyment'] },
  { emoji: '💤', x: r => r.hoursSleepPerNight, y: r => r.overallEnjoymentRating, yf: Y.enjoyment, split: t => [`Hikers sleeping more than ${round1(t)} hours`, 'shorter sleepers'], bars: t => [`Over ${round1(t)} h sleep`, `${round1(t)} h or less`], headline: ['More sleep, happier hike', 'Less sleep, happier hike'] },
  { emoji: '🧭', x: r => r.percentHikingAlone, y: r => r.overallEnjoymentRating, yf: Y.enjoyment, split: t => [`Hikers who were alone more than ${Math.round(t)}% of the time`, 'the more social half'], bars: t => [`Alone > ${Math.round(t)}%`, `Alone ≤ ${Math.round(t)}%`], headline: ['More time alone, happier hike', 'More company, happier hike'] },
  { emoji: '🛋️', x: r => r.daysOnTrail, y: r => r.totalZeroDays, yf: Y.zeros, split: t => [`Hikes longer than ${Math.round(t)} days`, 'shorter hikes'], bars: t => [`Over ${Math.round(t)} days`, `${Math.round(t)} days or less`], headline: ['Longer hikes, more zero days', 'Longer hikes, fewer zero days'] },
  { emoji: '⚖️', x: r => r.daysOnTrail, y: weightChange, yf: Y.weightLoss, split: t => [`Hikers out for more than ${Math.round(t)} days`, 'shorter hikes'], bars: t => [`Over ${Math.round(t)} days`, `${Math.round(t)} days or less`], headline: ['Longer hikes, less weight lost', 'Longer hikes, more weight lost'] },
  { emoji: '🍫', x: r => r.averageCalories, y: weightChange, yf: Y.weightLoss, split: t => [`Hikers eating more than ${Math.round(t)} calories a day`, 'those eating less'], bars: t => [`Over ${Math.round(t)} kcal`, `${Math.round(t)} kcal or less`], headline: ['More food, less weight lost', 'More food, more weight lost'] },
  { emoji: '🩹', x: r => r.week1DailyMiles, y: r => bool(r.severeInjuryOccurred), yf: Y.rate('had a trail-altering injury'), split: t => [`hikers who started faster than ${round1(t)} mi/day (${km(t)} km)`, 'slower starters'], bars: t => [`Week 1 over ${round1(t)} mi/day`, `${round1(t)} mi/day or less`], headline: ['Faster starts, more injuries', 'Faster starts, fewer injuries'] },
  { emoji: '🎒', x: r => r.baseWeightLbs, y: r => bool(r.severeInjuryOccurred), yf: Y.rate('had a trail-altering injury'), split: t => [`hikers with a base weight over ${round1(t)} lb (${kg(t)} kg)`, 'the lighter half'], bars: t => [`Over ${round1(t)} lb`, `${round1(t)} lb or less`], headline: ['Heavier packs, more injuries', 'Heavier packs, fewer injuries'] },
  { emoji: '💪', x: r => r.preTrailFitnessRating, y: finished, yf: Y.rate('finished their thru-hike'), split: t => [`hikers who rated their fitness above ${round1(t)}`, 'the others'], bars: t => [`Fitness above ${round1(t)}/10`, `${round1(t)}/10 or less`], headline: ['Fitter hikers finished more often', 'Fitter hikers finished less often'] },
  { emoji: '🥾', x: oneOf('priorExperience', ['multi_week_trips', 'previous_thru_hike']), y: finished, yf: Y.rate('finished their thru-hike'), binary: ['hikers with multi-week or thru-hike experience', 'less experienced hikers'], bars: () => ['Multi-week or more', 'Less experience'], headline: ['More experience, more finishes', 'More experience, fewer finishes'] },
  { emoji: '💧', x: oneOf('waterFiltration', ['none']), y: r => bool(r.gotSick), yf: Y.rate('got sick on the trail'), binary: ['hikers who didn’t treat their water', 'those who did'], bars: () => ['Untreated water', 'Treated water'], headline: ['Untreated water, more sickness', 'Untreated water, less sickness'] },
  { emoji: '⛰️', x: oneOf('trekkingPoleUsage', ['two_poles', 'one_pole']), y: r => bool(r.severeInjuryOccurred), yf: Y.rate('had a trail-altering injury'), binary: ['hikers with trekking poles', 'those without'], bars: () => ['With poles', 'Without poles'], headline: ['Poles, more injuries', 'Poles, fewer injuries'] },
  { emoji: '⏰', x: r => bool(r.hadCompletionDeadline), y: r => r.averageDailyMiles, yf: Y.pace, binary: ['Hikers with a fixed deadline', 'those without'], bars: () => ['With a deadline', 'No deadline'], headline: ['A deadline, a faster pace', 'A deadline, a slower pace'] },
  { emoji: '🧍', x: oneOf('startGroup', ['solo']), y: r => r.percentHikingAlone, yf: Y.alone, binary: ['Hikers who started solo', 'those who started with others'], bars: () => ['Started solo', 'Started with others'], headline: ['Started solo, more time alone', 'Started solo, less time alone'] },
  { emoji: '🔥', x: r => (r.cookSystem === 'huts_restaurants' ? null : oneOf('cookSystem', ['cold_soaking', 'no_cook_packaged'])(r)), y: r => r.baseWeightLbs, yf: Y.base, binary: ['Hikers without a stove', 'stove users'], bars: () => ['No stove', 'Stove'], headline: ['No stove, heavier pack', 'No stove, lighter pack'] },
  { emoji: '💊', x: oneOf('painkillerUse', ['daily']), y: r => bool(r.severeInjuryOccurred), yf: Y.rate('had a trail-altering injury'), binary: ['hikers who took painkillers daily', 'those who took them less often'], bars: () => ['Daily painkillers', 'Less often'], headline: ['Daily painkillers, more injuries', 'Daily painkillers, fewer injuries'] },
  { emoji: '🤔', x: oneOf('consideredQuitting', ['several_times', 'almost_constantly']), y: finished, yf: Y.rate('finished their thru-hike'), binary: ['hikers who thought about quitting several times or more', 'those who did once, twice or never'], bars: () => ['Several times or more', 'Once, twice or never'], headline: ['Frequent doubts, finished more often', 'Frequent doubts, finished less often'] },
  { emoji: '👟', x: oneOf('footwearCategory', ['boots', 'hiking_shoes']), y: milesPerShoePair, yf: Y.shoeMiles, binary: ['Hikers in boots or hiking shoes', 'everyone else'], bars: () => ['Boots or hiking shoes', 'Trail runners and others'], headline: ['Boots, more miles per pair', 'Boots, fewer miles per pair'] },
  { emoji: '📦', x: oneOf('resupplyStrategy', ['mostly_mail_drops']), y: r => r.totalZeroDays, yf: Y.zeros, binary: ['Hikers who mostly used mail drops', 'everyone else'], bars: () => ['Mostly mail drops', 'Shopped along the way'], headline: ['Mail drops, more zero days', 'Mail drops, fewer zero days'] },
  { emoji: '🥗', x: oneOf('trailDiet', ['vegetarian', 'vegan']), y: weightChange, yf: Y.weightLoss, binary: ['Vegetarian and vegan hikers', 'everyone else'], bars: () => ['Vegetarian or vegan', 'Everyone else'], headline: ['Plant-based, less weight lost', 'Plant-based, more weight lost'] }
];

function pearson(pairs) {
  const n = pairs.length;
  const mx = pairs.reduce((s, p) => s + p[0], 0) / n, my = pairs.reduce((s, p) => s + p[1], 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (const [x, y] of pairs) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
}

const average = list => list.reduce((s, v) => s + v, 0) / list.length;

function describeCorrelation(c, pairs, r) {
  let high, low, labels;
  if (c.binary) {
    high = pairs.filter(p => p[0] === 1).map(p => p[1]);
    low = pairs.filter(p => p[0] === 0).map(p => p[1]);
    labels = c.binary;
  } else {
    const xs = pairs.map(p => p[0]).sort((a, b) => a - b);
    const t = xs[Math.floor((xs.length - 1) / 2)];
    high = pairs.filter(p => p[0] > t).map(p => p[1]);
    low = pairs.filter(p => p[0] <= t).map(p => p[1]);
    labels = c.split(t);
    labels.threshold = t;
  }
  if (high.length < MIN_SPLIT_GROUP || low.length < MIN_SPLIT_GROUP) return null;
  const [hi, lo] = [average(high), average(low)];
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const text = c.yf.share
    ? `${cap(String(Math.round(hi * 100)))}% of ${labels[0]} ${c.yf.phrase}, vs ${Math.round(lo * 100)}% of ${labels[1]}.`
    : `${cap(labels[0])} ${c.yf.avg(hi)} on average; ${labels[1]} ${c.yf.avg(lo)}.`;
  const barLabels = c.bars(c.binary ? null : labels.threshold);
  const magnitude = c.yf.magnitude || (v => v);
  const strength = Math.abs(r) >= 0.5 ? 'strong' : Math.abs(r) >= 0.3 ? 'moderate' : 'weak';
  return {
    emoji: c.emoji,
    headline: r > 0 ? c.headline[0] : c.headline[1],
    text,
    groups: [
      { label: barLabels[0], value: Math.round(magnitude(hi) * 1000) / 1000, display: c.yf.short(hi), n: high.length },
      { label: barLabels[1], value: Math.round(magnitude(lo) * 1000) / 1000, display: c.yf.short(lo), n: low.length }
    ],
    r: Math.round(r * 100) / 100,
    strength,
    n: pairs.length
  };
}

/**
 * Every pair, scored: the (x, y) points it used, r, and the card if it would
 * qualify. computeCorrelations picks from these; tests check them against an
 * independent calculation.
 */
function scoreAllPairs(records) {
  return CANDIDATES.map((c, index) => {
    const pairs = records.map(r => [c.x(r), c.y(r)]).filter(([x, y]) => isNum(x) && isNum(y));
    const r = pairs.length >= 2 ? pearson(pairs) : 0;
    const qualifies = pairs.length >= MIN_PAIRS && Math.abs(r) >= MIN_STRENGTH;
    return { index, headlines: c.headline, binary: !!c.binary, pairs, r, card: qualifies ? describeCorrelation(c, pairs, r) : null };
  });
}

/** The strongest relationships in the data, as plain sentences (at most TOP_CORRELATIONS). */
function computeCorrelations(records) {
  return scoreAllPairs(records)
    .map(s => s.card)
    .filter(Boolean)
    .sort((a, b) => Math.abs(b.r) - Math.abs(a.r))
    .slice(0, TOP_CORRELATIONS);
}

// --- Descriptions: what works with few hikes -----------------------------------

/** How many hikes gave each answer, most common first ({ key, n }), and how many answered. `field` is a column or a function of the record. */
function counts(records, field, order) {
  const read = typeof field === 'function' ? field : r => r[field];
  const answered = records.filter(r => read(r) !== null && read(r) !== undefined && read(r) !== '');
  const byKey = {};
  answered.forEach(r => [].concat(read(r)).forEach(v => { byKey[v] = (byKey[v] || 0) + 1; }));
  const rows = Object.entries(byKey).map(([key, n]) => ({ key, n }));
  if (order) rows.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key) || String(a.key).localeCompare(String(b.key)));
  else rows.sort((a, b) => b.n - a.n || String(a.key).localeCompare(String(b.key)));
  return { answered: answered.length, rows };
}

const isLong = r => isNum(r.totalDistanceMiles) && r.totalDistanceMiles >= LONG_TRAIL_MILES;
const values = (list, read) => list.map(read).filter(isNum).sort((a, b) => a - b);

/** Every hike's value, long and short trails apart (sorted, so the order says nothing about who). */
function spread(records, read) {
  // With each value its hike's trail, in the same order, so a dot can say which trail it is (both are in
  // the hike's public row anyway). Sorted by value, so the order says nothing about who answered when.
  const group = list => list.map(r => ({ v: read(r), trail: r.trail })).filter(p => isNum(p.v)).sort((a, b) => a.v - b.v);
  const long = group(records.filter(isLong)), short = group(records.filter(r => !isLong(r)));
  return { long: long.map(p => p.v), short: short.map(p => p.v), longTrails: long.map(p => p.trail), shortTrails: short.map(p => p.trail) };
}

/** Each hike's daily distance in the weeks it was on trail, for the hikes with at least two known weeks. */
function rampUp(records) {
  const weeks = ['week1DailyMiles', 'week2DailyMiles', 'week3DailyMiles', 'week4DailyMiles'];
  return records
    .map(r => ({ long: isLong(r), trail: r.trail, miles: weeks.map(w => (isNum(r[w]) ? r[w] : null)) }))
    .filter(h => h.miles.filter(isNum).length >= 2)
    .sort((a, b) => (a.miles[0] ?? 0) - (b.miles[0] ?? 0) || (a.miles[3] ?? 0) - (b.miles[3] ?? 0));
}

// The numbers hikers can plot against each other on the Insights page ("Make your own chart").
// Money is left out: it is entered in each hiker's own currency. Answers with an order (ORDERED_POINT_FIELDS)
// are stored as their position in the schema's list of values (0 = first), so they can go on an axis too.
const ORDERED_POINT_FIELDS = ['ageBand', 'priorExperience', 'consideredQuitting', 'painkillerUse'];
const POINT_FIELDS = ['baseWeightLbs', 'maxHeavyLoadLbs', 'preTrailWeightLbs', 'postTrailWeightLbs', 'weightChangeLbs', 'heightInches',
  'plannedDistanceMiles', 'totalDistanceMiles', 'averageDailyMiles',
  'daysOnTrail', 'totalZeroDays', 'totalNeroDays', 'totalElevationGainFt', 'hikeYear', 'preTrailFitnessRating', 'trainingFocus',
  'overallEnjoymentRating', 'sleepQualityRating', 'hoursSleepPerNight', 'averageCalories', 'percentHikingAlone', 'shoePairsUsed',
  ...ORDERED_POINT_FIELDS];

// The answers "Make your own chart" can colour its dots by (each hike's public row has them).
const POINT_KINDS = ['trail', 'completionStatus', 'shelterType', 'footwearCategory', 'biologicalSex'];
const KIND_OF = {
  trail: r => r.trail,
  completionStatus: r => r.completionStatus,
  shelterType: r => (r.sleepLocation === 'huts_refuges' ? 'indoors' : r.shelterType),
  footwearCategory: r => r.footwearCategory,
  biologicalSex: r => r.biologicalSex
};

/** Each hike's answers to POINT_FIELDS (null if unknown), with 1 first for a long trail; sorted, so the order says nothing about who. */
function points(records) {
  const read = { weightChangeLbs: weightChange };
  ORDERED_POINT_FIELDS.forEach(f => {
    const values = Schema.FIELDS_BY_NAME[f].values;
    read[f] = r => (values.includes(r[f]) ? values.indexOf(r[f]) : null);
  });
  const entries = records.map(r => ({
    row: [isLong(r) ? 1 : 0, ...POINT_FIELDS.map(f => {
      const v = read[f] ? read[f](r) : r[f];
      return isNum(v) ? Math.round(v * 10) / 10 : null;
    })],
    // For "Colour by": the answers the dots can be coloured by, in the same order as the rows.
    kinds: POINT_KINDS.map(k => KIND_OF[k](r) ?? null)
  }));
  const key = v => (v === null ? -Infinity : v);
  entries.sort((a, b) => { for (let i = 0; i < a.row.length; i++) if (key(a.row[i]) !== key(b.row[i])) return key(a.row[i]) - key(b.row[i]); return 0; });
  return { fields: POINT_FIELDS, rows: entries.map(e => e.row), kinds: POINT_KINDS, kindRows: entries.map(e => e.kinds) };
}

// Thru-hikes that didn't cover every mile: ended early, or reached the end but skipped parts.
const notEveryMile = r => r.completionStatus === 'quit_early' || r.completionStatus === 'skipped_sections';

function describe(records) {
  const injured = records.filter(r => r.severeInjuryOccurred === true);
  const sick = records.filter(r => r.gotSick === true);
  const finishers = records.filter(r => Schema.COMPLETED_STATUSES.includes(r.completionStatus));
  return {
    longTrailMiles: LONG_TRAIL_MILES,
    sample: {
      trail: counts(records, 'trail'),
      hikeYear: counts(records, 'hikeYear', [...new Set(records.map(r => r.hikeYear))].sort()),
      homeRegion: counts(records, 'homeRegion'),
      ageBand: counts(records, 'ageBand', Schema.FIELDS_BY_NAME.ageBand.values)
    },
    gear: Object.assign(Object.fromEntries(['backpackType', 'footwearCategory', 'trekkingPoleUsage', 'waterFiltration', 'cookSystem']
      .map(field => [field, counts(records, field)])), {
      // Where hikers slept: their own tent, tarp or hammock, or huts and hotels ("indoors": sleepLocation huts_refuges).
      shelterType: counts(records, r => (r.sleepLocation === 'huts_refuges' ? 'indoors' : r.shelterType)),
      // No pad apart for those who slept in huts and hotels ("none_indoors") and those who slept outside without one.
      sleepPadType: counts(records, r => (r.sleepPadType === 'none' && r.sleepLocation === 'huts_refuges' ? 'none_indoors' : r.sleepPadType))
    }),
    spread: {
      baseWeightLbs: spread(records, r => r.baseWeightLbs),
      averageDailyMiles: spread(records, r => r.averageDailyMiles),
      daysOnTrail: spread(records, r => r.daysOnTrail),
      weightChangeLbs: spread(records, weightChange),
      overallEnjoymentRating: spread(records, r => r.overallEnjoymentRating)
    },
    points: points(records),
    rampUp: rampUp(records),
    health: {
      injury: { answered: records.filter(r => typeof r.severeInjuryOccurred === 'boolean').length, yes: injured.length,
        locations: counts(injured, 'injuryLocations'), miles: values(injured, r => r.injuryMilestoneMiles),
        // Each injured hike's distance with its injuries, for the dots (both are in the hike's public row anyway).
        dots: injured.filter(r => isNum(r.injuryMilestoneMiles)).map(r => ({ miles: r.injuryMilestoneMiles, injuries: r.injuryLocations || [] }))
          .sort((a, b) => a.miles - b.miles) },
      illness: { answered: records.filter(r => typeof r.gotSick === 'boolean').length, yes: sick.length, types: counts(sick, 'illnessTypes') }
    },
    endings: {
      outcome: counts(records, 'completionStatus', Object.keys(Schema.COMPLETION_LABELS)),
      quitReason: counts(records.filter(r => r.quitReason && r.quitReason !== 'not_applicable_completed'), 'quitReason'),
      consideredQuittingFinished: counts(finishers, 'consideredQuitting', Schema.FIELDS_BY_NAME.consideredQuitting.values),
      consideredQuittingNotEveryMile: counts(records.filter(notEveryMile), 'consideredQuitting', Schema.FIELDS_BY_NAME.consideredQuitting.values)
    }
  };
}

/**
 * { total, describe, charts: { id: rows }, correlations }: the descriptions always; the
 * comparisons without groups smaller than MIN_GROUP (at most 8 rows per chart); the
 * correlations only from MIN_HIKES_FOR_LINKS hikes on.
 */
function computeInsights(allRecords) {
  // Hikes that span more than one trip (a section hike over years, before 1.14.0) would distort every chart.
  const records = allRecords.filter(Schema.isOneTrip);
  const charts = {};
  for (const [id, rowsOf] of Object.entries(CHARTS)) {
    charts[id] = rowsOf(records)
      .filter(r => r.value !== null && r.n >= MIN_GROUP)
      .slice(0, 8);
  }
  const links = records.length >= MIN_HIKES_FOR_LINKS;
  // The trail filter: each named trail with enough hikes, described on its own.
  const byTrail = {};
  for (const trail of new Set(records.map(r => r.trail))) {
    const own = records.filter(r => r.trail === trail);
    if (trail && !String(trail).startsWith('Other ') && own.length >= MIN_TRAIL_FILTER) byTrail[trail] = Object.assign({ total: own.length }, describe(own));
  }
  return {
    total: allRecords.length, // every hike in the dataset (the page says how many); the charts leave the above out
    describe: describe(records),
    byTrail,
    charts,
    correlations: links ? computeCorrelations(records) : [],
    comparisonsTried: links ? CANDIDATES.length : 0
  };
}

module.exports = { computeInsights, computeCorrelations, scoreAllPairs, MIN_GROUP, MIN_HIKES_FOR_LINKS, LONG_TRAIL_MILES, MIN_TRAIL_FILTER, MIN_PAIRS, MIN_SPLIT_GROUP, MIN_STRENGTH };
