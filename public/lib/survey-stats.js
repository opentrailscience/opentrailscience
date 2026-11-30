/**
 * The hiker's comparison with other public survey records, after submitting
 * and when looking up a hike with the personal code.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./survey-schema'));
  } else {
    root.SurveyStats = factory(root.SurveySchema);
  }
})(typeof self !== 'undefined' ? self : this, function (Schema) {
  'use strict';

  function round1(n) {
    return Math.round(n * 10) / 10;
  }

  function percent(part, whole) {
    return whole ? Math.round((part / whole) * 100) : null;
  }

  // --- Personal comparison shown after submitting ---------------------------

  // Below this many peers a percentage would be noise, so none is shown: 3 others on
  // the same trail (so the 4th hiker gets a comparison; with 2 the card would mostly say
  // 100% or 0%), 10 when compared with everyone.
  const MIN_TRAIL_PEERS = 3;
  const MIN_PEERS = 10;

  /** Zero days per day on trail, so short and long hikes compare fairly. */
  function zeroDayRate(d) {
    return d.daysOnTrail && typeof d.totalZeroDays === 'number' ? d.totalZeroDays / d.daysOnTrail : null;
  }

  // Euros are converted at a fixed rate, only to compare spending (stored answers keep their currency).
  const EUR_TO_USD = 1.1;
  /** Trail spending per day on trail, in USD, so short and long hikes compare fairly. */
  function spendingPerDay(d) {
    if (typeof d.trailSpending !== 'number' || !d.daysOnTrail) return null;
    return (d.budgetCurrency === 'EUR' ? d.trailSpending * EUR_TO_USD : d.trailSpending) / d.daysOnTrail;
  }

  const QUITTING_ORDER = ['never', 'once_or_twice', 'several_times', 'almost_constantly'];
  function quittingLevel(d) {
    const i = QUITTING_ORDER.indexOf(d.consideredQuitting);
    return i === -1 ? null : i;
  }

  /**
   * What hikers are compared on. `value` reads the compared number (default:
   * the field) and `better` says which end is the good one.
   *   smaller / larger  results-page sentence when the hiker is below / above most peers
   *   share             short phrase for the share text, before "75% of PCT hikers" or "67%"
   *   card              label beside the percentage on the share card (the group is named once, above)
   * The results page is honest and shows every comparison in its real direction.
   * The share card and text show the hiker's best three (`highlights`), always
   * phrased the good way round, so the card is something people want to post.
   * `sameTrailOnly` comparisons are skipped when the hiker is compared with
   * everyone: pace and distance depend too much on the trail.
   */
  const COMPARISONS = [
    {
      field: 'baseWeightLbs', better: 'smaller',
      smaller: (p, g) => `Your base weight was lighter than ${p}% of ${g}.`,
      larger: (p, g) => `Your base weight was heavier than ${p}% of ${g}.`,
      card: 'carried a heavier pack', cardOther: 'carried a lighter pack'
    },
    {
      field: 'averageDailyMiles', better: 'larger', sameTrailOnly: true,
      smaller: (p, g) => `Your average pace was slower than ${p}% of ${g}.`,
      larger: (p, g) => `Your average pace was faster than ${p}% of ${g}.`,
      card: 'hiked a slower pace', cardOther: 'hiked a faster pace'
    },
    {
      field: 'totalDistanceMiles', better: 'larger', sameTrailOnly: true,
      smaller: (p, g) => `You hiked fewer miles than ${p}% of ${g}.`,
      larger: (p, g) => `You hiked further than ${p}% of ${g}.`,
      card: 'hiked fewer miles', cardOther: 'hiked further'
    },
    {
      field: 'zeroDayRate', value: zeroDayRate, better: 'smaller',
      smaller: (p, g) => `You took zero days less often than ${p}% of ${g}.`,
      larger: (p, g) => `You took zero days more often than ${p}% of ${g}.`,
      card: 'took zero days more often', cardOther: 'took zero days less often'
    },
    {
      field: 'overallEnjoymentRating', better: 'larger',
      smaller: (p, g) => `You enjoyed your hike less than ${p}% of ${g}.`,
      larger: (p, g) => `You enjoyed your hike more than ${p}% of ${g}.`,
      card: 'rated their hike lower', cardOther: 'rated their hike higher'
    },
    {
      field: 'hoursSleepPerNight', better: 'larger',
      smaller: (p, g) => `You slept less than ${p}% of ${g}.`,
      larger: (p, g) => `You slept more than ${p}% of ${g}.`,
      card: 'slept less', cardOther: 'slept more'
    },
    {
      field: 'sleepQualityRating', better: 'larger',
      smaller: (p, g) => `You rated your sleep worse than ${p}% of ${g}.`,
      larger: (p, g) => `You rated your sleep better than ${p}% of ${g}.`,
      card: 'rated their sleep lower', cardOther: 'rated their sleep higher'
    },
    {
      field: 'spendingPerDay', value: spendingPerDay, better: 'smaller',
      smaller: (p, g) => `You spent less per day than ${p}% of ${g}.`,
      larger: (p, g) => `You spent more per day than ${p}% of ${g}.`,
      card: 'spent more per day', cardOther: 'spent less per day'
    },
    {
      field: 'consideredQuitting', value: quittingLevel, better: 'smaller',
      smaller: (p, g) => `You thought about quitting less often than ${p}% of ${g}.`,
      larger: (p, g) => `You thought about quitting more often than ${p}% of ${g}.`,
      card: 'thought about quitting more often', cardOther: 'thought about quitting less often'
    },
    {
      field: 'percentHikingAlone', better: 'larger',
      smaller: (p, g) => `You spent less time hiking alone than ${p}% of ${g}.`,
      larger: (p, g) => `You spent more time hiking alone than ${p}% of ${g}.`,
      card: 'spent less time hiking alone', cardOther: 'spent more time hiking alone'
    }
  ];

  // The share card always has three stones. First the hiker's best results phrased the good way
  // round ("70% carried a heavier pack"), but only from half of the others up: "20% carried a heavier
  // pack" would mean the opposite of what it seems to say. The rest are filled with their strongest
  // other results, phrased the other way round ("77% carried a lighter pack").
  const HIGHLIGHTS = 3;
  const MIN_HIGHLIGHT_PERCENT = 50;

  // Every field the comparisons and the "every answer" table read from other hikers.
  const COMPARISON_FIELDS = ['trail', 'baseWeightLbs', 'averageDailyMiles', 'totalDistanceMiles', 'overallEnjoymentRating', 'totalZeroDays', 'daysOnTrail',
    'hoursSleepPerNight', 'sleepQualityRating', 'trailSpending', 'budgetCurrency', 'consideredQuitting',
    'totalElevationGainFt', 'week1DailyMiles', 'totalNeroDays', 'maxHeavyLoadLbs', 'shoePairsUsed', 'gearCost', 'averageCalories',
    'preTrailFitnessRating', 'percentHikingAlone', 'painkillerUse', 'preTrailWeightLbs', 'postTrailWeightLbs'];

  /**
   * Compares one record with other hikers: the same trail when there are
   * enough of them, otherwise everyone. Returns null when there are too few
   * peers to say anything meaningful.
   *
   * `items` (results page): every comparison in its real direction, strongest
   * first, each with `text`. `highlights` (share card and text): the hiker's
   * best HIGHLIGHTS categories by the share of peers they did better than
   * (any share above 0), each with `percent` and `cardLine` ("carried a heavier pack").
   * Peers with the same value count for neither side.
   *
   * @returns {{ group, peerNoun, peerCount, items: object[], highlights: object[] } | null}
   */
  function compareToPeers(record, others, options) {
    // The "Other" choices (any region) are many different trails: compared with everyone.
    // options.group 'all': compared with everyone even when the trail has enough hikers (the hiker's choice).
    const name = Schema.trailName(record.trail);
    const sameTrail = name && !(options && options.group === 'all') ? others.filter(d => d.trail === record.trail) : [];
    // group: "70% of PCT hikers" / "70% of all hikers"; peerNoun: "compared with 112 other PCT hikers" / "300 other hikers".
    let peers;
    let group;
    let peerNoun;
    const sameTrailGroup = sameTrail.length >= MIN_TRAIL_PEERS;
    if (sameTrailGroup) {
      peers = sameTrail;
      // Camino de Santiago walkers call themselves pilgrims: "70% of Camino pilgrims".
      group = peerNoun = `${name} ${record.trail === 'CDS' ? 'pilgrims' : 'hikers'}`;
    } else if (others.length >= MIN_PEERS) {
      peers = others;
      group = 'all hikers';
      peerNoun = 'hikers';
    } else {
      return null;
    }

    const items = [];
    const candidates = [];
    COMPARISONS.forEach(c => {
      if (c.sameTrailOnly && !sameTrailGroup) return;
      const read = c.value || (d => d[c.field]);
      const mine = read(record);
      if (typeof mine !== 'number' || !Number.isFinite(mine)) return;
      const values = peers.map(read).filter(v => typeof v === 'number' && Number.isFinite(v));
      if (values.length < (sameTrailGroup ? MIN_TRAIL_PEERS : MIN_PEERS)) return;

      const above = percent(values.filter(v => v > mine).length, values.length);
      const below = percent(values.filter(v => v < mine).length, values.length);
      if (above >= below && above > 0) items.push({ field: c.field, percent: above, text: c.smaller(above, group) });
      else if (below > above) items.push({ field: c.field, percent: below, text: c.larger(below, group) });

      const good = c.better === 'smaller' ? above : below;
      const other = c.better === 'smaller' ? below : above;
      candidates.push({ field: c.field, percent: good, cardLine: c.card, other: { field: c.field, percent: other, cardLine: c.cardOther } });
    });

    items.sort((a, b) => b.percent - a.percent);
    // Stable sorts: equal shares keep the order of COMPARISONS.
    const byShare = (a, b) => b.percent - a.percent;
    const best = candidates.filter(c => c.percent >= MIN_HIGHLIGHT_PERCENT).sort(byShare).slice(0, HIGHLIGHTS);
    const fill = candidates.filter(c => !best.includes(c))
      .map(c => (c.other.percent > c.percent ? c.other : c))
      .filter(c => c.percent > 0) // equal to everyone: nothing to say
      .sort(byShare).slice(0, HIGHLIGHTS - best.length);
    const highlights = best.concat(fill).map(({ field, percent, cardLine }) => ({ field, percent, cardLine }));
    return candidates.length ? { group, peerNoun, peerCount: peers.length, items, highlights } : null;
  }

  // --- Every answer compared: the table on the thank-you page ------------------

  const PAINKILLER_ORDER = ['never', 'sometimes', 'daily'];
  const ordinal = (field, order) => d => { const i = order.indexOf(d[field]); return i === -1 ? null : i; };
  const per100Days = field => d => (d.daysOnTrail && typeof d[field] === 'number' ? (d[field] / d.daysOnTrail) * 100 : null);
  const toUsd = (amount, currency) => (currency === 'EUR' ? amount * EUR_TO_USD : amount);
  const weightChange = d => (typeof d.postTrailWeightLbs === 'number' && typeof d.preTrailWeightLbs === 'number' ? d.postTrailWeightLbs - d.preTrailWeightLbs : null);

  function money(amount, currency) {
    if (typeof amount !== 'number') return null;
    const n = Math.round(amount).toLocaleString('en-US');
    return currency === 'EUR' ? `€${n}` : `$${n}`;
  }

  /**
   * The rows of the "every answer" table: each numeric answer, compared with
   * the same trail and with everyone. `value` reads the compared number
   * (default: the field), `words` phrase a lower / higher value, and `show`
   * writes the hiker's own answer (in their units and currency).
   */
  const TABLE_ROWS = [
    { key: 'totalDistanceMiles', label: 'Total distance', words: ['Shorter than', 'Longer than'], unit: 'mi' },
    { key: 'daysOnTrail', label: 'Days on trail', words: ['Fewer days than', 'More days than'], show: d => (d.daysOnTrail ? `${d.daysOnTrail} days` : null) },
    { key: 'totalElevationGainFt', label: 'Elevation gain', words: ['Less climbing than', 'More climbing than'], unit: 'ft' },
    { key: 'averageDailyMiles', label: 'Average daily distance', words: ['Slower than', 'Faster than'], unit: 'mi/day' },
    { key: 'week1DailyMiles', label: 'First-week daily distance', words: ['Slower start than', 'Faster start than'], unit: 'mi/day' },
    { key: 'zeroDaysPer100', label: 'Zero days per 100 days', value: per100Days('totalZeroDays'), words: ['Fewer than', 'More than'] },
    { key: 'neroDaysPer100', label: 'Nero days per 100 days', value: per100Days('totalNeroDays'), words: ['Fewer than', 'More than'] },
    { key: 'baseWeightLbs', label: 'Base weight', words: ['Lighter than', 'Heavier than'], unit: 'lb' },
    { key: 'maxHeavyLoadLbs', label: 'Heaviest pack', words: ['Lighter than', 'Heavier than'], unit: 'lb' },
    { key: 'shoePairsUsed', label: 'Pairs of shoes', words: ['Fewer than', 'More than'] },
    {
      key: 'gearCost', label: 'Gear cost', words: ['Cheaper than', 'More expensive than'],
      value: d => (typeof d.gearCost === 'number' ? toUsd(d.gearCost, d.budgetCurrency) : null),
      show: d => money(d.gearCost, d.budgetCurrency)
    },
    {
      key: 'spendingPerDay', label: 'Spent per day on trail', words: ['Less than', 'More than'], value: spendingPerDay,
      show: d => (typeof d.trailSpending === 'number' && d.daysOnTrail ? money(d.trailSpending / d.daysOnTrail, d.budgetCurrency) : null)
    },
    { key: 'averageCalories', label: 'Calories per day', words: ['Fewer than', 'More than'] },
    { key: 'hoursSleepPerNight', label: 'Hours of sleep per night', words: ['Less than', 'More than'], show: d => (typeof d.hoursSleepPerNight === 'number' ? `${d.hoursSleepPerNight} h` : null) },
    { key: 'sleepQualityRating', label: 'Sleep quality', words: ['Worse than', 'Better than'], suffix: ' / 10' },
    { key: 'preTrailFitnessRating', label: 'Fitness before the hike', words: ['Lower than', 'Higher than'], suffix: ' / 10' },
    { key: 'percentHikingAlone', label: 'Time hiking alone', words: ['Less than', 'More than'], suffix: '%' },
    {
      key: 'consideredQuitting', label: 'Thoughts of quitting', words: ['Less often than', 'More often than'], value: quittingLevel,
      show: d => ({ never: 'Never', once_or_twice: 'Once or twice', several_times: 'Several times', almost_constantly: 'Almost constantly' })[d.consideredQuitting] || null
    },
    {
      key: 'painkillerUse', label: 'Painkiller use', words: ['Less often than', 'More often than'], value: ordinal('painkillerUse', PAINKILLER_ORDER),
      show: d => ({ never: 'Never', sometimes: 'Sometimes', daily: 'Daily' })[d.painkillerUse] || null
    },
    {
      key: 'weightChange', label: 'Body weight change', value: weightChange,
      words: d => (weightChange(d) > 0 ? ['Gained less than', 'Gained more than'] : ['Lost more than', 'Lost less than']),
      show: (d, metric) => {
        const v = weightChange(d);
        if (v === null) return null;
        return `${v > 0 ? '+' : ''}${metric ? `${round1(v * 0.45359237)} kg` : `${round1(v)} lb`}`;
      }
    },
    { key: 'overallEnjoymentRating', label: 'Enjoyment', words: ['Lower than', 'Higher than'], suffix: ' / 10' }
  ];

  /** The hiker's own answer for a table row, in their units; null if not answered or "Don't know". */
  function tableValueText(row, record, unitSystem) {
    const metric = unitSystem === 'metric';
    if (row.show) return row.show(record, metric);
    const v = row.value ? row.value(record) : record[row.key];
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    if (row.unit) {
      const u = Schema.UNITS[row.unit];
      return metric ? `${Schema.toMetric(v, row.unit).toLocaleString('en-US')} ${u.metric}` : `${round1(v).toLocaleString('en-US')} ${u.label}`;
    }
    return `${round1(v).toLocaleString('en-US')}${row.suffix || ''}`;
  }

  /** One cell: { percent, lower } or { status: 'few' | 'same' }; null when the hiker has no value. */
  function tableCell(read, mine, group, min) {
    if (typeof mine !== 'number' || !Number.isFinite(mine)) return null;
    const values = group.map(read).filter(v => typeof v === 'number' && Number.isFinite(v));
    if (values.length < min) return { status: 'few' };
    const above = percent(values.filter(v => v > mine).length, values.length);
    const below = percent(values.filter(v => v < mine).length, values.length);
    if (!above && !below) return { status: 'same' };
    return above >= below ? { percent: above, lower: true } : { percent: below, lower: false };
  }

  /** The words for a cell: "Lighter than 70%", "Same as everyone", "Not enough hikers yet" or "–". */
  function tableCellText(row, cell, record) {
    if (!cell) return '–';
    if (cell.status === 'few') return 'Not enough hikers yet';
    if (cell.status === 'same') return 'Same as everyone';
    const words = typeof row.words === 'function' ? row.words(record || {}) : row.words;
    return `${words[cell.lower ? 0 : 1]} ${cell.percent}%`;
  }

  /**
   * Every answer compared with the same trail and with everyone, for the
   * "How you compare on every answer" table. The trail column is null for the
   * "Other" trails. Peers with the same value count for neither side.
   */
  function compareAll(record, others) {
    const name = Schema.trailName(record.trail);
    const sameTrail = name ? others.filter(d => d.trail === record.trail) : null;
    const rows = TABLE_ROWS.map(row => {
      const read = row.value || (d => d[row.key]);
      const mine = read(record);
      return {
        key: row.key,
        trail: sameTrail ? tableCell(read, mine, sameTrail, MIN_TRAIL_PEERS) : null,
        all: tableCell(read, mine, others, MIN_PEERS)
      };
    });
    return { trailName: name, trailCount: sameTrail ? sameTrail.length : null, allCount: others.length, rows };
  }

  return { compareToPeers, COMPARISON_FIELDS, HIGHLIGHTS, MIN_HIGHLIGHT_PERCENT, MIN_TRAIL_PEERS, MIN_PEERS,
    compareAll, TABLE_ROWS, tableValueText, tableCellText };
});
