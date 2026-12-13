/**
 * Guards against the form and the schema drifting apart: every schema input
 * must exist in index.html, and every option the form offers must be a value
 * the schema accepts.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Schema = require('../public/lib/survey-schema');

const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf-8');
const app = require('../scripts/build-js').appSources();

function selectOptions(id) {
  const match = html.match(new RegExp(`<select[^>]*id="${id}"[^>]*>([\\s\\S]*?)</select>`));
  assert.ok(match, `select #${id} exists`);
  return Array.from(match[1].matchAll(/<option value="([^"]*)"/g), m => m[1]);
}

test('every schema input exists in index.html', () => {
  Schema.FIELDS.filter(f => f.input).forEach(f => {
    assert.ok(html.includes(`id="${f.input}"`), `#${f.input} for ${f.name}`);
  });
});

test('select options are accepted by the schema, after an empty placeholder', () => {
  Schema.FIELDS.filter(f => f.type === 'enum' && f.input).forEach(f => {
    if (!html.match(new RegExp(`<select[^>]*id="${f.input}"`))) return;
    const [placeholder, ...options] = selectOptions(f.input);
    assert.equal(placeholder, '', `${f.name} starts on a "Select…" placeholder`);
    options.forEach(v => assert.ok(f.values.includes(v), `${f.name}: "${v}"`));
  });
});

test('choice cards are accepted by the schema', () => {
  const cards = Array.from(html.matchAll(/data-name="([^"]+)" data-value="([^"]+)"/g), m => [m[1], m[2]]);
  assert.ok(cards.length > 20);
  cards.forEach(([name, value]) => {
    const field = Schema.FIELDS_BY_NAME[name];
    assert.ok(field, `choice card field ${name}`);
    if (field.type === 'boolean') return;
    if (field.type === 'integer') {
      assert.ok(Number(value) >= field.min && Number(value) <= field.max, `${name}: "${value}"`);
      return;
    }
    assert.ok(field.values.includes(value), `${name}: "${value}"`);
  });
});

test('every multi-select question has a pill group matching the schema', () => {
  const groups = Array.from(html.matchAll(/class="[^"]*\bpill-group\b[^"]*"[^>]*data-field="([^"]+)">([\s\S]*?)<\/div>/g), m => [m[1], m[2]]);
  const multi = Schema.FIELDS.filter(f => f.type === 'enumArray' && f.name !== 'unknownAnswers').map(f => f.name);
  assert.deepEqual(groups.map(g => g[0]).sort(), multi.slice().sort());
  groups.forEach(([field, inner]) => {
    const values = Array.from(inner.matchAll(/data-val="([^"]+)"/g), m => m[1]);
    assert.deepEqual(values, Schema.FIELDS_BY_NAME[field].values, field);
  });
});

test('there are no free-text inputs apart from the hidden honeypots and the suggestion boxes', () => {
  const survey = html.slice(html.indexOf('id="view-survey"'), html.indexOf('id="view-success"'));
  const textInputs = Array.from(survey.matchAll(/<input type="text" id="([^"]+)"/g), m => m[1]);
  const suggestions = textInputs.filter(id => id === 'trail-suggest-survey' || id.startsWith('category-suggest-'));
  assert.deepEqual(textInputs, ['hp_trail_notes', 'hiker_anti_spam', ...suggestions]);
  assert.doesNotMatch(survey, /<textarea/);
  // The suggestions are sent on their own (/api/trail-suggestion): no name, no schema field, never an answer.
  for (const id of suggestions) {
    assert.doesNotMatch(survey.match(new RegExp(`<input type="text" id="${id}"[^>]*>`))[0], /\bname=/, id);
    assert.ok(!Schema.FIELDS.some(f => f.input === id), id);
  }
});

test('consent is asked before the survey, and only adults (today) can answer', () => {
  assert.match(html, /id="consent-checkbox"/);
  assert.match(html, /<button type="button" id="btn-start-survey" disabled/);
  assert.match(html, /<div id="survey-body" class="hidden">/);
  assert.match(html, /18 or older/);
  // The age question is the age at the start of the hike, which may be under 18.
  assert.match(html, new RegExp(`id="field-age"[^>]*min="${Schema.FIELDS_BY_NAME.age.min}"`));
});

test('the privacy page explains storage, rights, deletion and contact', () => {
  const page = html.slice(html.indexOf('id="view-privacy"'), html.indexOf('<!-- VIEW: INSIGHTS'));
  for (const heading of ['The short version', 'What you tell me and what I store', 'Why blurring matters',
    'Technical data while you visit', 'Where your data is kept and for how long', 'What allows me to use your data', 'Deleting your answers', 'Your rights', 'Who is responsible']) {
    assert.ok(page.includes(heading), heading);
  }
  assert.match(page, /id="deletion-code-input"/);
  assert.match(page, /mailto:/);
  // The worked example in the table matches what the server actually stores.
  assert.ok(page.includes(`${Schema.isoWeek('2025-04-18')} to ${Schema.isoWeek('2025-09-22')}, ${Schema.daysOnTrail('2025-04-18', '2025-09-22')} days`));
  assert.ok(page.includes(Schema.ageBand(29).replace('-', '–')));
});

test('no request leaves the site for fonts or other third-party assets', () => {
  const css = fs.readFileSync(path.join(__dirname, '../public/styles.css'), 'utf-8');
  assert.doesNotMatch(html + css, /fonts\.googleapis|fonts\.gstatic|cdn\.tailwindcss/);
  const fontFiles = Array.from(css.matchAll(/url\('(fonts\/[^']+)'\)/g), m => m[1]);
  assert.ok(fontFiles.length >= 4, 'the page loads its own fonts');
  fontFiles.forEach(f => assert.ok(fs.existsSync(path.join(__dirname, '../public', f)), f));
  assert.doesNotMatch(html, /\b100% Anonymous\b|No Personal Identifiers Collected/);
});

test('nothing is answered by default: the hiker has to interact with every question', () => {
  // Choice cards and yes/no questions start empty...
  Schema.FIELDS.filter(f => (f.type === 'enum' || f.type === 'boolean') && f.input).forEach(f => {
    const match = html.match(new RegExp(`<input type="hidden" id="${f.input}"[^>]*value="([^"]*)"`));
    if (match && f.name !== 'rampWeeksHiked') assert.equal(match[1], '', `${f.name} has no default`);
  });
  assert.doesNotMatch(html, /class="choice-card selected/, 'no preselected choice card');
  // ...no "No" button looks selected...
  (html.match(/<button type="button" id="btn-[a-z-]+-no" class="[^"]*"/g) || []).forEach(btn => {
    assert.doesNotMatch(btn, /bg-brand/, btn);
  });
  // ...sliders start untouched, and free-text inputs have no prefilled value.
  (html.match(/<input type="range"[^>]*>/g) || []).forEach(r => assert.match(r, /slider-untouched/, r));
  assert.doesNotMatch(html, /id="field-hikerCountry"[^>]*value=/);
});

test('every "Don\'t know" question has a checkbox in the form', () => {
  const toggled = new Set();
  (html.match(/data-fields="[^"]+"/g) || []).forEach(m => m.slice(13, -1).split(',').forEach(f => toggled.add(f)));
  assert.deepEqual(Array.from(toggled).sort(), Schema.UNKNOWN_FIELDS.slice().sort());
});

test('shelter and insulation choice cards match the schema', () => {
  ['shelterType', 'sleepInsulation'].forEach(name => {
    const values = Array.from(html.matchAll(new RegExp(`data-name="${name}" data-value="([^"]+)"`, 'g')), m => m[1]);
    assert.deepEqual(values, Schema.FIELDS_BY_NAME[name].values);
  });
});

test('the preview trail filter only offers valid trails', () => {
  selectOptions('preview-filter-trail').filter(v => v !== 'ALL').forEach(v => assert.ok(Schema.TRAILS.includes(v), v));
});

test('every unit-switched input has a unit in the schema and a label in the page', () => {
  const ids = Array.from(app.matchAll(/input: '(field-[^']+)', label: '([^']+)'/g), m => [m[1], m[2]]);
  assert.ok(ids.length >= 10);
  ids.forEach(([input, label]) => {
    const field = Schema.FIELDS.find(f => f.input === input);
    assert.ok(field && field.unit, `${input} has a schema unit`);
    assert.ok(html.includes(`id="${label}"`), `#${label}`);
  });
  // And every schema field with a unit (except derived ones) is switchable.
  Schema.FIELDS.filter(f => f.unit && f.input).forEach(f => {
    assert.ok(ids.some(([input]) => input === f.input), `${f.input} is in UNIT_INPUTS`);
  });
});

test('the dataset description for search engines is valid JSON and points at the real files', () => {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  assert.equal(blocks.length, 1);
  const ld = JSON.parse(blocks[0][1]);
  assert.equal(ld['@type'], 'Dataset');
  assert.equal(ld.license, 'https://creativecommons.org/publicdomain/zero/1.0/');
  assert.deepEqual(ld.distribution.map(d => d.contentUrl.replace('https://opentrailscience.org/', '')),
    ['data/thru_hiker_survey_dataset.csv', 'data/thru_hiker_survey_dataset.json']);
});

test('every view has exactly one h1 (only one view is visible at a time)', () => {
  const views = [...html.matchAll(/<section id="view-([a-z]+)" class="app-view[^"]*">([\s\S]*?)(?=<section id="view-|<\/main>)/g)];
  assert.ok(views.length >= 7, 'all views found');
  views.forEach(([, name, body]) => assert.equal((body.match(/<h1[\s>]/g) || []).length, 1, `#view-${name}`));
});

test('every question with an "Other" answer has a box to suggest a new category, which the server accepts', () => {
  const { CATEGORY_KINDS } = require('../netlify/functions/utils/trail-suggestion');
  // firstInjury only repeats the injuries already picked, so it needs no box of its own.
  const withOther = Schema.FIELDS.filter(f => !['trail', 'firstInjury'].includes(f.name) && Array.isArray(f.values) && f.values.includes('other')).map(f => f.name);
  const boxes = Array.from(html.matchAll(/class="trail-suggest[^"]*" data-kind="([^"]+)"/g), m => m[1]);
  assert.deepEqual(boxes.slice().sort(), withOther.slice().sort());
  assert.deepEqual(CATEGORY_KINDS.slice().sort(), withOther.slice().sort());
});

test('honeypot fields are hidden from screen readers and keyboard users', () => {
  const traps = [...html.matchAll(/<div class="anti-spam-trap"([^>]*)>([\s\S]*?)<\/div>/g)];
  // The survey's two, and one per suggestion box (two trail boxes, one per category box).
  const boxes = (html.match(/class="trail-suggest[ "]/g) || []).length;
  assert.deepEqual(traps.map(t => t[2].match(/<input[^>]*>/g).length).sort(), [...Array(boxes).fill(1), 2]);
  traps.forEach(([, attrs, inner]) => {
    assert.match(attrs, /aria-hidden="true"/);
    inner.match(/<input[^>]*>/g).forEach(input => {
      assert.match(input, /tabindex="-1"/);
      assert.match(input, /autocomplete="off"/);
    });
  });
});

test('Open Graph tags use absolute URLs and the image is the 512x512 icon, shown small', () => {
  const meta = name => {
    const m = html.match(new RegExp(`<meta (?:property|name)="${name}" content="([^"]+)"`));
    return m && m[1];
  };
  ['og:title', 'og:description', 'og:url', 'og:image', 'og:site_name', 'twitter:card'].forEach(n => assert.ok(meta(n), n));
  assert.match(meta('og:url'), /^https:\/\/opentrailscience\.org\//);
  assert.match(meta('og:image'), /^https:\/\/opentrailscience\.org\/og-image\.png$/);

  const png = fs.readFileSync(path.join(__dirname, '../public/og-image.png'));
  assert.equal(png.readUInt32BE(16), 512);
  assert.equal(png.readUInt32BE(20), 512);
  assert.equal(meta('og:image:width'), '512');
  assert.equal(meta('og:image:height'), '512');
  assert.equal(meta('twitter:card'), 'summary');
});

test('the home page example card is an image drawn by the real card code', () => {
  const tag = (html.match(/<img class="card-image" src="\/img\/example-card\.webp"[^>]*>/) || [])[0];
  assert.ok(tag, 'example card image');
  assert.ok(fs.existsSync(path.join(__dirname, '../public/img/example-card.webp')));
  assert.match(tag, /width="720" height="900"/);
  assert.match(tag, /alt="Example share card: [^"]+"/);
  assert.doesNotMatch(html, /class="card-face"/, 'no hand-made copy of the card');
});

test('the trail check is on the start page, between the consent box and the start button', () => {
  const gate = html.slice(html.indexOf('id="consent-gate"'), html.indexOf('id="survey-body"'));
  const box = gate.indexOf('id="consent-checkbox"');
  const check = gate.indexOf('id="trail-check"');
  const start = gate.indexOf('id="btn-start-survey"');
  assert.ok(box > 0 && box < check && check < start);
});

test('no field invites password managers or browser autofill', () => {
  for (const [tag] of html.matchAll(/<(?:input|select|textarea)\b[^>]*>/g)) {
    if (/type="(hidden|checkbox|radio)"/.test(tag)) continue;
    for (const attr of ['autocomplete="off"', 'data-1p-ignore', 'data-lpignore="true"', 'data-bwignore', 'data-form-type="other"']) {
      assert.ok(tag.includes(attr), `${tag.slice(0, 70)}… lacks ${attr}`);
    }
  }
  assert.match(html, /<form id="survey-form"[^>]*autocomplete="off"/);
});

test('the documented question wording matches the form', () => {
  const text = html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  for (const f of Schema.FIELDS.filter(f => f.question)) {
    const core = f.question.split(' (')[0];
    assert.ok(text.includes(core), `${f.name}: "${core}" not found in index.html`);
  }
});

test('every element the scripts look up by id exists in the page', () => {
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
  const scripts = app + '\n' + fs.readFileSync(path.join(__dirname, '../public/insights.js'), 'utf-8');
  const used = new Set([...scripts.matchAll(/\$\('([a-z0-9-]+)'\)/g)].map(m => m[1]));
  const missing = [...used].filter(id => !ids.has(id));
  assert.deepEqual(missing, [], `index.html lacks: ${missing.join(', ')}`);
});

test('class attributes contain only class names', () => {
  for (const [, cls] of html.matchAll(/\sclass="([^"]*)"/g)) {
    assert.ok(!/[A-Z][a-z]+ [a-z]+ [a-z]+ [a-z]+/.test(cls) && !/[.!?] [A-Z]/.test(cls), `prose inside a class attribute: "${cls.slice(0, 80)}…"`);
  }
});

test('every required question shows a red * in the form', () => {
  // trainedBeforeHike is the "I didn't train at all" tick box, not a question of its own.
  const missing = Schema.FIELDS.filter(f => f.step && !f.optional && f.question && f.name !== 'trainedBeforeHike')
    .filter(f => html.includes(f.question)) // unit-dependent labels are written by src/app/units.js
    .filter(f => {
      const q = f.question.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // &nbsp; keeps the star on the line of the question's last word.
      return !new RegExp(`${q}(?:\\s|&nbsp;)*(?:<[^>]+>(?:\\s|&nbsp;)*)?<span class="text-red">\\*</span>`).test(html);
    })
    .map(f => f.name);
  assert.deepEqual(missing, []);
});

test('one definition of a long hike: the experience question and the Insights split use the same miles', () => {
  const { LONG_TRAIL_MILES } = require('../netlify/functions/utils/insights');
  const veteran = (html.match(/Already finished a thru-hike of <span data-imperial="(\d+)\+ mi"/) || [])[1];
  const multiWeek = (html.match(/Trips of a week or more, below <span data-imperial="(\d+) mi"/) || [])[1];
  assert.equal(Number(veteran), LONG_TRAIL_MILES, '"Veteran thru-hiker" and the Insights cut-off');
  assert.equal(Number(multiWeek), LONG_TRAIL_MILES, '"Multi-week treks" ends where "Veteran" starts');
});

test('distances in the survey text follow the unit switch (both units given, miles shown first)', () => {
  const spans = [...html.matchAll(/<span data-imperial="([^"]+)" data-metric="([^"]+)">([^<]*)<\/span>/g)];
  assert.ok(spans.length >= 3, 'the nero hint and the two experience options');
  for (const [, imperial, metric, shown] of spans) {
    assert.match(imperial, / mi$/); assert.match(metric, / km$/); assert.equal(shown, imperial);
  }
  const survey = html.slice(html.indexOf('id="view-survey"'), html.indexOf('id="view-success"'));
  const plain = survey.replace(/<!--[\s\S]*?-->/g, '').replace(/<span data-imperial[^>]*>[^<]*<\/span>/g, '').replace(/data-hint="[^"]*"/g, '');
  assert.doesNotMatch(plain.replace(/<[^>]+>/g, ' '), /\b\d[\d,]* ?mi\b \(\d|mileage/, 'no "10 mi (16 km)" pairs or "mileage" left in plain text');
});
