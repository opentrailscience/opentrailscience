/**
 * Insights page: loads insights.json and hands it to insights.js.
 * Part of the browser app (src/app/, bundled by scripts/build-js.js into public/js/app.bundle.js).
 */
import { $, FIRST_HIKERS_GOAL, STATIC_INSIGHTS_URL, state } from './core.js';
import { mySubmissionsAfter, renderFirstHikersProgress } from './home.js';
import { answerText } from './results.js';

// --- INSIGHTS --------------------------------------------------------------------
let insightsLoaded = false;
let shownInsights = null; // what the charts show, to redraw them in the other unit

function drawCharts() {
  window.Insights.render($('insights-charts'), shownInsights, { label: answerText, unitSystem: state.unitSystem });
}
// The mi/km switch at the top of the page (and anywhere else on the site) redraws the charts.
document.addEventListener('ots:unit-system', () => { if (shownInsights) drawCharts(); });

/** The next visit to Insights loads the data again (after submitting or deleting a hike). */
export function markInsightsStale() {
  insightsLoaded = false;
}

export async function loadInsights() {
  if (insightsLoaded || !window.Insights) return;
  let insights = null;
  try {
    const res = await fetch(STATIC_INSIGHTS_URL);
    if (res.ok) insights = await res.json();
  } catch (err) { /* handled below */ }
  // Everything under the charts waits for them (hidden in index.html), so the page doesn't jump.
  ['insights-more', 'insights-bottom'].forEach(id => $(id).classList.remove('hidden'));
  if (!insights || !insights.charts) {
    $('insights-error').hidden = false;
    return;
  }
  $('insights-error').hidden = true;
  insightsLoaded = true;

  const mine = mySubmissionsAfter(insights.generatedAt);
  const total = insights.total + mine.length;
  const early = total < FIRST_HIKERS_GOAL;
  $('insights-meta').textContent = `${total} ${total === 1 ? 'hike' : 'hikes'}`;
  $('insights-locked').classList.toggle('hidden', !early);
  $('insights-charts').classList.toggle('hidden', early);
  $('insights-toolbar').classList.toggle('hidden', early);
  $('insights-units').hidden = early; // the attribute: its inline-flex class would win over .hidden
  // While locked: no thank-you line and no feedback box; the code lookup alone, centred under the locked card.
  $('insights-thanks').hidden = early;
  $('insights-feedback').hidden = early;
  const bottom = $('insights-bottom');
  bottom.classList.toggle('lg:grid-cols-2', !early);
  bottom.classList.toggle('mt-12', !early);
  ['mt-10', 'max-w-2xl', 'mx-auto'].forEach(c => bottom.classList.toggle(c, early));
  if (early) {
    renderFirstHikersProgress($('insights-locked-bar'), $('insights-locked-count'), total, mine.length > 0);
  } else {
    shownInsights = insights;
    drawCharts();
    window.Insights.renderTogether($('insights-together'), $('insights-together-note'), $('insights-together-cards'), insights);
  }
}
