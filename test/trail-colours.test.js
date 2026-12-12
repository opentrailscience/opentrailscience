const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Schema = require('../public/lib/survey-schema');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf-8');
const css = read('public/styles.css');
const insights = read('public/insights.js');
const cssKey = code => code.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const withColour = JSON.parse(insights.match(/const TRAILS_WITH_COLOR = (\[[^\]]*\])/)[1].replace(/'/g, '"'));

test('every trail with a colour has its variable and its dataset-preview tint in styles.css', () => {
  for (const code of withColour) {
    assert.ok(Schema.TRAILS.includes(code), `${code} is not a trail in the schema`);
    assert.match(css, new RegExp(`--chart-trail-${cssKey(code)}:`), `add --chart-trail-${cssKey(code)} in public/styles.css`);
    assert.ok(css.includes(`.trail-chip[data-trail="${code}"] { --c: var(--chart-trail-${cssKey(code)}); }`), `add the .trail-chip rule for ${code}`);
  }
});

test('every trail colour variable belongs to a trail in TRAILS_WITH_COLOR', () => {
  const vars = new Set([...css.matchAll(/--chart-trail-([a-z0-9-]+):/g)].map(m => m[1]));
  vars.delete('other');
  const keys = new Set(withColour.map(cssKey));
  for (const v of vars) assert.ok(keys.has(v), `--chart-trail-${v} has no trail in TRAILS_WITH_COLOR (public/insights.js)`);
});
