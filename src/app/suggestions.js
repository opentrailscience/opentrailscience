/**
 * "Suggest a trail" on the home page and in step 1, and "Suggest a new category"
 * when "Other injury" or "Other reason" (for leaving the trail) is picked.
 * Part of the browser app (src/app/, bundled by scripts/build-js.js into public/js/app.bundle.js).
 */
import { $, errorText } from './core.js';

// --- SUGGEST A TRAIL (home page, and step 1 when an "Other" trail is picked) -------
// --- or a category (an "Other" injury or reason for leaving; the box's data-kind) ---
// Sent on its own to /api/trail-suggestion, never with the survey answers.
const TRAIL_SUGGEST_NOTE = {};
/** The boxes that appear with an "Other" answer in the survey (reset by "Start over"). */
export function surveySuggestBoxes() {
  return [$('trail-suggest-survey-box'), ...document.querySelectorAll('.trail-suggest[data-kind]')];
}

/** Empty and ready again ("Start over", "Add another hike"). */
export function resetTrailSuggestion(box) {
  const input = box.querySelector('.trail-suggest-input');
  input.value = '';
  input.disabled = false;
  box.querySelector('.trail-suggest-send').disabled = false;
  const result = box.querySelector('.trail-suggest-result');
  result.className = 'trail-suggest-result text-xs text-muted mt-2';
  result.textContent = TRAIL_SUGGEST_NOTE[input.id];
}

export function initTrailSuggestions() {
  document.querySelectorAll('.trail-suggest').forEach(box => {
    const input = box.querySelector('.trail-suggest-input');
    const button = box.querySelector('.trail-suggest-send');
    const result = box.querySelector('.trail-suggest-result');
    TRAIL_SUGGEST_NOTE[input.id] = result.textContent;
    const kind = box.getAttribute('data-kind') || 'trail';
    const send = async () => {
      const text = input.value.trim();
      if (!text) {
        result.className = 'trail-suggest-result text-xs mt-2 text-yellow-strong';
        result.textContent = kind === 'trail' ? 'Please enter a trail first.' : 'Please enter a category first.';
        return;
      }
      button.disabled = true;
      result.className = 'trail-suggest-result text-xs mt-2 text-muted';
      result.textContent = 'Sending…';
      try {
        const res = await fetch('/api/trail-suggestion', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(kind === 'trail' ? { trail: text } : { kind, suggestion: text }),
            hp_trail_notes: box.querySelector('.trail-suggest-trap').value
          })
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.success) throw new Error(errorText(res, body.error, `Sending failed (HTTP ${res.status}).`));
        input.disabled = true;
        result.className = 'trail-suggest-result text-xs mt-2 text-blue-strong font-semibold';
        result.textContent = kind === 'trail' ? "Thanks! I'll add the trail as soon as I can." : "Thanks! I'll look at it when I next update the categories.";
      } catch (err) {
        button.disabled = false;
        result.className = 'trail-suggest-result text-xs mt-2 text-red-strong';
        result.textContent = err.message === 'Failed to fetch' ? 'Network error. Please try again.' : err.message;
      }
    };
    button.addEventListener('click', send);
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); if (!button.disabled) send(); }
    });
  });
  const trailSelect = $('field-trail');
  const surveyBox = $('trail-suggest-survey-box');
  const toggle = () => surveyBox.classList.toggle('hidden', !trailSelect.value.startsWith('Other'));
  trailSelect.addEventListener('change', toggle);
  toggle();

  // A category box under every other question with an "Other" answer (its data-kind is the field):
  // a select shows it for "other", a multi-select (pills) while "other" is ticked.
  document.querySelectorAll('.trail-suggest[data-kind]').forEach(box => {
    const kind = box.getAttribute('data-kind');
    const select = $(`field-${kind}`);
    const pills = document.querySelector(`.pill-group[data-field="${kind}"]`);
    const toggle = () => box.classList.toggle('hidden', select
      ? select.value !== 'other'
      : !pills.querySelector('.select-pill.active[data-val="other"]'));
    if (select) select.addEventListener('change', toggle);
    // After the pill's own click or key handler (bubbling), also for a restored draft.
    else ['click', 'keydown'].forEach(type => pills.addEventListener(type, toggle));
    toggle();
  });
}
