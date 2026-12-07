/**
 * Survey step 1: the trail is picked in two steps, region first. #field-trail keeps every trail in
 * its markup (one optgroup per region, which the tests check against the schema); picking a region
 * fills it with only that region's trails. Setting a trail from code (the home page stones, a saved
 * draft) picks its region too. The region is only a way to the trail: it is not an answer.
 * Part of the browser app (src/app/, bundled by scripts/build-js.js into public/js/app.bundle.js).
 */
import { $, Schema, state } from './core.js';
import { applyOptionLabels, updateOptionHint } from './controls.js';

let regions = []; // [{ label, options: [<option>, …] }], read once from the markup

/** The trail's name as the list shows it ("Pacific Crest Trail (PCT)"), whichever region is shown. */
export function trailOptionLabel(code) {
  for (const region of regions) {
    const option = region.options.find(o => o.value === code);
    if (option) return (option.getAttribute('data-label') || option.textContent).trim();
  }
  return null;
}

function regionOf(code) {
  return regions.find(region => region.options.some(o => o.value === code)) || null;
}

/** Fills the trail list with one region's trails ('' = none yet: the list waits for a region). */
function showRegion(label) {
  const trail = $('field-trail');
  const region = regions.find(r => r.label === label);
  const placeholder = new Option(region ? 'Select your trail…' : 'Pick a region first', '', true, true);
  placeholder.disabled = true;
  trail.replaceChildren(placeholder, ...(region ? region.options : []));
  // An option picked earlier stays "selected" while it is out of the list and would win again
  // when its region comes back: always start on the placeholder.
  trail.selectedIndex = 0;
  trail.disabled = !region;
  applyOptionLabels(trail); // the length hints, as for the full list
}

/** Picks a trail from code: its region, then the trail, as if the hiker had chosen both. */
export function selectTrail(code) {
  const region = regionOf(code);
  if (!region) return;
  $('field-trail-region').value = region.label;
  showRegion(region.label);
  const trail = $('field-trail');
  trail.value = code;
  trail.dispatchEvent(new Event('change'));
}

/** Back to the start: no region, no trail (resetting the survey). */
export function resetTrailRegion() {
  $('field-trail-region').selectedIndex = 0;
  showRegion('');
  updateOptionHint($('field-trail'));
}

/** The trail's length in miles from its hint in the list ("about 2,650 mi / 4,265 km"), or null (Camino, "Other"). */
function trailLengthMiles(code) {
  const option = regions.flatMap(region => region.options).find(o => o.value === code);
  const match = option && (option.getAttribute('data-hint') || '').match(/([\d,]+) mi\b/);
  return match ? Number(match[1].replace(/,/g, '')) : null;
}

/**
 * "Continuous" or "Flip-flop" (every mile) with a distance far below the trail's length is most likely a
 * section hike or a typo: ask gently, without blocking. Under three quarters of the length counts as far below.
 */
function updateSectionHikeNote() {
  const code = $('field-trail').value;
  const length = trailLengthMiles(code);
  const typed = Schema.parseNumberInput($('field-totalDistance').value);
  const miles = Number.isFinite(typed) ? Schema.toStoredUnit(typed, 'mi', state.unitSystem) : null;
  const everyMile = ['continuous_purist', 'flip_flop'].includes($('field-completionStatus').value);
  const show = everyMile && length && miles !== null && miles < 0.75 * length;
  $('section-hike-note').classList.toggle('hidden', !show);
  if (show) $('section-hike-trail').textContent = Schema.trailName(code) || code;
}

export function initTrailRegions() {
  const trail = $('field-trail');
  const select = $('field-trail-region');
  regions = Array.from(trail.querySelectorAll('optgroup'), group => ({
    label: group.label,
    options: Array.from(group.querySelectorAll('option'))
  }));
  regions.forEach(region => select.add(new Option(region.label, region.label)));
  ['field-trail', 'field-completionStatus', 'field-totalDistance'].forEach(id => {
    $(id).addEventListener('change', updateSectionHikeNote);
    $(id).addEventListener('input', updateSectionHikeNote);
  });
  document.addEventListener('ots:unit-system', updateSectionHikeNote);
  $('btn-pick-section-hike').addEventListener('click', () => {
    document.querySelector('.choice-card[data-name="completionStatus"][data-value="section_hike"]').click();
  });
  select.addEventListener('change', () => {
    showRegion(select.value);
    trail.dispatchEvent(new Event('change')); // no trail picked yet: directions, hints and "Other" follow
  });
  showRegion('');
}
