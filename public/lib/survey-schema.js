/**
 * Survey schema: the single source of truth for every survey field.
 *
 * Loaded in two places:
 *   - the browser (as window.SurveySchema) to build the payload, convert units
 *     and validate each wizard step;
 *   - Node (require) by the Netlify functions, export, seed and docs scripts.
 *
 * Adding a field here makes it flow through validation, storage, the CSV
 * export and the data dictionary automatically. The form input itself still
 * has to be added to public/index.html (test/html-sync.test.js checks that).
 *
 * Storage conventions:
 *   - Numbers are stored in imperial units; fields with `metricName` also get
 *     a metric copy (e.g. heightInches + heightCm).
 *   - Every question must be answered (fields are required unless marked
 *     `optional`); the wizard does not continue until they are. Questions
 *     marked `allowUnknown` can be answered "Don't know": the value is null
 *     and the field name is listed in `unknownAnswers`.
 *   - null / [] means "does not apply": conditional fields (`when`) whose
 *     condition is false, e.g. week 3 mileage for a two-week hike. Never 0 or a guess.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SurveySchema = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Published in the data dictionary and on the dataset page. Newest first.
  const CHANGELOG = [
    { version: '1.17.0', date: '2026-12-14', changes: [
      'illnessTypes: heat_illness ("Heat illness") is now dehydration_or_heat_illness ("Dehydration / heat illness"), so dehydration has an answer and is not counted as other. No hike had picked heat_illness, so no stored answer changes.'
    ] },
    { version: '1.16.0', date: '2026-12-13', changes: [
      'New column firstInjury: which of the injuryLocations came first, so injuryMilestoneMiles (the distance of the first injury) has a kind. Asked only when two or more kinds were picked ("Which one came first?"); with one kind it is that one. null when there was no injury. New column firstInjuryDerived: false when the hiker answered the question, true when firstInjury was filled in from the only kind picked.',
      'New question trainingHoursPerWeek: about how many hours a week the hiker trained (cardio and strength together), next to trainingFocus, which only gives the mix. Asked when trainedBeforeHike is true; "Don\'t know" allowed. null for hikes before 1.16.0.',
      'hikeYear is no longer asked: it is the year of the start date. Before, it was its own question (the start date could be a year off); in every hike collected before 1.16.0 it matched the start date\'s year.',
      'Hikes collected before 1.16.0 were never asked. Those with one kind of injury have firstInjury set to it, with firstInjuryDerived true; those with several kinds (2 of the 11 injured hikes collected before) have both null.',
      'gearCost is now asked in the gear step (step 3) instead of next to trailSpending. budgetCurrency stays in step 2 and is unchanged: required when either amount is given, null when both are "Don\'t know".',
      'waterFiltration: uv_purifier is no longer an allowed value. It was never offered in the form, so no hike has it; UV used as a backup is part of combination.',
    ] },
    { version: '1.15.0', date: '2026-12-08', changes: ['trail can be Manaslu (the Manaslu Circuit in Nepal; directions CCW or CW, dates by month like other small trails).'] },
    { version: '1.14.0', date: '2026-12-07', changes: [
      'Each hike is one continuous trip: start and end at most a year apart. A section hike over several years is answered for one section. One hike collected before spanned six years (2017 to 2023, a section hike) and was removed from the dataset, since its days, pace and other answers mixed several trips. Hikes spanning more than a year are also left out of the Insights charts and the comparisons.'
    ] },
    { version: '1.13.0', date: '2026-12-07', changes: [
      'priorExperience: previous_thru_hike now means a finished thru-hike of 400+ miles (before 1.13.0: 500+ miles), and multi_week_trips trips of a week or more below 400 miles (before: trips of 1 to 3 weeks). Hikes collected before keep their answers, so before 1.13.0 previous_thru_hike means 500+ miles.',
      'totalNeroDays: the survey now adds that a short day with a huge climb is not a nero day (a clarification; the 10 mi / 16 km guide is unchanged).',
      'direction: the "Other" trail choices also offer CW/CCW, for loops.',
      'sleepLocation: huts_refuges is now shown as "Huts, refuges or hotels" (before: "Huts, refuges or shelters"), so trail shelters are not counted as huts.',
      'plannedDistanceMiles: at least 70 mi, the survey\'s minimum for a long-distance hike. Hikes collected before may have planned less.',
      'sleepQualityRating: now 1 to 10, like the other ratings (before 1.13.0: 0 to 10; no hike had answered 0, so no stored value changed). If hikers placed their sleep at the same spot on the scale, an older answer v corresponds to about 1 + 0.9 × v now (7 becomes 7.3, 5 becomes 5.5, 10 stays 10), so older answers may read up to about 0.3 lower for typical ratings around 7. This is an estimate: hikers also go by the scale\'s end labels.',
      'priorExperience: weekend_trips now reads "Trips of 2 to 4 days" (before: "Several trips of 2 to 4 days"), so a single such trip fits too.',
      'injuryMilestoneMiles: the survey now asks about the first injury when there were several (before 1.13.0 the question did not say which; 2 of the 5 hikes with an injury listed more than one).'
    ] },
    { version: '1.12.0', date: '2026-11-30', changes: [
      'Distances, daily distances, weights and height are stored with 2 decimals (before: 1), so a number entered in metric converts back to exactly what the hiker typed. Elevation gain stays in whole feet; its metric copy totalElevationGainM is in whole metres (before: 0.1 m, e.g. 9999.9 for 10000). Hikes collected before keep their values.'
    ] },
    { version: '1.11.0', date: '2026-11-26', changes: [
      'trail can be ECT (the Eastern Continental Trail, Key West to eastern Canada, NOBO or SOBO), with dates by month like other small trails. Hikes collected before stay as they were answered.'
    ] },
    { version: '1.10.0', date: '2026-11-24', changes: [
      'trail can be one of 7 more trails, with dates by month like other small trails. In Oregon: OCT (Oregon Coast Trail, SOBO or NOBO), ODT (Oregon Desert Trail, EABO or WEBO) and Blue Mountains Trail (Joseph to John Day, WEBO, or EABO the other way). In the Middle East: Jordan Trail (Umm Qais to Aqaba, SOBO or NOBO). In Africa, which had only Other Africa before: Drakensberg (the Drakensberg Grand Traverse, Sentinel to Bushman\'s Nek, SOBO or NOBO), Wild Coast (Port Edward to the Kei River, SOBO or NOBO) and GTAM (the Grand Atlas Traverse in Morocco, M\'Goun to Toubkal, WEBO or EABO).'
    ] },
    { version: '1.9.0', date: '2026-11-23', changes: [
      'New question plannedDistanceMiles (with plannedDistanceKm): how far the hiker planned to hike, rounded like totalDistanceMiles. New column plannedDistanceDerived: false when the hiker answered the question.',
      'Hikes collected before 1.9.0 were never asked. For the finished ones (continuous or flip-flop) the planned distance was set to the distance hiked, with plannedDistanceDerived true; for the others both are null.',
      'Consent version 5: the privacy page covers the planned distance.'
    ] },
    { version: '1.8.0', date: '2026-11-23', changes: [
      'Torres del Paine also offers CW (the park only allows CCW today), and the Everest Base Camp trek also CW and CCW (its loop variants).',
      'direction is only the way the hike went (for a flip-flop: the direction it started in). Flip-flop and Section are no longer directions; they were asked twice, here and in completionStatus (flip_flop, section_hike), which now holds them alone. No hike in the dataset used them as a direction.'
    ] },
    { version: '1.7.0', date: '2026-11-23', changes: [
      'trail can be one of 18 more trails, all with dates by month like other small trails. North America: NCT (North Country Trail), GDT (Great Divide Trail, Canada), Bruce Trail (Canada), MST (Mountains-to-Sea Trail). Europe: HRP (Haute Route Pyrénées), GR5 (Lake Geneva to Nice), E5 (the Alpine crossing, Oberstdorf to Meran), Pennine Way, SWCP (South West Coast Path), Cape Wrath (Cape Wrath Trail), Via Dinarica. Middle East: INT (Israel National Trail), Lycian Way. Asia: EBC (Everest Base Camp trek), Shikoku (the 88-temple pilgrimage). Oceania: Bibbulmun (Bibbulmun Track), Larapinta (Larapinta Trail). Central and South America: Torres del Paine (the O Circuit).',
      'Every home region has its own "Other": trail can be Other Latin America, Other Africa, Other Middle East, Other Asia or Other Oceania, next to Other North America and Other Europe. "Other" (an unlisted trail anywhere else) is no longer offered; no hike in the dataset used it.',
      'direction can be OUT_AND_BACK (the Everest Base Camp trek). Torres del Paine is CCW only (the park allows only that direction).'
    ] },
    { version: '1.6.0', date: '2026-11-07', changes: [
      'New question urinationAids (urination device, reusable urine cloth, neither, prefer not to say), asked when biologicalSex is female or prefer_not_to_say; [] otherwise and for hikes before 1.6.0.',
      'illnessTypes can be urinary_tract_infection.'
    ] },
    { version: '1.5.0', date: '2026-11-05', changes: ['trail can be GSB (the Main Beskid Trail in Poland, directions EABO or WEBO, dates by month like other small trails). Added from a hiker\'s trail suggestion.'] },
    { version: '1.4.0', date: '2026-11-04', changes: ['trail can be GR11 (the Spanish Pyrenees, directions EABO or WEBO) or Cumbria Way (England, NOBO or SOBO); both dates by month like other small trails. Added from hikers\' trail suggestions.'] },
    { version: '1.3.0', date: '2026-11-03', changes: ['cookSystem can be huts_restaurants (ate at huts, refuges, guesthouses or restaurants on most days); the question now asks what hikers did on most days. Before 1.3.0 such hikers had to pick one of the other answers.', 'cookSystem hybrid now means switching between a stove and going without one (cold soaking or dry food); before 1.3.0 the form only mentioned a stove and cold soaking.'] },
    { version: '1.2.0', date: '2026-11-02', changes: ['trail can be Annapurna (the Annapurna Circuit in Nepal; directions CCW or CW, dates by month like other small trails).'] },
    {
      version: '1.1.0', date: '2026-10-17',
      changes: [
        'totalBudget is replaced by two questions: trailSpending (on and during the trail, without travel to and from it and without gear) and gearCost (all gear the hiker carried, including gear they already owned). Add them up for the old total.',
        'The three records collected under 1.0.0 were moved to the new columns with the split their hikers gave.',
        'Consent version 2: the privacy page lists the gear cost.'
      ]
    },
    { version: '1.0.0', date: '2026-10-17', changes: ['First public version.'] }
  ];
  const SCHEMA_VERSION = CHANGELOG[0].version;
  // The earliest hike the survey takes (the start date's year).
  const MIN_HIKE_YEAR = 1970;

  const MAX_DAILY_MILES = 100;

  // Canonical (stored) unit -> metric unit and multiplication factor.
  const UNITS = {
    in: { label: 'in', metric: 'cm', factor: 2.54 },
    lb: { label: 'lbs', metric: 'kg', factor: 0.45359237 },
    mi: { label: 'mi', metric: 'km', factor: 1.60934 },
    ft: { label: 'ft', metric: 'm', factor: 0.3048, metricDecimals: 0 }, // whole feet stored: whole metres shown
    'mi/day': { label: 'mi/day', metric: 'km/day', factor: 1.60934 }
  };

  const TRAILS = [
    'PCT', 'AT', 'CDT', 'CT', 'AZT', 'JMT', 'TRT', 'PNT', 'Long Trail', 'Hayduke', 'FT', 'IAT', 'BMT', 'SHT',
    'NCT', 'GDT', 'Bruce Trail', 'MST', 'OCT', 'ODT', 'Blue Mountains Trail', 'ECT',
    'CDS', 'TMB', 'WHW', 'GR20', 'GR10', 'GR11', 'HEX', 'VIA', 'AV1', 'KUN', 'GSB', 'C2C', 'Cumbria Way',
    'HRP', 'GR5', 'E5', 'Pennine Way', 'SWCP', 'Cape Wrath', 'Via Dinarica',
    'INT', 'Lycian Way', 'Jordan Trail', 'Drakensberg', 'Wild Coast', 'GTAM', 'Annapurna', 'Manaslu', 'EBC', 'Shikoku', 'TA', 'Bibbulmun', 'Larapinta', 'Torres del Paine',
    // An unlisted trail, by region (the regions of the home region question; Europe is one, as before 1.7.0).
    'Other North America', 'Other Latin America', 'Other Europe', 'Other Africa', 'Other Middle East', 'Other Asia', 'Other Oceania'
  ];

  // Short names for prose ("Camino hikers", "my 2025 Te Araroa thru-hike").
  const TRAIL_NAMES = {
    PCT: 'PCT', AT: 'AT', CDT: 'CDT', CT: 'Colorado Trail', AZT: 'Arizona Trail', JMT: 'JMT', TRT: 'Tahoe Rim Trail',
    PNT: 'PNT', 'Long Trail': 'Long Trail', Hayduke: 'Hayduke', CDS: 'Camino', TMB: 'Tour du Mont Blanc',
    WHW: 'West Highland Way', GR20: 'GR20', TA: 'Te Araroa', KUN: 'Kungsleden', C2C: 'Coast to Coast', SHT: 'Superior Hiking Trail',
    GR10: 'GR10', HEX: 'Hexatrek', VIA: 'Via Alpina', AV1: 'Alta Via 1', FT: 'Florida Trail', IAT: 'Ice Age Trail', BMT: 'Benton MacKaye Trail',
    Annapurna: 'Annapurna Circuit', Manaslu: 'Manaslu Circuit', GR11: 'GR11', 'Cumbria Way': 'Cumbria Way', GSB: 'Main Beskid Trail',
    NCT: 'North Country Trail', GDT: 'Great Divide Trail', 'Bruce Trail': 'Bruce Trail', MST: 'Mountains-to-Sea Trail',
    OCT: 'Oregon Coast Trail', ODT: 'Oregon Desert Trail', 'Blue Mountains Trail': 'Blue Mountains Trail', ECT: 'Eastern Continental Trail',
    'Jordan Trail': 'Jordan Trail', Drakensberg: 'Drakensberg Grand Traverse', 'Wild Coast': 'Wild Coast', GTAM: 'Grand Atlas Traverse',
    HRP: 'HRP', GR5: 'GR5', E5: 'E5', 'Pennine Way': 'Pennine Way', SWCP: 'South West Coast Path', 'Cape Wrath': 'Cape Wrath Trail',
    'Via Dinarica': 'Via Dinarica', INT: 'Israel National Trail', 'Lycian Way': 'Lycian Way', EBC: 'Everest Base Camp trek',
    Shikoku: 'Shikoku pilgrimage', Bibbulmun: 'Bibbulmun Track', Larapinta: 'Larapinta Trail', 'Torres del Paine': 'Torres del Paine O Circuit'
  };

  /**
   * Which ways a trail can be hiked: the main directions offered in the form.
   * East-west trails, loops and the Camino have their own, the "Other" choices
   * offer both NOBO/SOBO and EABO/WEBO, and everything else is NOBO/SOBO.
   * Flip-flops and section hikes are outcomes (completionStatus), not directions.
   */
  const ANY_COMPASS_DIRECTION = ['NOBO', 'SOBO', 'EABO', 'WEBO', 'CW', 'CCW']; // CW/CCW for loops (from 1.13.0)
  const TRAIL_DIRECTIONS = {
    PNT: ['WEBO', 'EABO'], C2C: ['EABO', 'WEBO'], GR10: ['EABO', 'WEBO'], GR11: ['EABO', 'WEBO'], GSB: ['EABO', 'WEBO'], VIA: ['WEBO', 'EABO'], IAT: ['WEBO', 'EABO'],
    Hayduke: ['WEBO', 'EABO'], // Arches to Zion
    Annapurna: ['CCW', 'CW'], // usually counter-clockwise, Besisahar over the Thorong La to Jomsom
    Manaslu: ['CCW', 'CW'], // usually counter-clockwise, up the Budhi Gandaki and over the Larkya La to Dharapani
    TMB: ['CCW', 'CW'], TRT: ['CW', 'CCW'],
    CDS: ['TO_SANTIAGO', 'FROM_SANTIAGO'],
    // Added in 1.7.0, the usual direction first.
    NCT: ['WEBO', 'EABO'], MST: ['EABO', 'WEBO'], // Clingmans Dome to the Outer Banks
    HRP: ['EABO', 'WEBO'], // Hendaye to Banyuls
    GR5: ['SOBO', 'NOBO'], E5: ['SOBO', 'NOBO'], // Lake Geneva to Nice; Oberstdorf to Meran
    SWCP: ['CW', 'CCW'], // round the south-west peninsula, Minehead to Poole is clockwise
    'Lycian Way': ['EABO', 'WEBO'], // Fethiye towards Antalya
    // Added in 1.10.0.
    OCT: ['SOBO', 'NOBO'], // most go south, with the summer wind behind them
    ODT: ['EABO', 'WEBO'], // the Oregon Badlands near Bend to Lake Owyhee
    'Blue Mountains Trail': ['WEBO', 'EABO'], // a one-way spiral from Joseph to John Day, which lies west of it
    'Jordan Trail': ['SOBO', 'NOBO'], // Umm Qais to Aqaba
    Drakensberg: ['SOBO', 'NOBO'], // Sentinel to Bushman's Nek
    'Wild Coast': ['SOBO', 'NOBO'], // Port Edward to the Kei River
    GTAM: ['WEBO', 'EABO'], // the M'Goun to Toubkal
    // Added in 1.11.0.
    ECT: ['NOBO', 'SOBO'], // Key West to Cap Gaspé or Newfoundland
    INT: ['SOBO', 'NOBO'], Bibbulmun: ['SOBO', 'NOBO'], // Dan to Eilat; Kalamunda to Albany
    Larapinta: ['WEBO', 'EABO'], // Alice Springs to Mount Sonder
    EBC: ['OUT_AND_BACK', 'CW', 'CCW'], // usually there and back the same way; the Gokyo and Three Passes variants are loops
    Shikoku: ['CW', 'CCW'], // clockwise is the traditional way
    'Torres del Paine': ['CCW', 'CW'], // the park only allows counter-clockwise today; clockwise in case that changes
    'Other North America': ANY_COMPASS_DIRECTION, 'Other Latin America': ANY_COMPASS_DIRECTION, 'Other Europe': ANY_COMPASS_DIRECTION,
    'Other Africa': ANY_COMPASS_DIRECTION, 'Other Middle East': ANY_COMPASS_DIRECTION, 'Other Asia': ANY_COMPASS_DIRECTION, 'Other Oceania': ANY_COMPASS_DIRECTION
  };
  const DIRECTION_LABELS = {
    NOBO: ['NOBO', 'Northbound'], SOBO: ['SOBO', 'Southbound'],
    EABO: ['EABO', 'Eastbound'], WEBO: ['WEBO', 'Westbound'],
    CW: ['Clockwise', 'Loop'], CCW: ['Counter-clockwise', 'Loop'],
    TO_SANTIAGO: ['To Santiago', 'Towards the cathedral'], FROM_SANTIAGO: ['From Santiago', 'Away from it'],
    OUT_AND_BACK: ['Out and back', 'The same way back']
  };
  function directionsFor(trail) {
    return TRAIL_DIRECTIONS[trail] || ['NOBO', 'SOBO'];
  }

  /** Display name of a trail code; null for the "Other" choices (custom trail names are not collected). */
  function trailName(code) {
    if (!code || String(code).startsWith('Other')) return null;
    return TRAIL_NAMES[code] || code || null;
  }

  const COMPLETION_LABELS = {
    continuous_purist: 'Continuous hike',
    flip_flop: 'Flip-flop, every mile',
    skipped_sections: 'Skipped parts',
    section_hike: 'Section hike',
    quit_early: 'Ended early'
  };

  // Statuses for which the hiker is asked why they left, skipped or flipped.
  const STATUSES_WITH_QUIT_REASON = ['quit_early', 'flip_flop', 'skipped_sections'];
  // Statuses counted as "completed" (every mile hiked) in the public stats.
  const COMPLETED_STATUSES = ['continuous_purist', 'flip_flop'];

  // Short labels for charts; the form shows longer ones.
  const INJURY_LABELS = {
    knee_it_band: 'Knee / IT band',
    plantar_fasciitis_foot: 'Plantar fasciitis / foot',
    shin_splints: 'Shin splints',
    stress_fracture: 'Stress fracture',
    achilles_tendon: 'Achilles tendonitis',
    ankle_sprain: 'Ankle sprain',
    extensor_tendonitis: 'Extensor tendonitis',
    foot_numbness_nerve: 'Foot numbness / nerve',
    hip_flexor: 'Hip / hip flexor',
    back_spine: 'Back / spine',
    fall_trauma: 'Fall or trauma',
    blisters_severe: 'Severe blisters',
    other: 'Other'
  };
  const INJURY_LOCATIONS = Object.keys(INJURY_LABELS);

  const ILLNESS_TYPES = [
    'norovirus_gi', 'giardia', 'cold_flu_respiratory', 'covid', 'tick_borne', 'dehydration_or_heat_illness', 'hypothermia', 'altitude_sickness', 'urinary_tract_infection', 'other'
  ];

  const HOME_REGIONS = [
    'north_america', 'latin_america', 'western_europe', 'eastern_europe', 'africa', 'middle_east', 'asia', 'oceania'
  ];

  /**
   * The busiest trails in the survey, with starts bunched into a main season
   * (some see a few hundred thru-hikers a year, most far more). On these, a start week
   * plus age band, sex and region still matches many hikers, so dates are
   * published as ISO weeks. Every other trail (and the "Other" choices) is published with
   * month precision, distance rounded to 10 mi and days on trail rounded to
   * whole weeks, so a hike can't be singled out among a few dozen hikers.
   */
  const POPULAR_TRAILS = ['PCT', 'AT', 'CDT', 'CT', 'AZT', 'JMT', 'Long Trail', 'CDS', 'TMB', 'WHW', 'GR20', 'TA'];

  // Version of the consent text shown before the survey; stored with each record.
  const CONSENT_VERSION = '6';

  /**
   * Field definitions, in storage / CSV column order.
   *
   *   name        property name
   *   label       human label used in error messages and the data dictionary
   *   type        'enum' | 'number' | 'integer' | 'boolean' | 'string' | 'date' | 'enumArray'
   *   step        wizard step (1-5) the question is on; omitted for derived fields
   *   input       id of the form element holding the answer
   *   optional    true if the question may be left blank (default: required)
   *   question    the exact question shown in the form (data dictionary)
   *   questionFrom for a derived column, the asked field whose question it answers
   *   requiredMessage  error shown when the answer is missing
   *   allowUnknown     the hiker may answer "Don't know" (hard-to-remember numbers)
   *   when        function (data) => boolean; when false the question is not asked
   *               and stored empty; when true it is required like any other
   *   store       false for answers that are validated and used for derived
   *               values but never stored or published (exact dates, exact age)
   *   publish     function (value, data) => stored value (coarsening)
   *   min/max     numeric bounds in the stored unit (max may be a function)
   *   values      allowed values for enum / enumArray
   *   unit        stored unit (key of UNITS); the form converts metric input
   *   metricName  name of the extra metric column written next to this one
   *   decimals    rounding when stored (number default 1, integer 0)
   *   check       function (value, data, ctx) => error message | null
   *   derived     function (data, ctx) => value, computed instead of asked
   *   notAsked    filled in by the form itself (e.g. from the dates), so it has no question
   *   role        ML role, shown in the data dictionary
   */
  const FIELDS = [
    // --- Consent (asked before step 1, never stored itself) ---
    {
      name: 'consent', question: 'I am 18 or older and I agree that my answers, including health information, are stored and published as an open dataset as described above and on the privacy page.', label: 'Consent', type: 'boolean', store: false,
      requiredMessage: 'Please confirm that you are 18 or older and agree to how your answers are published',
      check: value => (value === true ? null : 'Please confirm that you are 18 or older and agree to how your answers are published')
    },
    {
      name: 'consentVersion', label: 'Consent version', type: 'string', role: 'Metadata',
      derived: d => (d.consent === true ? CONSENT_VERSION : null),
      description: 'Version of the consent text the hiker agreed to before starting.'
    },

    // --- Pillar 1: Trail & journey metadata ---
    {
      name: 'trail', question: 'Which long-distance trail did you hike?', label: 'Trail', type: 'enum', step: 1, input: 'field-trail', values: TRAILS, role: 'Categorical feature',
      description: 'The "Other …" values are unlisted trails in that region (the regions of homeRegion, with Europe as one). "Other" (an unlisted trail anywhere else) was offered before 1.7.0.'
    },
    {
      name: 'hikeYear', label: 'Year of the hike', type: 'integer', role: 'Temporal feature',
      derived: d => Number(d.startDate.slice(0, 4)),
      description: 'The year the hike started, from the start date (before 1.16.0 asked as its own question; it matched the start date\'s year in every hike collected).'
    },
    {
      name: 'direction', question: 'Direction', label: 'Direction', type: 'enum', step: 1, input: 'field-direction',
      values: Object.keys(DIRECTION_LABELS), role: 'Categorical feature',
      check: (value, d) => (directionsFor(d.trail).includes(value)
        ? null : 'Please pick a direction for this trail'),
      description: 'NOBO/SOBO on most trails; EABO/WEBO on east-west trails; CW/CCW on loops, the Annapurna and Manaslu Circuits, the South West Coast Path and Torres del Paine; TO_SANTIAGO/FROM_SANTIAGO on the Camino; OUT_AND_BACK (or CW/CCW for its loop variants) on the Everest Base Camp trek; the "Other" trail choices offer NOBO/SOBO, EABO/WEBO and (from 1.13.0) CW/CCW. For a flip-flop, the direction it started in. Before 1.8.0 it could also be Flip-flop or Section (no hike used them).'
    },
    {
      name: 'startDate', question: 'Start date', label: 'Start date', type: 'date', step: 1, input: 'field-startDate', store: false,
      check: value => (Number(value.slice(0, 4)) < MIN_HIKE_YEAR ? `Start date must be in ${MIN_HIKE_YEAR} or later` : null)
    },
    {
      name: 'endDate', question: 'End date (finish, or the day you left)', label: 'End date', type: 'date', step: 1, input: 'field-endDate', store: false,
      check: (value, d, ctx) => {
        if (d.startDate && value < d.startDate) return 'End date cannot be before the start date';
        // One row is one continuous trip (from 1.14.0): a section hike over several years is answered for one section.
        if (d.startDate && daysOnTrail(d.startDate, value) > MAX_TRIP_DAYS) {
          return 'Please describe one continuous trip. If you hiked this trail in sections over several years, choose one section, for example your longest, and answer for that trip.';
        }
        // The survey is about finished (or abandoned) hikes. One day of slack for time zones.
        const latest = new Date(ctx.now.getTime() + 86400000).toISOString().slice(0, 10);
        return value > latest ? 'End date cannot be in the future' : null;
      }
    },
    {
      name: 'datePrecision', label: 'Date precision', type: 'enum', values: ['week', 'month'], role: 'Metadata',
      derived: d => datePrecision(d.trail),
      description: '"week" on popular trails, "month" on small trails and the "Other" choices (see the privacy page).'
    },
    {
      name: 'startWeek', questionFrom: 'startDate', label: 'Start week', type: 'string', role: 'Temporal feature',
      derived: d => (datePrecision(d.trail) === 'week' ? isoWeek(d.startDate) : null),
      description: 'ISO 8601 week of the start date (e.g. 2025-W16). Null when datePrecision is "month".'
    },
    {
      name: 'startMonth', questionFrom: 'startDate', label: 'Start month', type: 'string', role: 'Temporal feature',
      derived: d => d.startDate.slice(0, 7),
      description: 'Month of the start date (YYYY-MM).'
    },
    {
      name: 'endWeek', questionFrom: 'endDate', label: 'End week', type: 'string', role: 'Temporal feature',
      derived: d => (datePrecision(d.trail) === 'week' ? isoWeek(d.endDate) : null),
      description: 'ISO 8601 week of the end date. Null when datePrecision is "month".'
    },
    {
      name: 'endMonth', questionFrom: 'endDate', label: 'End month', type: 'string', role: 'Temporal feature',
      derived: d => d.endDate.slice(0, 7),
      description: 'Month of the end date (YYYY-MM).'
    },
    {
      name: 'daysOnTrail', label: 'Days on trail', type: 'integer', role: 'Continuous feature',
      derived: d => publishedDays(d),
      description: 'Start and end date inclusive. Rounded to whole weeks when datePrecision is "month". From 1.14.0 at most a year (one continuous trip).'
    },
    {
      name: 'monthsSinceTrail', label: 'Months since leaving the trail', type: 'integer', role: 'Recency-bias control',
      derived: (d, ctx) => monthsBetween(d.endDate, ctx.now.toISOString().slice(0, 10)),
      description: 'Whole months from the end date to the submission date.'
    },
    {
      name: 'plannedDistanceMiles', decimals: 2, question: 'How far did you plan to hike? (miles or km)', label: 'Planned distance', type: 'number', step: 1, input: 'field-plannedDistance',
      min: 70, max: 10000, unit: 'mi', metricName: 'plannedDistanceKm', role: 'Continuous feature', // the survey is for hikes of 70+ mi (from 1.13.0)
      tooShort: unitSystem => `The survey is for hikes of at least ${unitSystem === 'metric' ? '113 km' : '70 mi'}`,
      publish: (value, d) => publishedMiles(value, d),
      description: 'What the hiker set out to hike (for a section hike, the section). Rounded to the nearest 10 mi when datePrecision is "month". See plannedDistanceDerived for hikes collected before 1.9.0.'
    },
    {
      name: 'plannedDistanceDerived', label: 'Planned distance derived, not asked', type: 'boolean', role: 'Metadata',
      derived: () => false,
      description: 'false: the hiker answered plannedDistanceMiles. true: a hike collected before 1.9.0 that was finished (continuous or flip-flop), whose plannedDistanceMiles was set to totalDistanceMiles. null: an older hike that was not finished, so the planned distance is unknown (plannedDistanceMiles is null too).'
    },
    {
      name: 'totalDistanceMiles', decimals: 2, question: 'Total distance hiked (miles or km)', label: 'Total distance hiked', type: 'number', step: 1, input: 'field-totalDistance',
      min: 0, max: 10000, unit: 'mi', metricName: 'totalDistanceKm', role: 'Continuous feature',
      publish: (value, d) => publishedDistance(d),
      description: 'Rounded to the nearest 10 mi when datePrecision is "month".',
      check: (value, d, ctx) => {
        const pace = computeAverageDailyMiles(d);
        if (pace !== null && pace > MAX_DAILY_MILES) {
          return `Total distance and dates work out to ${formatQuantity(pace, 'mi/day', ctx.unitSystem)}, ` +
            `above the ${formatQuantity(MAX_DAILY_MILES, 'mi/day', ctx.unitSystem)} limit. Please check your distance and dates`;
        }
        return null;
      }
    },
    { name: 'totalElevationGainFt', question: 'Total elevation gain (feet or metres)', allowUnknown: true, label: 'Total elevation gain', type: 'integer', step: 1, input: 'field-totalElevationGain', min: 0, max: 2000000, unit: 'ft', metricName: 'totalElevationGainM', role: 'Continuous feature' },

    // --- Pillar 2: Demographics & baseline ---
    {
      name: 'age', question: 'How old were you when you started this hike?', label: 'Age at the start of the hike', type: 'integer', step: 2, input: 'field-age', min: 5, max: 99, store: false,
      requiredMessage: 'Please enter how old you were when you started this hike'
    },
    {
      name: 'ageBand', questionFrom: 'age', label: 'Age band', type: 'enum', role: 'Ordinal predictor',
      values: ['20-and-under', '21-24', '25-29', '30-34', '35-39', '40-44', '45-49', '50-54', '55-59', '60-64', '65-69', '70+'],
      derived: d => ageBand(d.age),
      description: 'Age at the start of the hike: one band for 20 and under, then 21-24, 5-year bands from 25-29 to 65-69, and 70+.'
    },
    { name: 'biologicalSex', question: 'Biological sex', label: 'Biological sex', type: 'enum', step: 2, input: 'field-biologicalSex', values: ['male', 'female', 'prefer_not_to_say'], role: 'Categorical feature' },
    { name: 'heightInches', decimals: 2, question: 'Height (feet and inches, or cm)', label: 'Height', type: 'number', step: 2, input: 'field-height', min: 40, max: 90, unit: 'in', metricName: 'heightCm', role: 'Continuous predictor' },
    {
      name: 'homeRegion', question: 'Home region', label: 'Home region', type: 'enum', step: 2, input: 'field-homeRegion', values: HOME_REGIONS, role: 'Categorical feature',
      description: 'World region of residence. The exact country is never collected.'
    },
    { name: 'neededVisa', question: 'Did you need a visa for this hike?', label: 'Needed a visa for the hike', type: 'boolean', step: 2, input: 'field-neededVisa', requiredMessage: 'Please say whether you needed a visa for this hike', role: 'Binary feature' },
    { name: 'preTrailWeightLbs', decimals: 2, question: 'Body weight before the hike (lbs or kg)', label: 'Body weight before the hike', type: 'number', step: 2, input: 'field-weight', min: 60, max: 450, unit: 'lb', metricName: 'preTrailWeightKg', role: 'Continuous predictor' },
    { name: 'preTrailFitnessRating', question: 'Fitness before the hike (1 to 10)', label: 'Fitness before the hike', type: 'integer', step: 2, input: 'field-preTrailFitnessRating', min: 1, max: 10, role: 'Ordinal predictor' },
    { name: 'priorExperience', question: 'Backpacking experience before this hike', label: 'Backpacking experience before this hike', type: 'enum', step: 2, input: 'field-priorExperience', values: ['none', 'weekend_trips', 'multi_week_trips', 'previous_thru_hike'], role: 'Ordinal predictor',
      description: 'none: 0 to 1 nights of backpacking before the hike. weekend_trips: trips of 2 to 4 days (before 1.13.0: several such trips). multi_week_trips: trips of a week or more, below 400 miles (before 1.13.0: trips of 1 to 3 weeks). previous_thru_hike: had finished a thru-hike of 400+ miles (before 1.13.0: 500+ miles). A longest trip of 5 to 6 days fits neither weekend_trips (2 to 4 days) nor multi_week_trips (a week or more); such hikers picked one of the two by whether they saw themselves as casual or experienced (the two answers\' labels).' },
    { name: 'startGroup', question: 'Did you start the hike alone or with others?', label: 'Start group', type: 'enum', step: 2, input: 'field-startGroup', values: ['solo', 'partner', 'group'], role: 'Categorical feature' },
    {
      name: 'trainedBeforeHike', question: "I didn't train at all for this hike", label: 'Trained before the hike', type: 'boolean', step: 2, input: 'field-trainedBeforeHike',
      requiredMessage: "Please move the training slider, or tick \"I didn't train at all\"", role: 'Binary predictor',
      description: 'false only when the hiker ticked that they did not train at all; any training, however little, is true.'
    },
    {
      name: 'trainingFocus', question: 'How did you train before the hike?', label: 'Training focus (0 = cardio, 1 = strength)', type: 'number', step: 2, input: 'field-trainingFocus',
      min: 0, max: 1, decimals: 2, role: 'Continuous predictor', when: d => d.trainedBeforeHike === true,
      description: 'null when trainedBeforeHike is false (did not train), never a special value.'
    },
    {
      name: 'trainingHoursPerWeek', question: 'About how many hours a week did you train?', allowUnknown: true, label: 'Training hours per week',
      type: 'number', decimals: 1, step: 2, input: 'field-trainingHoursPerWeek', min: 0.5, max: 40, role: 'Continuous predictor',
      when: d => d.trainedBeforeHike === true,
      description: 'Average hours of training a week, cardio and strength together, over the time the hiker trained for this hike. null when trainedBeforeHike is false (did not train) and for hikes before 1.16.0.'
    },
    { name: 'priorInjuryHistory', question: 'Injuries before the hike?', label: 'Prior injury history', type: 'boolean', step: 2, input: 'field-priorInjuryHistory', role: 'Binary predictor' },
    {
      name: 'priorInjuryAreas', question: 'Where was it? (select all that apply)', label: 'Prior injury areas', type: 'enumArray', step: 2, values: ['knee', 'ankle', 'foot', 'hip', 'back', 'shoulder', 'other'],
      requiredMessage: 'Please select where your prior injury was', when: d => d.priorInjuryHistory === true, role: 'Multi-label predictor'
    },
    {
      name: 'trailSpending', question: 'How much did you spend on and during the trail?', allowUnknown: true, label: 'Spent on and during the trail', type: 'integer', step: 2, input: 'field-trailSpending',
      min: 0, max: 100000, role: 'Continuous predictor',
      description: 'Permits, food and resupply, town stays and other costs along the way; not travel to and from the trail, not gear. In budgetCurrency, as entered; no exchange rate is applied.'
    },
    {
      name: 'gearCost', question: 'How much did your gear cost?', allowUnknown: true, label: 'Gear cost', type: 'integer', step: 3, input: 'field-gearCost',
      min: 0, max: 100000, role: 'Continuous predictor',
      description: 'Rough cost of all the gear the hiker carried, including gear they already owned. In budgetCurrency, as entered.'
    },
    {
      name: 'budgetCurrency', question: 'Currency of your costs', label: 'Currency', type: 'enum', step: 2, input: 'field-budgetCurrency', values: ['USD', 'EUR'],
      when: d => typeof d.trailSpending === 'number' || typeof d.gearCost === 'number', requiredMessage: 'Please pick the currency of your costs', role: 'Categorical feature',
      description: 'Currency of trailSpending and gearCost.'
    },

    // --- Pillar 3: Gear & physical load ---
    { name: 'baseWeightLbs', decimals: 2, question: 'Base weight (lbs or kg)', label: 'Base weight', type: 'number', step: 3, input: 'field-baseWeight', min: 2, max: 75, unit: 'lb', metricName: 'baseWeightKg', role: 'Continuous predictor' },
    {
      name: 'maxHeavyLoadLbs', decimals: 2, question: 'Heaviest pack weight (lbs or kg)', allowUnknown: true, label: 'Heaviest pack weight', type: 'number', step: 3, input: 'field-maxHeavyLoad', min: 2, max: 130,
      unit: 'lb', metricName: 'maxHeavyLoadKg', role: 'Continuous predictor',
      check: (value, d) => (d.baseWeightLbs && value < d.baseWeightLbs ? 'Your heaviest pack can\'t weigh less than your base weight' : null)
    },
    { name: 'footwearCategory', question: 'Main footwear', label: 'Main footwear', type: 'enum', step: 3, input: 'field-footwearCategory', values: ['trail_runners', 'hiking_shoes', 'boots', 'sandals_minimalist', 'other'], role: 'Categorical feature' },
    {
      name: 'shoePairsUsed', question: 'How many pairs of shoes did you go through?', allowUnknown: true, label: 'Pairs of shoes used', type: 'integer', step: 3, input: 'field-shoePairsUsed',
      min: 1, max: 20, role: 'Gear wear feature', description: 'Including the pair the hiker started in. totalDistanceMiles / shoePairsUsed gives miles per pair.'
    },
    { name: 'trekkingPoleUsage', question: 'Trekking poles', label: 'Trekking pole usage', type: 'enum', step: 3, input: 'field-trekkingPoleUsage', values: ['two_poles', 'one_pole', 'no_poles'], role: 'Categorical feature' },
    { name: 'waterFiltration', question: 'How did you treat your water?', label: 'Water treatment', type: 'enum', step: 3, input: 'field-waterFiltration', values: ['water_filter', 'chemical_drops', 'boil_only', 'none', 'combination'], role: 'Categorical feature' },
    {
      name: 'urinationAids', question: 'Did you use a urination aid? (select all that apply)', label: 'Urination aids', type: 'enumArray', step: 3,
      values: ['urination_device', 'urine_cloth', 'none', 'prefer_not_to_say'], when: d => ['female', 'prefer_not_to_say'].includes(d.biologicalSex),
      requiredMessage: 'Please select whether you used a urination aid',
      check: v => (v.length > 1 && (v.includes('none') || v.includes('prefer_not_to_say')) ? '"Neither" and "Prefer not to say" can\'t be combined with other answers' : null),
      role: 'Multi-label category',
      description: 'Urination device (e.g. pStyle) or reusable urine cloth (e.g. Kula Cloth). Asked when biologicalSex is female or prefer_not_to_say; [] otherwise.'
    },
    { name: 'backpackType', question: 'Backpack: framed or frameless', label: 'Backpack type', type: 'enum', step: 3, input: 'field-backpackType', values: ['framed', 'frameless'], role: 'Binary category' },
    { name: 'cookSystem', question: 'How did you eat on most days?', label: 'Meals on trail', type: 'enum', step: 3, input: 'field-cookSystem', values: ['stove_cooked', 'cold_soaking', 'no_cook_packaged', 'huts_restaurants', 'hybrid'], role: 'Categorical feature' },
    { name: 'sleepPadType', question: 'Sleeping pad: inflatable or foam', label: 'Sleeping pad', type: 'enum', step: 3, input: 'field-sleepPadType', values: ['inflatable', 'foam_closed_cell', 'both_hybrid', 'hammock_underquilt', 'none'], role: 'Categorical feature' },
    { name: 'sleepLocation', question: 'Where did you sleep most nights?', label: 'Sleep location', type: 'enum', step: 3, input: 'field-sleepLocation', values: ['own_system', 'huts_refuges'], role: 'Categorical feature' },
    { name: 'shelterType', question: 'Shelter: tent or tarp', label: 'Shelter', type: 'enum', step: 3, input: 'field-shelterType', values: ['tent', 'tarp', 'hammock'], when: d => d.sleepLocation === 'own_system', role: 'Categorical feature' },
    { name: 'sleepInsulation', question: 'Quilt or sleeping bag', label: 'Quilt or sleeping bag', type: 'enum', step: 3, input: 'field-sleepInsulation', values: ['quilt', 'sleeping_bag'], when: d => d.sleepLocation === 'own_system', role: 'Binary category' },
    { name: 'averageCalories', question: 'Calories eaten per day (average)', allowUnknown: true, label: 'Calories eaten per day', type: 'integer', step: 3, input: 'field-averageCalories', min: 0, max: 15000, role: 'Continuous predictor' },
    {
      name: 'resupplyStrategy', question: 'How did you resupply?', label: 'Resupply strategy', type: 'enum', step: 3, input: 'field-resupplyStrategy',
      values: ['bought_along_the_way', 'mostly_mail_drops', 'mix'], role: 'Categorical feature',
      description: 'bought_along_the_way includes towns, trail stores and food bought at huts.'
    },
    { name: 'trailDiet', question: 'Did you eat vegetarian or vegan on trail?', label: 'Diet on trail', type: 'enum', step: 3, input: 'field-trailDiet', values: ['omnivore', 'vegetarian', 'vegan'], role: 'Categorical feature' },

    // --- Pillar 4: In-trail decisions & behaviour ---
    {
      name: 'rampWeeksHiked', notAsked: true, label: 'Weeks hiked (for the ramp-up)', type: 'integer', step: 4, input: 'field-rampWeeksHiked', min: 1, max: 4,
      role: 'Ramp-rate context', description: 'Worked out from the start and end date in the form, not asked. 4 means four weeks or more. Week columns beyond this value are null.',
      check: (value, d) => {
        const days = daysOnTrail(d.startDate, d.endDate);
        if (days === null) return null;
        const expected = Math.min(4, Math.ceil(days / 7));
        if (value === expected) return null;
        return expected === 4
          ? `Your dates cover ${days} days on trail, so please choose "4+ weeks" for the ramp-up`
          : `Your dates cover ${days} days on trail, so please choose ${expected} week${expected === 1 ? '' : 's'} for the ramp-up`;
      }
    },
    { name: 'week1DailyMiles', decimals: 2, question: 'Week 1 (mi/day or km/day)', allowUnknown: true, label: 'Week 1 daily distance', type: 'number', step: 4, input: 'field-week1DailyMiles', min: 0, max: MAX_DAILY_MILES, unit: 'mi/day', role: 'Ramp-rate time series' },
    { name: 'week2DailyMiles', decimals: 2, question: 'Week 2 (mi/day or km/day)', allowUnknown: true, label: 'Week 2 daily distance', type: 'number', step: 4, input: 'field-week2DailyMiles', min: 0, max: MAX_DAILY_MILES, unit: 'mi/day', when: d => d.rampWeeksHiked >= 2, role: 'Ramp-rate time series' },
    { name: 'week3DailyMiles', decimals: 2, question: 'Week 3 (mi/day or km/day)', allowUnknown: true, label: 'Week 3 daily distance', type: 'number', step: 4, input: 'field-week3DailyMiles', min: 0, max: MAX_DAILY_MILES, unit: 'mi/day', when: d => d.rampWeeksHiked >= 3, role: 'Ramp-rate time series' },
    { name: 'week4DailyMiles', decimals: 2, question: 'Week 4 (mi/day or km/day)', allowUnknown: true, label: 'Week 4 daily distance', type: 'number', step: 4, input: 'field-week4DailyMiles', min: 0, max: MAX_DAILY_MILES, unit: 'mi/day', when: d => d.rampWeeksHiked >= 4, role: 'Ramp-rate time series' },
    {
      name: 'averageDailyMiles', label: 'Average daily distance', type: 'number', unit: 'mi/day', role: 'Continuous feature',
      derived: d => publishedPace(d),
      description: 'totalDistanceMiles / daysOnTrail, computed from the published (rounded) values so it does not reveal the exact duration.'
    },
    {
      name: 'totalZeroDays', question: 'Zero days (full rest days)', label: 'Zero days', type: 'integer', step: 4, input: 'field-totalZeroDays', min: 0, max: 150, role: 'Recovery feature',
      check: (value, d) => {
        const days = daysOnTrail(d.startDate, d.endDate);
        const total = value + (d.totalNeroDays || 0);
        return days !== null && total > days
          ? `Zero and nero days (${total}) cannot exceed your ${days} days on trail`
          : null;
      }
    },
    {
      name: 'totalNeroDays', question: 'Nero days (short hiking days)', allowUnknown: true, label: 'Nero days', type: 'integer', step: 4, input: 'field-totalNeroDays', min: 0, max: 150, role: 'Recovery feature',
      description: 'Short hiking days ("near zero"), roughly under 10 mi / 16 km, e.g. into or out of town. Zero days are not counted here. From 1.13.0 the survey adds that a short day with a huge climb is not a nero day.'
    },
    { name: 'hoursSleepPerNight', question: 'Hours of sleep per night (average)', allowUnknown: true, label: 'Hours of sleep per night', type: 'number', step: 4, input: 'field-hoursSleepPerNight', min: 3, max: 16, role: 'Recovery feature' },
    { name: 'sleepQualityRating', question: 'Sleep quality (1 to 10)', label: 'Sleep quality', type: 'integer', step: 4, input: 'field-sleepQualityRating', min: 1, max: 10, role: 'Ordinal feature',
      description: 'From 1.13.0 on a 1 to 10 scale like the other ratings; before, 0 to 10 (no hike answered 0). See the 1.13.0 changelog for comparing the two.' },
    {
      name: 'painkillerUse', question: 'How often did you take painkillers such as ibuprofen?', label: 'Painkiller use', type: 'enum', step: 4, input: 'field-painkillerUse',
      values: ['never', 'sometimes', 'daily'], role: 'Ordinal feature',
      description: 'Over-the-counter painkillers (ibuprofen, naproxen, paracetamol/acetaminophen). daily means daily or almost daily.'
    },
    { name: 'percentHikingAlone', question: 'How much of the time did you hike alone?', label: 'Share of the time hiking alone', type: 'integer', step: 4, input: 'field-percentHikingAlone', min: 0, max: 100, role: 'Continuous feature' },
    { name: 'hadCompletionDeadline', question: 'Did you have a fixed deadline to finish?', label: 'Hard completion deadline', type: 'boolean', step: 4, input: 'field-hadCompletionDeadline', role: 'Binary feature' },
    {
      name: 'deadlineReasons', question: 'What was the deadline? (select all that apply)', label: 'Deadline reasons', type: 'enumArray', step: 4, values: ['return_flight', 'job_school', 'visa', 'weather_window', 'money', 'other'],
      requiredMessage: 'Please select what your deadline was', when: d => d.hadCompletionDeadline === true, role: 'Multi-label feature'
    },

    // --- Pillar 5: Outcomes & targets ---
    {
      name: 'completionStatus', question: 'How did your hike end?', label: 'Completion status', type: 'enum', step: 5, input: 'field-completionStatus', values: Object.keys(COMPLETION_LABELS), role: 'Target (classification)',
      description: 'flip_flop hiked every mile out of order (counts as finished); skipped_sections reached the end but skipped parts.'
    },
    {
      name: 'quitReason', question: 'Main reason for leaving the trail, skipping parts or flip-flopping', label: 'Main reason for leaving the trail', type: 'enum', step: 5, input: 'field-quitReason',
      values: [
        'not_applicable_completed', 'severe_injury', 'overuse_injury', 'mental_burnout_loneliness', 'budget_exhaustion',
        'weather_wildfire_closure', 'family_personal_emergency', 'ran_out_of_time', 'other'
      ],
      // Only asked for quit / flip-flop; everyone else is stored as not applicable.
      normalize: (value, d) => (STATUSES_WITH_QUIT_REASON.includes(d.completionStatus) ? value : 'not_applicable_completed'),
      check: (value, d) => (d.completionStatus === 'quit_early' && value === 'not_applicable_completed'
        ? 'Please select the primary reason you left the trail'
        : null),
      role: 'Target (classification)'
    },
    {
      name: 'consideredQuitting', question: 'How often did you seriously think about quitting?', label: 'Seriously thought about quitting', type: 'enum', step: 5, input: 'field-consideredQuitting',
      values: ['never', 'once_or_twice', 'several_times', 'almost_constantly'], role: 'Ordinal outcome',
      description: 'How often the hiker seriously thought about quitting during the hike (also asked of hikers who went home early).'
    },
    { name: 'severeInjuryOccurred', question: 'Did you have an injury that changed your hike?', label: 'Severe injury occurred', type: 'boolean', step: 5, input: 'field-severeInjuryOccurred', role: 'Target (binary)' },
    { name: 'injuryLocations', question: 'What kind of injury? (select all that apply)', label: 'Injury types', type: 'enumArray', step: 5, values: INJURY_LOCATIONS, requiredMessage: 'Please select at least one injury category / location', when: d => d.severeInjuryOccurred === true, role: 'Target (multi-label)'
    },
    {
      name: 'firstInjury', question: 'Which one came first?', label: 'First injury', type: 'enum', step: 5, input: 'field-firstInjury', values: INJURY_LOCATIONS,
      when: d => d.severeInjuryOccurred === true && Array.isArray(d.injuryLocations) && d.injuryLocations.length > 0,
      // Asked only when several kinds were picked; with one, it is that one.
      normalize: (value, d) => (d.injuryLocations.length === 1 ? d.injuryLocations[0] : value),
      check: (value, d) => (d.injuryLocations.includes(value) ? null : 'Please pick one of the injuries you selected'),
      requiredMessage: 'Please pick which injury came first', role: 'Categorical feature',
      description: 'Which of injuryLocations came first: the injury that injuryMilestoneMiles is about. Asked only when several kinds were picked; with one kind it is that one. See firstInjuryDerived.'
    },
    {
      name: 'firstInjuryDerived', label: 'First injury derived, not asked', type: 'boolean', role: 'Metadata',
      derived: d => (d.firstInjury == null ? null : d.injuryLocations.length === 1),
      description: 'false: the hiker answered "Which one came first?" (several kinds of injury). true: only one kind was picked, so firstInjury is that one; for hikes collected before 1.16.0 it was filled in afterwards (their schemaVersion is older). null: no firstInjury (no injury, or an older hike with several kinds).'
    },
    { name: 'injuryMilestoneMiles', decimals: 2, question: 'After how many miles (or km) into the hike did the first injury happen?', allowUnknown: true, label: 'Distance into the hike when the injury happened', type: 'number', step: 5, input: 'field-injuryMilestoneMiles', min: 0, max: 10000, unit: 'mi', metricName: 'injuryMilestoneKm', when: d => d.severeInjuryOccurred === true, role: 'Continuous feature' },
    { name: 'gotSick', question: 'Did you get sick on the trail?', label: 'Got sick on trail', type: 'boolean', step: 5, input: 'field-gotSick', role: 'Binary outcome' },
    {
      name: 'illnessTypes', question: 'What did you have? (select all that apply)', label: 'Illness types', type: 'enumArray', step: 5, values: ILLNESS_TYPES,
      requiredMessage: 'Please select what kind of illness you had', when: d => d.gotSick === true, role: 'Multi-label outcome'
    },
    {
      name: 'illnessEpisodes', question: 'How many separate times were you sick?', label: 'Times sick', type: 'integer', step: 5, input: 'field-illnessEpisodes', min: 1, max: 3,
      when: d => d.gotSick === true, role: 'Ordinal outcome', description: 'How many separate times; 3 means three or more.'
    },
    { name: 'postTrailWeightLbs', decimals: 2, question: 'Body weight after the hike (lbs or kg)', label: 'Body weight after the hike', type: 'number', step: 5, input: 'field-postTrailWeight', min: 50, max: 500, unit: 'lb', metricName: 'postTrailWeightKg', role: 'Continuous outcome' },
    { name: 'overallEnjoymentRating', question: 'How much did you enjoy the hike overall? (1 to 10)', label: 'Enjoyment of the hike', type: 'integer', step: 5, input: 'field-overallEnjoymentRating', min: 1, max: 10, role: 'Target (regression)' },
    {
      name: 'surveyMinutesBand', label: 'Time taken for the survey', type: 'enum', role: 'Data quality',
      values: ['under-5', '5-10', '10-20', '20-40', '40+'],
      derived: (d, ctx) => surveyMinutesBand(ctx.formElapsedSeconds),
      description: 'Roughly how many minutes passed between opening the survey and submitting it. Very short times can mean rushed answers; long ones include breaks.'
    },
    {
      name: 'unknownAnswers', label: 'Answered "Don\'t know"', type: 'enumArray', optional: true, values: [], role: 'Missing-data indicator',
      description: 'Names of the questions answered "Don\'t know" (their value is null). A null that is not listed here means the question did not apply.'
    }
  ];

  const FIELDS_BY_NAME = Object.fromEntries(FIELDS.map(f => [f.name, f]));
  const UNKNOWN_FIELDS = FIELDS.filter(f => f.allowUnknown).map(f => f.name);
  FIELDS_BY_NAME.unknownAnswers.values = UNKNOWN_FIELDS;
  const STORED_FIELDS = FIELDS.filter(f => f.store !== false);

  // Columns of the stored and public dataset (CSV header order). They are the same.
  const PUBLIC_COLUMNS = ['schemaVersion'].concat(
    ...STORED_FIELDS.map(f => (f.metricName ? [f.name, f.metricName] : [f.name]))
  );

  // --- Helpers ---------------------------------------------------------------

  function round(value, decimals) {
    const p = Math.pow(10, decimals);
    return Math.round(value * p) / p;
  }

  function decimalsOf(field) {
    if (field.decimals !== undefined) return field.decimals;
    return field.type === 'integer' ? 0 : 1;
  }

  function isIsoDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const d = new Date(value + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === value;
  }

  /** Days on trail, counting start and end date inclusively. Null if not computable. */
  // One continuous trip lasts at most a year (start and end dates inclusive); see endDate and isOneTrip.
  const MAX_TRIP_DAYS = 366;
  /** A stored hike that describes one continuous trip: not a section hike spread over years (before 1.14.0). */
  function isOneTrip(record) {
    return !(record && typeof record.daysOnTrail === 'number' && record.daysOnTrail > MAX_TRIP_DAYS);
  }

  function daysOnTrail(startDate, endDate) {
    if (!isIsoDate(startDate) || !isIsoDate(endDate) || endDate < startDate) return null;
    const ms = Date.parse(endDate + 'T00:00:00Z') - Date.parse(startDate + 'T00:00:00Z');
    return Math.round(ms / 86400000) + 1;
  }

  /** Whole calendar months from one YYYY-MM-DD date to a later one (0 if not later). */
  function monthsBetween(fromDate, toDate) {
    if (!isIsoDate(fromDate) || !isIsoDate(toDate)) return null;
    const [y1, m1, d1] = fromDate.split('-').map(Number);
    const [y2, m2, d2] = toDate.split('-').map(Number);
    return Math.max(0, (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0));
  }

  function datePrecision(trail) {
    return POPULAR_TRAILS.includes(trail) ? 'week' : 'month';
  }

  /** ISO 8601 week of a YYYY-MM-DD date, e.g. "2025-W16" (week-year may differ near New Year). */
  function isoWeek(isoDate) {
    const date = new Date(isoDate + 'T00:00:00Z');
    const weekday = (date.getUTCDay() + 6) % 7; // Monday = 0
    date.setUTCDate(date.getUTCDate() - weekday + 3); // Thursday of this week
    const weekYear = date.getUTCFullYear();
    const firstThursday = new Date(Date.UTC(weekYear, 0, 4));
    firstThursday.setUTCDate(firstThursday.getUTCDate() - ((firstThursday.getUTCDay() + 6) % 7) + 3);
    const week = 1 + Math.round((date - firstThursday) / (7 * 86400000));
    return `${weekYear}-W${String(week).padStart(2, '0')}`;
  }

  /**
   * A number as a hiker types it into the form: "6.5" and "6,5" (decimal comma) are both 6.5;
   * "2,650", "2.650" and "2 650" are 2650 (a single separator followed by exactly three digits
   * is a thousands separator, unless the part before it is 0); "1.234,5" and "1,234.5" are 1234.5.
   * Empty is null, anything else that isn't a number is NaN.
   */
  function parseNumberInput(text) {
    let s = String(text === null || text === undefined ? '' : text).trim().replace(/[\s'\u2019]/g, '');
    if (s === '') return null;
    const seps = s.match(/[.,]/g) || [];
    if (seps.length) {
      const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
      let decimalAt = -1; // several of the same separator: all thousands separators
      if (new Set(seps).size === 2) decimalAt = last;
      else if (seps.length === 1) {
        const whole = s.slice(0, last).replace(/^[-+]/, '');
        const fraction = s.slice(last + 1);
        decimalAt = fraction.length === 3 && whole !== '' && !/^0+$/.test(whole) ? -1 : last;
      }
      // Thousands separators need exactly three digits after them ("6,5,5" is no number).
      const marks = s.split('').map((c, i) => ((c === '.' || c === ',') && i !== decimalAt ? i : -1)).filter(i => i >= 0);
      const stop = decimalAt === -1 ? s.length : decimalAt;
      if (marks.some((at, k) => (marks[k + 1] !== undefined ? marks[k + 1] : stop) - at - 1 !== 3)) return NaN;
      s = s.split('').map((c, i) => (c === '.' || c === ',' ? (i === decimalAt ? '.' : '') : c)).join('');
    }
    return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
  }

  function surveyMinutesBand(seconds) {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return null;
    const minutes = seconds / 60;
    if (minutes < 5) return 'under-5';
    if (minutes < 10) return '5-10';
    if (minutes < 20) return '10-20';
    if (minutes < 40) return '20-40';
    return '40+';
  }

  function ageBand(age) {
    if (typeof age !== 'number') return null;
    if (age <= 20) return '20-and-under';
    if (age < 25) return '21-24';
    if (age >= 70) return '70+';
    const low = Math.floor(age / 5) * 5;
    return `${low}-${low + 4}`;
  }

  /** Days on trail as published: whole weeks on small trails. */
  function publishedDays(d) {
    const days = daysOnTrail(d.startDate, d.endDate);
    if (days === null || datePrecision(d.trail) === 'week') return days;
    return Math.max(7, Math.round(days / 7) * 7);
  }

  /** A distance as published: nearest 10 mi on small trails. */
  function publishedMiles(miles, d) {
    if (typeof miles !== 'number') return miles;
    if (datePrecision(d.trail) === 'week') return miles;
    return Math.max(10, Math.round(miles / 10) * 10);
  }
  const publishedDistance = d => publishedMiles(d.totalDistanceMiles, d);

  /** Pace from the published distance and days, so it can't reveal the exact duration. */
  function publishedPace(d) {
    const days = publishedDays(d);
    const distance = publishedDistance(d);
    if (!days || !distance || distance <= 0) return null;
    return round(distance / days, 1);
  }

  function computeAverageDailyMiles(d) {
    const days = daysOnTrail(d.startDate, d.endDate);
    if (days === null || !d.totalDistanceMiles || d.totalDistanceMiles <= 0) return null;
    return round(d.totalDistanceMiles / days, 1);
  }

  /** Convert a value entered in the form's unit system to the stored (imperial) unit. */
  function toStoredUnit(value, unit, unitSystem) {
    if (value === null || !unit || unitSystem !== 'metric') return value;
    return value / UNITS[unit].factor;
  }

  /**
   * A stored (imperial) value in metric, rounded as it is shown and published: 0.1 kg, km or cm,
   * whole metres for elevation. Numbers entered in metric are stored precisely enough (2 decimals;
   * elevation in whole feet) that this gives back what the hiker typed.
   */
  function toMetric(value, unit) {
    if (typeof value !== 'number' || !UNITS[unit]) return value;
    const u = UNITS[unit];
    return round(value * u.factor, u.metricDecimals === undefined ? 1 : u.metricDecimals);
  }

  /** "40 in" for imperial, "101.6 cm" for metric. `value` is in the stored unit. */
  function formatQuantity(value, unit, unitSystem) {
    if (!unit) return String(value);
    const u = UNITS[unit];
    if (unitSystem === 'metric') return `${toMetric(value, unit)} ${u.metric}`;
    return `${round(value, 1)} ${u.label}`;
  }

  function sanitizeString(value, maxLength) {
    if (typeof value !== 'string') return null;
    const cleaned = value.trim().replace(/[<>]/g, '').slice(0, maxLength || 300);
    return cleaned === '' ? null : cleaned;
  }

  function parseBoolean(value) {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') return ['true', 'yes', '1'].includes(value.trim().toLowerCase());
    return false;
  }

  /** Parse one raw input value. Returns { value } or { error }. */
  function parseValue(field, raw) {
    if (field.type === 'boolean') {
      // No default: an unanswered yes/no question is missing, not "no".
      if (raw === undefined || raw === null || raw === '') return { value: null };
      return { value: parseBoolean(raw) };
    }

    if (field.type === 'enumArray') {
      if (raw === undefined || raw === null || raw === '') return { value: [] };
      const list = Array.isArray(raw) ? raw : [raw];
      return { value: Array.from(new Set(list.map(v => sanitizeString(String(v), 60)).filter(Boolean))) };
    }

    if (field.type === 'number' || field.type === 'integer') {
      if (raw === undefined || raw === null || raw === '') return { value: null };
      const num = typeof raw === 'number' ? raw : Number(String(raw).trim());
      if (!Number.isFinite(num)) return { error: `${field.label} must be a number` };
      return { value: num };
    }

    // enum, string, date
    if (raw === undefined || raw === null) return { value: null };
    return { value: sanitizeString(String(raw), field.maxLength || 100) };
  }

  function emptyValue(field) {
    if (field.type === 'enumArray') return [];
    if (field.type === 'boolean') return false;
    return null;
  }

  function isEmpty(field, value) {
    return value === null || (field.type === 'enumArray' && value.length === 0);
  }

  function resolve(option, arg) {
    return typeof option === 'function' ? option(arg) : option;
  }

  /**
   * Validate and normalize a survey submission.
   *
   * @param input   raw answers keyed by field name (numbers in stored units)
   * @param options.fields       only report errors for these field names (wizard steps)
   * @param options.unitSystem   'imperial' | 'metric', only changes error message units
   * @param options.now          Today, for monthsSinceTrail and the latest allowed dates
   * @returns { isValid, errors: string[], fieldErrors: {name: message}, data }
   */
  /**
   * "Please answer: Did you get sick on the trail?" for questions, and
   * "Zero days is required" for plain fields, so errors use the form's wording.
   */
  function requiredMessageFor(field) {
    const question = field.question && field.question.split(' (')[0];
    if (question && question.endsWith('?')) {
      return `Please answer: ${question}${field.allowUnknown ? ' (or tick "Don\'t know")' : ''}`;
    }
    return field.allowUnknown ? `${field.label} is required (or tick "Don't know")` : `${field.label} is required`;
  }

  function validateSurvey(input, options) {
    const opts = options || {};
    const ctx = { now: opts.now || new Date(), unitSystem: opts.unitSystem || 'imperial', formElapsedSeconds: opts.formElapsedSeconds };
    const reportFor = opts.fields ? new Set(opts.fields) : null;
    const fieldErrors = {};

    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return { isValid: false, errors: ['Invalid request payload'], fieldErrors: {}, data: null };
    }

    // Pass 1: parse every asked field so cross-field checks can see all values.
    const d = {};
    FIELDS.forEach(field => {
      if (field.derived) return;
      const parsed = parseValue(field, input[field.name]);
      if (parsed.error) fieldErrors[field.name] = parsed.error;
      d[field.name] = parsed.error ? null : parsed.value;
    });

    // "Don't know" answers. Their value is cleared before any check runs.
    const saidUnknown = new Set(d.unknownAnswers || []);
    const answeredUnknown = [];
    UNKNOWN_FIELDS.forEach(name => {
      if (saidUnknown.has(name)) d[name] = null;
    });

    // Pass 2: conditions, normalization, requirement, bounds and custom checks.
    FIELDS.forEach(field => {
      if (field.derived || fieldErrors[field.name]) return;

      if (field.name === 'unknownAnswers') {
        const invalid = d.unknownAnswers.filter(v => !UNKNOWN_FIELDS.includes(v));
        if (invalid.length) fieldErrors.unknownAnswers = `"Don't know" is not allowed for: ${invalid.join(', ')}`;
        // Only keep questions that were actually asked.
        d.unknownAnswers = answeredUnknown;
        return;
      }

      if (field.when && !field.when(d)) {
        d[field.name] = emptyValue(field);
        return;
      }
      if (field.allowUnknown && saidUnknown.has(field.name)) {
        answeredUnknown.push(field.name);
        return;
      }
      if (field.normalize) d[field.name] = field.normalize(d[field.name], d);

      const value = d[field.name];
      if (isEmpty(field, value)) {
        if (!field.optional) {
          fieldErrors[field.name] = field.requiredMessage || requiredMessageFor(field);
        }
        return;
      }

      let error = null;
      if (field.type === 'enum' && !field.values.includes(value)) {
        error = `${field.label} must be one of: ${field.values.join(', ')}`;
      } else if (field.type === 'enumArray') {
        const invalid = value.filter(v => !field.values.includes(v));
        if (invalid.length) error = `${field.label} contains unknown values: ${invalid.join(', ')}`;
      } else if (field.type === 'date' && !isIsoDate(value)) {
        error = `${field.label} must be a valid date (YYYY-MM-DD)`;
      } else if (field.type === 'number' || field.type === 'integer') {
        const min = resolve(field.min, ctx);
        const max = resolve(field.max, ctx);
        if ((min !== undefined && value < min) || (max !== undefined && value > max)) {
          error = field.tooShort && min !== undefined && value < min
            ? field.tooShort(ctx.unitSystem)
            : `${field.label} must be between ${formatQuantity(min, field.unit, ctx.unitSystem)} and ${formatQuantity(max, field.unit, ctx.unitSystem)}`;
        }
      }
      if (!error && field.check) error = field.check(value, d, ctx);
      if (error) fieldErrors[field.name] = error;
    });

    const reported = Object.keys(fieldErrors).filter(name => !reportFor || reportFor.has(name));
    // Keep messages in form order.
    const errors = FIELDS.filter(f => reported.includes(f.name)).map(f => fieldErrors[f.name]);
    const reportedErrors = Object.fromEntries(reported.map(name => [name, fieldErrors[name]]));

    if (Object.keys(fieldErrors).length > 0) {
      return { isValid: false, errors, fieldErrors: reportedErrors, data: null };
    }

    FIELDS.forEach(field => {
      if (field.derived) d[field.name] = field.derived(d, ctx);
    });

    // Build the stored document in column order: only coarsened, public-safe
    // values. Exact dates and age were used above and are dropped here.
    const doc = { schemaVersion: SCHEMA_VERSION };
    STORED_FIELDS.forEach(field => {
      let value = d[field.name];
      if (field.publish) value = field.publish(value, d);
      if (typeof value === 'number') value = round(value, decimalsOf(field));
      doc[field.name] = value;
      if (field.metricName) {
        doc[field.metricName] = typeof value === 'number' ? toMetric(value, field.unit) : null;
      }
    });

    return { isValid: true, errors: [], fieldErrors: {}, data: doc };
  }

  /**
   * Plain-data description of every public column (no functions), used for
   * /data/schema.json and the data dictionary on the dataset page.
   */
  function describeSchema(now) {
    const ctx = { now: now || new Date(), unitSystem: 'imperial' };
    const columns = [
      { name: 'schemaVersion', label: 'Schema version', type: 'string', role: 'Metadata', required: true, description: 'Schema the record was collected under (see changelog).' }
    ];
    STORED_FIELDS.forEach(f => {
      const col = {
        name: f.name,
        label: f.label,
        type: f.type,
        role: f.role || null,
        step: f.step || null,
        required: !f.optional && !f.derived,
        conditional: !!f.when,
        allowUnknown: !!f.allowUnknown,
        derived: !!f.derived
      };
      const question = f.question || (f.questionFrom && FIELDS_BY_NAME[f.questionFrom].question);
      if (question) col.question = question;
      if (f.values) col.values = f.values.slice();
      if (f.min !== undefined) col.min = resolve(f.min, ctx);
      if (f.max !== undefined) col.max = resolve(f.max, ctx);
      if (f.unit) col.unit = UNITS[f.unit].label;
      if (f.maxLength) col.maxLength = f.maxLength;
      if (f.description) col.description = f.description;
      columns.push(col);
      if (f.metricName) {
        columns.push({
          name: f.metricName, label: `${f.label} (metric)`, type: 'number', role: f.role || null, step: f.step || null,
          unit: UNITS[f.unit].metric, metricOf: f.name, derived: true,
          description: `${f.name} converted to ${UNITS[f.unit].metric}.`
        });
      }
    });
    return { name: 'Open Thru-Hiker Survey Dataset', version: SCHEMA_VERSION, license: 'CC0-1.0', changelog: CHANGELOG, columns };
  }

  function fieldsForStep(step) {
    return FIELDS.filter(f => f.step === step).map(f => f.name);
  }

  return {
    SCHEMA_VERSION,
    CHANGELOG,
    UNKNOWN_FIELDS,
    MAX_DAILY_MILES,
    UNITS,
    TRAILS,
    INJURY_LOCATIONS,
    INJURY_LABELS,
    COMPLETION_LABELS,
    TRAIL_NAMES,
    trailName,
    TRAIL_DIRECTIONS,
    DIRECTION_LABELS,
    directionsFor,
    COMPLETED_STATUSES,
    STATUSES_WITH_QUIT_REASON,
    FIELDS,
    FIELDS_BY_NAME,
    PUBLIC_COLUMNS,
    validateSurvey,
    fieldsForStep,
    describeSchema,
    daysOnTrail,
    computeAverageDailyMiles,
    POPULAR_TRAILS,
    CONSENT_VERSION,
    HOME_REGIONS,
    ILLNESS_TYPES,
    STORED_FIELDS,
    datePrecision,
    isoWeek,
    ageBand,
    monthsBetween,
    toStoredUnit,
    toMetric,
    MAX_TRIP_DAYS,
    isOneTrip,
    formatQuantity,
    isIsoDate,
    parseNumberInput
  };
});
