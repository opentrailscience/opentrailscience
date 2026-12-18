/**
 * Insights page: charts over the public dataset. The numbers are computed at
 * build time (netlify/functions/utils/insights.js) and loaded from
 * /data/insights.json.
 *
 *   Insights.render(container, insights, { label, unitSystem })
 *
 * `label(field, value)` turns a stored answer into the words the survey used;
 * `unitSystem` is 'imperial' (default) or 'metric' (the switch at the top of the page).
 *
 * With few hikes the page only describes: who answered, what they used, every
 * hike as a dot, the first four weeks, injuries and illness, how hikes ended.
 * The comparisons between groups follow once insights.json has them (30 hikes
 * per group), "things that go together" from 300 hikes.
 *
 * Chart conventions: bars colored by category (see the color notes below), at
 * most 18px thick with a 4px rounded end, a hairline baseline, the value at each
 * bar's tip (no hover box repeating it) and a table view under every chart.
 */
(function () {
  'use strict';

  // Colors are CSS variables (public/styles.css, one set per theme), so switching
  // light/dark recolors the charts. Every bar, dot and swatch has an ink outline.
  // Trails with a colour of their own (--chart-trail-* in styles.css, the same everywhere): the cairn's, plus every trail
  // that reached 3 hikes (npm run new-entries names the ones still missing). The rest grey.
  const TRAILS_WITH_COLOR = ['PCT', 'AT', 'CDT', 'CT', 'TMB', 'JMT', 'TA', 'CDS', 'WHW', 'PNT'];
  /** Answers that have no colour of their own: one calm colour, the most common answer a shade darker. */
  const calm = rows => { const top = Math.max(...rows.map(r => r.n)); return row => (row.n === top ? 'var(--chart-calm-top)' : 'var(--chart-calm)'); };
  const trailColor = key => `var(--chart-trail-${TRAILS_WITH_COLOR.includes(key) ? key.toLowerCase().replace(/[^a-z0-9]+/g, '-') : 'other'})`;
  // Long and short trails in the dot plots and the first four weeks.
  const GROUP_COLOR = { long: 'var(--chart-long)', short: 'var(--chart-short)', all: 'var(--terracotta)' };
  // "DIY chart": the other answers in matplotlib's tab10 order (styles.css), most common first. Outcome
  // keeps fixed colours: finished orange, skipped parts blue, flip-flop green, ended early red (section hike grey).
  const CATS = [0, 1, 2, 3, 4, 5, 6].map(i => `var(--chart-cat-${i})`);
  const cat = i => CATS[i % CATS.length];
  const OUTCOME_CAT = { continuous_purist: cat(1), skipped_sections: cat(0), flip_flop: cat(2), quit_early: cat(3), section_hike: 'var(--chart-outcome-section_hike)' };

  const round1 = v => Math.round(v * 10) / 10;

  // Units: insights.json is in imperial units (as stored); `metric` is set by each render.
  let metric = false;
  const METRIC = { lb: ['kg', 0.45359237], mi: ['km', 1.609344], 'mi/day': ['km/day', 1.609344], ft: ['m', 0.3048], in: ['cm', 2.54] };
  const inUnit = (v, unit) => (metric && METRIC[unit] ? v * METRIC[unit][1] : v);
  const unitName = unit => (metric && METRIC[unit] ? METRIC[unit][0] : unit);
  const number = (v, decimals) => v.toLocaleString('en-US', { maximumFractionDigits: decimals }).replace(/^-/, '−'); // a real minus sign
  /** "14.5 lb" or "6.6 kg": a stored value in the unit chosen at the top of the page. */
  const fmt = (v, unit, decimals = 1) => {
    const n = number(inUnit(v, unit), decimals);
    return !unit ? n : unit === '%' ? `${n}%` : `${n} ${unitName(unit)}`;
  };
  const signed = (v, unit, decimals) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v), unit, decimals)}`;

  // The comparisons: titles and units per chart; the rows come from insights.json.
  const COMPARISONS = [
    {
      id: 'baseWeightByOutcome',
      title: 'Median base weight by outcome',
      subtitle: 'Pack base weight of hikers who finished, flip-flopped, section-hiked or went home early.',
      unit: ' lb',
      valueText: row => fmt(row.value, 'lb'),
      nLabel: 'hikers',
      color: row => `var(--chart-outcome-${row.key})` // the outcome colors of the survey cards
    },
    {
      id: 'finishRateByTrail',
      title: 'Finish rate by trail',
      subtitle: 'Share of thru-hike attempts that reached the end (continuous or flip-flop). Section hikes are left out.',
      unit: '%',
      max: 100,
      nLabel: 'attempts',
      color: row => trailColor(row.key)
    },
    {
      id: 'injuryRateByFirstWeek',
      title: 'Injury rate by first-week mileage',
      subtitle: 'Share of hikers with a trail-altering injury, by average distance a day in their first week.',
      unit: '%',
      max: 100,
      nLabel: 'hikers',
      // The bins are 10, 15 and 20 mi a day (utils/insights.js); labelled here in the chosen unit.
      rowLabel: row => {
        const d = v => number(inUnit(v, 'mi'), 0);
        const per = unitName('mi/day');
        return [`Under ${d(10)} ${per}`, `${d(10)} to ${metric ? d(15) : 14} ${per}`, `${d(15)} to ${metric ? d(20) : 19} ${per}`, `${d(20)}+ ${per}`][row.key] || row.label;
      },
      color: row => `var(--chart-ramp-${row.key})` // ordered bins: one green, light to dark
    }
  ];

  // Every hike as a dot: how to write the values.
  const SPREADS = [
    { id: 'baseWeightLbs', title: 'Base weight', subtitle: 'Pack weight without food, water and fuel.', unit: 'lb', format: v => fmt(v, 'lb') },
    { id: 'averageDailyMiles', title: 'Daily distance', subtitle: 'Distance divided by days on trail, zero days included.', unit: 'mi/day', format: v => `${fmt(v, 'mi')} a day` },
    { id: 'daysOnTrail', title: 'Days on trail', subtitle: 'Each group on its own scale.', unitWord: 'days', ownScales: true, format: v => `${Math.round(v)} days` },
    { id: 'weightChangeLbs', title: 'Body weight change', unit: 'lb', format: v => signed(v, 'lb') },
  ];

  // --- Building blocks ------------------------------------------------------------

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function svg(tag, attrs) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs || {}).forEach(([k, v]) => node.setAttribute(k, v));
    return node;
  }

  function median(sorted) {
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  // The tables behind the charts of the section being built: one "Show the numbers" at its end.
  let numbers = null; // { panel, tables: [{ title, node }] }
  let figureTitle = ''; // the chart whose table comes next

  /** A chart as a figure: a title over a thin line, at its natural height (no box). */
  function card(title, subtitle) {
    figureTitle = title;
    const box = el('div', 'chart-figure relative flex flex-col min-w-0 border-t border-line pt-4');
    box.appendChild(el('h3', 'font-bold', title));
    if (subtitle) box.appendChild(el('p', 'text-xs text-muted mt-1', subtitle));
    return box;
  }

  /** Puts the section's tables under one "Show the numbers" at its end. */
  function flushNumbers() {
    if (!numbers || !numbers.tables.length) { numbers = null; return; }
    const details = el('details', 'mt-8 text-xs');
    details.appendChild(el('summary', 'inline-flex items-center min-h-11 cursor-pointer text-sm font-semibold text-secondary hover:text-ink underline underline-offset-4', 'Show the numbers'));
    const list = el('div', 'grid grid-cols-1 lg:grid-cols-2 gap-x-12 gap-y-6 mt-3');
    numbers.tables.forEach(({ title, node }) => {
      const item = el('div', 'min-w-0');
      item.append(el('h4', 'text-xs font-bold text-ink-soft', title), node);
      list.appendChild(item);
    });
    details.appendChild(list);
    numbers.panel.appendChild(details);
    numbers = null;
  }

  let sectionNav = null; // the row of section links above the charts (#insights-nav)

  function section(container, title, intro) {
    flushNumbers();
    const id = `insights-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`;
    if (sectionNav) {
      const link = el('a', 'inline-flex items-center min-h-11 text-sm font-semibold text-secondary hover:text-ink underline underline-offset-4 decoration-[var(--color-line)] hover:decoration-current', title);
      link.href = `#${id}`;
      // Scrolled to here, not followed: the router would read the #hash as an old link.
      link.addEventListener('click', event => { event.preventDefault(); document.getElementById(id).scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      sectionNav.appendChild(link);
    }
    const panel = el('section', 'insights-section pt-12 scroll-mt-24');
    panel.id = id;
    panel.appendChild(el('h2', 'text-2xl font-extrabold', title));
    if (intro) panel.appendChild(el('p', 'text-sm text-muted mt-1 max-w-3xl', intro));
    const grid = el('div', 'grid grid-cols-1 lg:grid-cols-2 lg:items-start gap-x-12 gap-y-10 mt-6');
    panel.appendChild(grid);
    container.appendChild(panel);
    numbers = { panel, tables: [] };
    return grid;
  }

  function empty(box) {
    box.appendChild(el('p', 'mt-6 text-sm text-muted', 'Not enough answers for this chart yet.'));
  }

  /** A chart's table: listed under the section's "Show the numbers" (flushNumbers). */
  function table(headers, rows) {
    if (numbers) numbers.tables.push({ title: figureTitle, node: tableNode(headers, rows) });
    return document.createDocumentFragment(); // nothing in the chart itself
  }

  /** A place in "Show the numbers" that a chart refills when it is redrawn (DIY chart). */
  function numbersSlot() {
    const slot = el('div');
    if (numbers) numbers.tables.push({ title: figureTitle, node: slot });
    return slot;
  }

  function tableNode(headers, rows) {
    const wrap = el('div', 'overflow-x-auto');
    const t = el('table', 'mt-1 w-full text-left');
    const head = el('tr', 'text-muted border-b border-subtle');
    headers.forEach(h => head.appendChild(el('th', 'py-1.5 pr-3 font-medium', h)));
    t.appendChild(head);
    rows.forEach(cells => {
      const tr = el('tr', 'border-b border-subtle/60 text-secondary');
      cells.forEach((c, i) => tr.appendChild(el('td', `py-1.5 pr-3${i ? ' tabular-nums' : ''}`, String(c))));
      t.appendChild(tr);
    });
    wrap.appendChild(t);
    return wrap;
  }

  function legend(entries) {
    const box = el('div', 'mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted');
    entries.forEach(entry => {
      const item = el('span', 'inline-flex items-center gap-1.5');
      const swatch = el('span', `chart-swatch inline-block w-2.5 h-2.5 ${entry.round ? 'rounded-full' : 'rounded-sm'}`);
      swatch.style.backgroundColor = entry.color;
      item.append(swatch, document.createTextNode(entry.label));
      box.appendChild(item);
    });
    return box;
  }

  /** Round tick values between lo and hi (1, 2, 2.5 or 5 times a power of ten), about `count` of them. */
  function niceTicks(lo, hi, count, whole) {
    const raw = (hi - lo) / count, pow = 10 ** Math.floor(Math.log10(raw));
    let step = [1, 2, 2.5, 5, 10].map(m => m * pow).find(st => st >= raw);
    if (whole) step = Math.max(1, Math.round(step));
    const ticks = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) ticks.push(Math.round(v * 1e6) / 1e6 || 0); // || 0: never "-0"
    return { ticks, step };
  }

  // --- Bars -----------------------------------------------------------------------

  function describeRow(chart, row) {
    const n = row.of ? `${row.n} of ${row.of} ${chart.nLabel}` : `${row.n} ${chart.nLabel}`;
    const value = chart.valueText ? chart.valueText(row) : `${row.value}${chart.unit}`;
    return { value, tip: row.of ? `${value} (${row.n})` : value, n };
  }

  function renderBars(box, chart, rows) {
    const max = chart.max || Math.max(...rows.map(r => r.value)) * 1.15;
    const list = el('div', 'mt-5 space-y-1.5');
    list.setAttribute('role', 'list');
    // `foldSingles: 'trails'`: the answers given by one hike each fold into a row that opens (from three of them).
    const singles = chart.foldSingles ? rows.filter(r => r.n === 1) : [];
    const folded = singles.length >= 3 ? singles : [];
    const extra = el('div', 'hidden space-y-1.5');
    extra.id = `fold-${Math.random().toString(36).slice(2, 9)}`;
    extra.setAttribute('role', 'list');

    rows.forEach(row => {
      const text = describeRow(chart, row);
      const item = el('div', 'grid grid-cols-1 sm:grid-cols-[10rem_1fr] sm:items-center gap-x-3 gap-y-1 py-1 rounded-md outline-hidden focus-visible:ring-2 focus-visible:ring-blue-mid cursor-default');
      item.setAttribute('role', 'listitem');
      item.tabIndex = 0;
      item.setAttribute('aria-label', `${row.label}: ${text.value}, ${text.n}`);

      const label = el('div', 'text-xs text-secondary sm:text-right break-words', row.label);

      // Bar area: hairline baseline on the left, value at the bar's tip.
      const track = el('div', 'flex items-center gap-2 border-l border-line min-h-[24px]');
      const bar = el('div', 'chart-bar h-[18px] rounded-r transition');
      bar.style.width = `${Math.max(0.5, (row.value / max) * 85)}%`;
      bar.style.backgroundColor = chart.color(row);
      const value = el('span', 'text-xs font-semibold text-ink-soft whitespace-nowrap', text.tip);
      track.append(bar, value);
      item.append(label, track);

      (folded.includes(row) ? extra : list).appendChild(item);
    });

    box.append(list);
    if (folded.length) {
      const toggle = el('button', 'self-start mt-1 min-h-[44px] text-xs font-semibold text-secondary hover:text-ink underline underline-offset-2 text-left sm:ml-[calc(10rem+0.75rem)]');
      toggle.type = 'button';
      toggle.setAttribute('aria-controls', extra.id);
      const show = open => {
        extra.classList.toggle('hidden', !open);
        toggle.setAttribute('aria-expanded', String(open));
        toggle.textContent = open ? `Hide the ${folded.length} ${chart.foldSingles} with one hike each` : `${folded.length} more ${chart.foldSingles} with one hike each`;
      };
      toggle.addEventListener('click', () => show(extra.classList.contains('hidden')));
      show(false);
      box.append(extra, toggle);
    }
    if (chart.legend) box.appendChild(legend(chart.legend(rows)));
    box.appendChild(table(['Answer', 'Share', 'Hikers'], rows.map(row => {
      const text = describeRow(chart, row);
      return [row.label, text.value, text.n];
    })));
  }

  // --- Pies -----------------------------------------------------------------------

  /**
   * A pie for answers that split everyone into a few parts (one answer per hike): slices with an
   * ink outline, the shares next to it and the table under it, like the bars.
   */
  function renderPie(box, chart, all) {
    const rows = all.filter(r => r.n > 0); // answers nobody gave get no slice
    const total = rows.reduce((sum, r) => sum + r.n, 0);
    const wrap = el('div', 'mt-5 flex flex-col sm:flex-row sm:items-center gap-6');
    const size = 160, c = size / 2, rad = c - 2;
    const pie = svg('svg', { viewBox: `0 0 ${size} ${size}`, width: size, height: size, class: 'block overflow-visible', role: 'group' });
    // Hover, keyboard focus or tap on a slice (or its legend row): the other slices fade, the row is
    // bolded and a small label sits at the slice, like the dot charts' labels.
    const holder = el('div', 'relative shrink-0 self-center');
    const tip = el('span', 'hidden absolute z-10 pointer-events-none whitespace-nowrap px-2 py-1 rounded-md text-xs bg-sunken text-ink border border-line');
    const slices = [], items = [];
    const highlight = i => {
      slices.forEach((sl, j) => { sl.style.opacity = i === null || i === j ? '' : '0.35'; });
      items.forEach((it, j) => it.classList.toggle('font-bold', i === j));
      if (i === null) { tip.classList.add('hidden'); return; }
      const row = rows[i];
      tip.textContent = `${row.label}: ${row.value}% (${row.n})`;
      tip.classList.remove('hidden');
      const mid = slices[i].dataset.mid === undefined ? null : Number(slices[i].dataset.mid);
      const [px, py] = mid === null ? [c, c] : [c + rad * 0.6 * Math.cos(mid), c + rad * 0.6 * Math.sin(mid)];
      tip.style.left = `${px}px`;
      tip.style.top = `${py}px`;
      tip.style.transform = 'translate(-50%, calc(-100% - 6px))';
    };
    let angle = -Math.PI / 2;
    rows.forEach((row, i) => {
      const share = row.n / total;
      let slice;
      if (share >= 0.9999) slice = svg('circle', { cx: c, cy: c, r: rad });
      else {
        const end = angle + share * 2 * Math.PI;
        const p = a => `${c + rad * Math.cos(a)},${c + rad * Math.sin(a)}`;
        slice = svg('path', { d: `M${c},${c} L${p(angle)} A${rad},${rad} 0 ${share > 0.5 ? 1 : 0} 1 ${p(end)} Z` });
        slice.dataset.mid = String((angle + end) / 2);
        angle = end;
      }
      slice.setAttribute('stroke-width', 1.5);
      slice.setAttribute('stroke-linejoin', 'round');
      slice.style.fill = chart.color(row);
      slice.style.stroke = 'var(--strong-border)';
      slice.classList.add('cursor-pointer');
      slice.style.transition = 'opacity 120ms';
      slice.style.outline = 'none'; // the fading and the label show the focus; a square outline doesn't fit a slice
      slice.setAttribute('tabindex', '0');
      slice.setAttribute('role', 'img');
      slice.setAttribute('aria-label', `${row.label}: ${row.value}%, ${row.n} ${chart.nLabel}`);
      slice.addEventListener('pointerenter', () => highlight(i));
      slice.addEventListener('pointerleave', () => highlight(null));
      slice.addEventListener('focus', () => highlight(i));
      slice.addEventListener('blur', () => highlight(null));
      slice.addEventListener('click', () => highlight(i)); // phones: a tap shows it
      slices.push(slice);
      pie.appendChild(slice);
    });
    pie.setAttribute('aria-label', rows.map(r => `${r.label}: ${r.value}%, ${r.n} ${chart.nLabel}`).join('; '));
    const list = el('ul', 'space-y-2 text-xs');
    rows.forEach(row => {
      const item = el('li', 'flex items-center gap-2');
      const swatch = el('span', 'chart-swatch inline-block w-3 h-3 rounded-sm shrink-0');
      swatch.style.backgroundColor = chart.color(row);
      item.append(swatch, el('span', 'text-secondary', row.label), el('span', 'font-semibold text-ink-soft whitespace-nowrap', `${row.value}% (${row.n})`));
      const i = items.length;
      item.addEventListener('pointerenter', () => highlight(i));
      item.addEventListener('pointerleave', () => highlight(null));
      items.push(item);
      list.appendChild(item);
    });
    // A tap anywhere else hides the label again.
    document.addEventListener('pointerdown', e => { if (!holder.contains(e.target) && !list.contains(e.target)) highlight(null); });
    holder.append(pie, tip);
    wrap.append(holder, list);
    box.appendChild(wrap);
    box.appendChild(table(['Answer', 'Share', 'Hikers'], rows.map(row => [row.label, `${row.value}%`, row.n])));
  }

  /** A card of shares from { answered, rows: [{ key, n }] }: how many hikes gave each answer. */
  function countCard(grid, title, subtitle, data, opts) {
    const box = card(title, subtitle);
    const rows = (data && data.rows) || [];
    if (!rows.length) empty(box);
    else {
      const of = opts.of || data.answered;
      const shares = rows.map((r, i) => ({ key: r.key, label: opts.label(r.key), value: Math.round((r.n / of) * 100), n: r.n, of, index: i }));
      const chart = { unit: '%', nLabel: opts.nLabel || 'hikers', color: opts.color || calm(shares), foldSingles: opts.foldSingles };
      (opts.pie ? renderPie : renderBars)(box, chart, shares);
    }
    grid.appendChild(box);
    return box;
  }

  // --- Every hike as a dot --------------------------------------------------------

  /**
   * One row of dots per group on a shared scale, a line at each group's median, and
   * the lowest and highest values under it. Dots that would overlap stack upwards.
   */
  function renderDots(box, spec, groups) {
    const all = groups.flatMap(g => g.values);
    // The scale starts and ends on a round number in the unit shown, so the ruler under the dots
    // has equally spaced numbers with one at each end.
    const factor = inUnit(1, spec.unit);
    let shownLo = Math.min(...all) * factor, shownHi = Math.max(...all) * factor;
    if (shownLo === shownHi) { shownLo -= 1; shownHi += 1; }
    const { step } = niceTicks(shownLo, shownHi, 5, spec.unitWord === 'days');
    const first = Math.floor(shownLo / step + 1e-9) * step, last = Math.ceil(shownHi / step - 1e-9) * step;
    const ticks = [];
    for (let t = first; t <= last + step / 2; t += step) ticks.push(Math.round(t * 1e6) / 1e6 || 0);
    const lo = first / factor, hi = last / factor;
    const x = v => ((v - lo) / (hi - lo)) * 100;

    const plot = el('div', 'mt-5 space-y-5');
    plot.setAttribute('aria-hidden', 'true');
    groups.forEach(g => {
      const row = el('div');
      row.appendChild(el('div', 'text-xs text-secondary', groupCount(g.label, g.values.length)));
      // Stack: a dot goes into the lowest lane where it doesn't touch the previous dot.
      const lanes = [];
      const dots = g.values.map(v => {
        const pos = x(v);
        let lane = lanes.findIndex(last => pos - last >= 2.6);
        if (lane === -1) { lane = lanes.length; lanes.push(pos); } else lanes[lane] = pos;
        return { pos, lane };
      });
      const track = el('div', 'relative mt-2 border-b border-line');
      track.style.height = `${lanes.length * 9 + 6}px`;
      dots.forEach((d, i) => {
        const dot = el('span', 'chart-swatch absolute w-2.5 h-2.5 rounded-full');
        dot.style.left = `calc(${d.pos}% - 5px)`;
        dot.style.bottom = `${d.lane * 9 + 2}px`;
        dot.style.backgroundColor = g.color;
        // A group with `labels` says what each dot is, on hover, focus or tap: "1,800 mi: Achilles tendinitis".
        if (g.labels) dotLabel(track, dot, `${spec.format(g.values[i])}${g.joiner || ': '}${g.labels[i]}`);
        track.appendChild(dot);
      });
      const mid = median(g.values);
      const line = el('span', 'absolute -top-1 -bottom-1 w-0.5 bg-ink');
      line.style.left = `calc(${x(mid)}% - 1px)`;
      track.appendChild(line);
      row.append(track, el('div', 'text-xs text-muted mt-1', `Median ${spec.format(mid)}`));
      plot.appendChild(row);
    });
    // A ruler under the dots: round numbers in the unit shown, the unit under the last one.
    const ruler = el('div', 'relative h-7 border-t border-line text-[11px] text-muted font-mono keep-mono');
    const unitLabel = spec.unit ? unitName(spec.unit) : spec.unitWord || '';
    ticks.forEach(t => {
      const at = x(t / factor);
      const mark = el('span', 'absolute top-0 w-px h-2');
      mark.style.left = `${at}%`;
      mark.style.backgroundColor = 'var(--strong-border)';
      const text = el('span', 'absolute top-2.5 -translate-x-1/2 whitespace-nowrap', number(t, step >= 1 ? 0 : 1));
      text.style.left = `${at}%`;
      ruler.append(mark, text);
    });
    plot.appendChild(ruler);
    if (unitLabel) plot.appendChild(el('div', '!mt-0 text-right text-[11px] text-muted font-mono keep-mono', unitLabel));
    box.appendChild(plot);

    // The same as text, for screen readers and exact numbers.
    const summary = groups.map(g => `${g.label}: ${g.values.length} hikes, median ${spec.format(median(g.values))}`).join('; ');
    box.setAttribute('aria-label', `${spec.title}. ${summary}.`);
    box.appendChild(table(['Group', 'Hikes', 'Lowest', 'Median', 'Highest'], groups.map(g =>
      [g.label, g.values.length, spec.format(g.values[0]), spec.format(median(g.values)), spec.format(g.values[g.values.length - 1])])));
  }

  // Long and shorter trails apart; for one trail (the trail filter) its long and shorter hikes.
  const longLabel = miles => `Long ${trailFilter ? 'hikes' : 'trails'} (${fmt(miles, 'mi', 0)} or more)`;
  const groupLabel = (key, miles) => (key === 'long' ? longLabel(miles) : `Shorter ${trailFilter ? 'hikes' : 'trails'}`);
  const groupCount = (text, n) => `${text} · ${n} ${n === 1 ? 'hike' : 'hikes'}`;

  /** A dot that shows what it is: a small label above it on hover, keyboard focus or tap. */
  function dotLabel(track, dot, text) {
    dot.classList.add('cursor-pointer');
    dot.tabIndex = 0;
    dot.setAttribute('role', 'img');
    dot.setAttribute('aria-label', text);
    const tip = el('span', 'hidden absolute z-10 pointer-events-none whitespace-nowrap px-2 py-1 rounded-md text-xs bg-sunken text-ink border border-line', text);
    const show = () => {
      track.querySelectorAll('.dot-label').forEach(t => t.classList.add('hidden'));
      tip.classList.remove('hidden');
      tip.style.bottom = `calc(${dot.style.bottom} + 16px)`;
      // Kept inside the chart: anchored left near the left edge, right near the right edge.
      const pos = parseFloat(dot.style.left.replace('calc(', ''));
      tip.style.left = pos > 60 ? '' : `calc(${pos}% - 6px)`;
      tip.style.right = pos > 60 ? `calc(${100 - pos}% - 6px)` : '';
    };
    const hide = () => tip.classList.add('hidden');
    tip.classList.add('dot-label');
    dot.addEventListener('pointerenter', show);
    dot.addEventListener('pointerleave', hide);
    dot.addEventListener('focus', show);
    dot.addEventListener('blur', hide);
    dot.addEventListener('click', show); // phones: a tap shows it, another tap elsewhere hides it
    track.appendChild(tip);
  }

  function spreadGroups(data, longMiles, label) {
    // Each dot's trail, when insights.json has them (older files have the values only).
    const trails = list => (list && label ? { labels: list.map(code => label('trail', code)), joiner: ' · ' } : {});
    const groups = [
      Object.assign({ key: 'long', label: groupLabel('long', longMiles), values: (data && data.long) || [] }, trails(data && data.longTrails)),
      Object.assign({ key: 'short', label: groupLabel('short', longMiles), values: (data && data.short) || [] }, trails(data && data.shortTrails))
    ].filter(g => g.values.length).map(g => Object.assign(g, { color: GROUP_COLOR[g.key] }));
    return groups;
  }

  // --- The first four weeks -------------------------------------------------------

  function renderRampUp(box, stored, longMiles, label) {
    const hikes = stored.map(h => ({ long: h.long, trail: h.trail, miles: h.miles.map(v => (v === null ? null : round1(inUnit(v, 'mi')))) }));
    const unit = unitName('mi');
    // Drawn at about the width it is shown (the card spans both columns), so the 12px labels stay 12px.
    const W = Math.round(Math.min(1100, Math.max(300, window.innerWidth - 90))), H = W < 560 ? 240 : 300, L = 60, R = 36, T = 12, B = 34;
    // Round ticks (0, 10, 20, 30 …), the top one above the highest week.
    const highest = Math.max(...hikes.flatMap(h => h.miles.filter(v => v !== null)));
    const { step } = niceTicks(0, highest, 3, true);
    const top = Math.max(step, Math.ceil(highest / step) * step);
    const yTicks = [];
    for (let v = 0; v <= top + 1e-9; v += step) yTicks.push(Math.round(v * 1e6) / 1e6);
    const x = i => L + (i * (W - L - R)) / 3;
    const y = v => T + (1 - v / top) * (H - T - B);
    const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'mt-5 w-full h-auto', role: 'img' });

    yTicks.forEach(v => {
      const grid = svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v) });
      grid.style.stroke = 'var(--soft-border)';
      const label = svg('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 12 });
      label.style.fill = 'var(--text-muted)';
      label.textContent = `${v} ${unit}`;
      chart.append(grid, label);
    });
    [0, 1, 2, 3].forEach(i => {
      const label = svg('text', { x: x(i), y: H - 10, 'text-anchor': 'middle', 'font-size': 12 });
      label.style.fill = 'var(--text-muted)';
      label.textContent = `Week ${i + 1}`;
      chart.appendChild(label);
    });

    // One thin line per hike (broken where a week is unknown), then each group's median on top.
    const path = (miles, color, width, opacity) => {
      let d = '';
      miles.forEach((v, i) => {
        if (v === null) return;
        d += `${d && miles[i - 1] !== null && i > 0 ? 'L' : 'M'}${x(i)},${y(v)} `;
      });
      const p = svg('path', { d, fill: 'none', 'stroke-width': width, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
      p.style.stroke = color;
      p.style.opacity = opacity;
      return p;
    };
    const lines = hikes.map(h => chart.appendChild(path(h.miles, GROUP_COLOR[h.long ? 'long' : 'short'], 1.5, 0.5)));
    // Each line says whose trail it is, on hover or tap: "Colorado Trail: 12 · 14 · 15 · 16 mi a day".
    if (label && hikes.some(h => h.trail)) {
      box.classList.add('relative');
      const tip = el('div', 'hidden absolute z-10 pointer-events-none whitespace-nowrap px-2 py-1 rounded-md text-xs bg-sunken text-ink border border-line');
      hikes.forEach((h, i) => {
        if (!h.trail) return;
        const hit = path(h.miles, 'transparent', 12, 1); // a wider, invisible line that is easier to point at
        hit.style.pointerEvents = 'stroke';
        hit.style.cursor = 'pointer';
        const text = `${label('trail', h.trail)}: ${h.miles.map(v => (v === null ? '–' : v)).join(' · ')} ${unit} a day`;
        const show = event => {
          lines.forEach(l => { l.style.opacity = 0.5; l.setAttribute('stroke-width', 1.5); });
          lines[i].style.opacity = 1;
          lines[i].setAttribute('stroke-width', 3);
          tip.textContent = text;
          tip.classList.remove('hidden');
          const r = box.getBoundingClientRect();
          const left = Math.min(Math.max(0, event.clientX - r.left + 10), r.width - tip.offsetWidth);
          tip.style.left = `${left}px`;
          tip.style.top = `${event.clientY - r.top - 36}px`;
        };
        hit.addEventListener('pointerenter', show);
        hit.addEventListener('pointermove', show);
        hit.addEventListener('click', show);
        hit.addEventListener('pointerleave', () => { tip.classList.add('hidden'); lines[i].style.opacity = 0.5; lines[i].setAttribute('stroke-width', 1.5); });
        chart.appendChild(hit);
      });
      box.appendChild(tip);
    }

    const groups = [['long', groupLabel('long', longMiles)], ['short', groupLabel('short', longMiles)]]
      .map(([key, label]) => {
        const list = hikes.filter(h => h.long === (key === 'long'));
        const medians = [0, 1, 2, 3].map(i => {
          const vals = list.map(h => h.miles[i]).filter(v => v !== null).sort((a, b) => a - b);
          return { n: vals.length, value: vals.length ? round1(median(vals)) : null };
        });
        return { key, label, hikes: list.length, medians };
      })
      .filter(g => g.hikes);
    groups.forEach(g => {
      chart.appendChild(path(g.medians.map(m => m.value), 'var(--strong-border)', 5, 1));
      chart.appendChild(path(g.medians.map(m => m.value), GROUP_COLOR[g.key], 3, 1));
    });
    chart.setAttribute('aria-label', groups.map(g => `${g.label}, median ${unit} a day in weeks 1 to 4: ${g.medians.map(m => (m.value === null ? 'no answers' : m.value)).join(', ')}`).join('; '));
    box.appendChild(chart);
    box.appendChild(legend(groups.map(g => ({ label: groupCount(g.label, g.hikes), color: GROUP_COLOR[g.key] }))));
    box.appendChild(el('p', 'text-xs text-muted mt-2', 'Thin lines: one hike each. Thick lines: the median of each week.'));
    box.appendChild(table(['Week', ...groups.map(g => `${g.label}: median`)], [0, 1, 2, 3].map(i =>
      [`Week ${i + 1}`, ...groups.map(g => (g.medians[i].value === null ? '–' : `${g.medians[i].value} ${unit} · ${g.medians[i].n} hikes`))])));
  }

  // --- DIY chart --------------------------------------------------------------------

  // The axes to choose from (the columns of insights.json's points), with their units.
  // `ordered`: an answer from a list with an order, stored as its position; the axis shows the answers.
  const AXES = {
    ageBand: { label: 'Age', ordered: ['20-and-under', '21-24', '25-29', '30-34', '35-39', '40-44', '45-49', '50-54', '55-59', '60-64', '65-69', '70+'] },
    heightInches: { sym: ['H'], label: 'Height', unit: 'in', decimals: 0 },
    preTrailWeightLbs: { sym: ['W', 'pre'], label: 'Body weight before the hike', unit: 'lb' },
    postTrailWeightLbs: { sym: ['W', 'post'], label: 'Body weight after the hike', unit: 'lb' },
    weightChangeLbs: { sym: ['ΔW'], label: 'Body weight change', unit: 'lb', signed: true },
    priorExperience: { label: 'Experience before the hike', ordered: ['none', 'weekend_trips', 'multi_week_trips', 'previous_thru_hike'] },
    preTrailFitnessRating: { sym: ['Fit'], label: 'Fitness before the hike (1 to 10)', decimals: 0, one: 'fitness point', many: 'fitness points' },
    trainingFocus: { sym: ['Train'], label: 'Training: cardio (0) to strength (1)', decimals: 2, perPhrase: 'from all cardio (0) to all strength (1)' },
    baseWeightLbs: { sym: ['W', 'base'], label: 'Base weight', unit: 'lb' },
    maxHeavyLoadLbs: { sym: ['W', 'max'], label: 'Heaviest pack weight', unit: 'lb' },
    shoePairsUsed: { sym: ['Shoes'], label: 'Pairs of shoes used', decimals: 0, one: 'pair of shoes', many: 'pairs of shoes' },
    hikeYear: { sym: ['Year'], label: 'Year of the hike', decimals: 0, plain: true, perPhrase: 'for each year later' },
    plannedDistanceMiles: { sym: ['D', 'plan'], label: 'Planned distance', unit: 'mi', decimals: 0 },
    totalDistanceMiles: { sym: ['D'], label: 'Distance hiked', unit: 'mi', decimals: 0 },
    daysOnTrail: { sym: ['Days'], label: 'Days on trail', decimals: 0, one: 'day on trail', many: 'days on trail' },
    averageDailyMiles: { sym: ['D', 'day'], label: 'Daily distance', unit: 'mi/day' },
    totalZeroDays: { sym: ['Zero'], label: 'Zero days', decimals: 0, one: 'zero day', many: 'zero days' },
    totalNeroDays: { sym: ['Nero'], label: 'Nero days', decimals: 0, one: 'nero day', many: 'nero days' },
    totalElevationGainFt: { sym: ['Elev'], label: 'Elevation gain', unit: 'ft', decimals: 0 },
    averageCalories: { sym: ['kcal'], label: 'Calories eaten per day', decimals: 0, one: 'calorie a day', many: 'calories a day' },
    hoursSleepPerNight: { sym: ['Sleep'], label: 'Hours of sleep per night', one: 'hour of sleep', many: 'hours of sleep' },
    sleepQualityRating: { sym: ['Q', 'sleep'], label: 'Sleep quality (1 to 10)', decimals: 0, one: 'sleep quality point', many: 'sleep quality points' },
    percentHikingAlone: { sym: ['Alone'], label: 'Time hiking alone', unit: '%', decimals: 0 },
    painkillerUse: { label: 'Painkillers', ordered: ['never', 'sometimes', 'daily'] },
    consideredQuitting: { label: 'Seriously thought about quitting', ordered: ['never', 'once_or_twice', 'several_times', 'almost_constantly'] },
    overallEnjoymentRating: { sym: ['Joy'], label: 'Enjoyment (1 to 10)', decimals: 0, one: 'enjoyment point', many: 'enjoyment points' }
  };
  // The choice survives a re-render (switching units): kept here, not in the page.
  const picked = { x: 'daysOnTrail', y: 'totalZeroDays', colour: 'long', trails: null, zoom: true }; // trails: the ones coloured (Colour: Trail)
  // "Colour by": long or shorter trail, or one of the answers in insights.json's points.kinds.
  const COLOUR_BY = [['long', 'Long or shorter trail'], ['trail', 'Trail'], ['completionStatus', 'Outcome'], ['shelterType', 'Shelter'], ['footwearCategory', 'Footwear'], ['biologicalSex', 'Sex']];
  // A line is drawn only for a strong link: |r| of 0.5 or more (from 3 hikes, see linearFit).
  const LINE_MIN_R = 0.5;

  /**
   * Least-squares straight line through the points ({ x, y } in the units shown), computed here in the
   * browser: y = intercept + slope · x, with Pearson's r. Null with fewer than 3 points or no spread in x.
   */
  function linearFit(list) {
    const n = list.length;
    if (n < 3) return null;
    const mx = list.reduce((sum, p) => sum + p.x, 0) / n, my = list.reduce((sum, p) => sum + p.y, 0) / n;
    let sxx = 0, syy = 0, sxy = 0;
    list.forEach(p => { sxx += (p.x - mx) ** 2; syy += (p.y - my) ** 2; sxy += (p.x - mx) * (p.y - my); });
    if (sxx < 1e-12) return null;
    const slope = sxy / sxx;
    return { slope, intercept: my - slope * mx, r: syy < 1e-12 ? 0 : sxy / Math.sqrt(sxx * syy), n };
  }
  // Two significant digits ("0.034", "12", "1,200"), and never "-0".
  const sig = v => number(Number(v.toPrecision(2)) || 0, 6);

  // The line's formula as MathML (drawn by the browser itself): y = a + b * x, with short symbols.
  function mathml(tag, children, attrs) {
    const node = document.createElementNS('http://www.w3.org/1998/Math/MathML', tag);
    Object.entries(attrs || {}).forEach(([k, v]) => node.setAttribute(k, v));
    [].concat(children || []).forEach(c => node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
    return node;
  }
  const symbol = spec => (spec.sym[1] ? mathml('msub', [mathml('mi', spec.sym[0]), mathml('mi', spec.sym[1], { mathvariant: 'normal' })]) : mathml('mi', spec.sym[0]));
  function formula(ax, ay, fit) {
    const slope = Math.abs(fit.slope);
    const row = mathml('mrow', [symbol(ay), mathml('mo', '='),
      ...(fit.intercept < 0 ? [mathml('mo', '−', { form: 'prefix', lspace: '0', rspace: '0' }), mathml('mn', sig(-fit.intercept))] : [mathml('mn', sig(fit.intercept))]),
      mathml('mo', fit.slope < 0 ? '−' : '+'), mathml('mn', sig(slope)), mathml('mo', '*'), symbol(ax)]);
    return siteFont(mathml('math', row, { display: 'block' }));
  }
  // The formulas in the site's font, not the browser's maths serif.
  function siteFont(node) {
    node.style.fontFamily = "'IBM Plex Sans', ui-sans-serif, system-ui, sans-serif";
    return node;
  }
  function fitStats(fit) {
    const sq = mathml('msup', [mathml('mi', 'R'), mathml('mn', '2')]);
    return siteFont(mathml('math', mathml('mrow', [
      mathml('mi', 'r'), mathml('mo', '='), mathml('mn', sig(fit.r)), mathml('mo', ',', { separator: 'true' }), mathml('mspace', [], { width: '1em' }),
      sq, mathml('mo', '='), mathml('mn', sig(fit.r * fit.r)), mathml('mo', ',', { separator: 'true' }), mathml('mspace', [], { width: '1em' }),
      mathml('mi', 'n'), mathml('mo', '='), mathml('mn', String(fit.n))
    ]), { display: 'block' }));
  }

  /** A scatter plot of two answers the reader picks, long and short trails in their colors, with a table. */
  function renderPickTwo(box, points, longMiles, label) {
    // In the order of AXES (who, body, gear, the hike, sleep, how it felt), which the dropdowns follow.
    const fields = Object.keys(AXES).filter(f => points.fields.includes(f));
    const answerOf = f => (AXES[f].ordered ? v => label(f, AXES[f].ordered[v]) : null);
    if (!fields.includes(picked.x)) picked.x = fields[0];
    if (!fields.includes(picked.y)) picked.y = fields[1];
    const controls = el('div', 'flex flex-wrap gap-x-6 gap-y-3');
    const plot = el('div', 'flex flex-col flex-1');
    const pick = (axis, name) => {
      const wrap = el('label', 'flex items-center gap-2 text-sm max-w-full');
      wrap.appendChild(el('span', 'font-semibold text-ink-soft', name));
      const select = el('select', 'field field-compact sm:text-xs min-w-0 max-w-full');
      Object.entries({ autocomplete: 'off', 'data-1p-ignore': '', 'data-lpignore': 'true', 'data-bwignore': '', 'data-form-type': 'other' })
        .forEach(([k, v]) => select.setAttribute(k, v));
      fields.forEach(f => {
        const option = el('option', '', AXES[f].label);
        option.value = f;
        select.appendChild(option);
      });
      select.value = picked[axis];
      select.addEventListener('change', () => { picked[axis] = select.value; draw(); });
      wrap.appendChild(select);
      return wrap;
    };
    controls.append(pick('x', 'Across'), pick('y', 'Up'));
    // Colour by: only the answers this insights.json has (older files: long or shorter only).
    const colourBy = COLOUR_BY.filter(([key]) => key === 'long' || (points.kinds || []).includes(key));
    if (!colourBy.some(([key]) => key === picked.colour)) picked.colour = 'long';
    if (colourBy.length > 1) {
      const wrap = el('label', 'flex items-center gap-2 text-sm max-w-full');
      wrap.appendChild(el('span', 'font-semibold text-ink-soft', 'Colour'));
      const select = el('select', 'field field-compact sm:text-xs min-w-0 max-w-full');
      Object.entries({ autocomplete: 'off', 'data-1p-ignore': '', 'data-lpignore': 'true', 'data-bwignore': '', 'data-form-type': 'other' })
        .forEach(([k, v]) => select.setAttribute(k, v));
      colourBy.forEach(([key, text]) => select.appendChild(Object.assign(el('option', '', key === 'long' && trailFilter ? 'Long or shorter hike' : text), { value: key })));
      select.value = picked.colour;
      select.addEventListener('change', () => { picked.colour = select.value; draw(); });
      wrap.appendChild(select);
      controls.appendChild(wrap);
    }
    // The name and colour of each kind of answer (trail, outcome, shelter, footwear, sex).
    const kindName = (kind, v) => (v === null ? 'Unknown' : v === 'other-trails' ? 'Other trails' : kind === 'shelterType' && v === 'indoors' ? 'Huts, refuges or hotels' : label(kind, v));
    box.append(controls, plot);
    const numbersOfChart = numbersSlot(); // follows the axes (draw())

    function draw() {
      plot.replaceChildren();
      const xi = points.fields.indexOf(picked.x) + 1, yi = points.fields.indexOf(picked.y) + 1;
      const ax = AXES[picked.x], ay = AXES[picked.y];
      const ansX = answerOf(picked.x), ansY = answerOf(picked.y);
      const show = (spec, v) => (spec.ordered ? answerOf(spec === ax ? picked.x : picked.y)(v)
        : spec.plain ? String(v) : spec.signed ? signed(v, spec.unit, spec.decimals) : fmt(v, spec.unit, spec.decimals ?? 1));
      const ki = picked.colour === 'long' ? -1 : (points.kinds || []).indexOf(picked.colour);
      // Each hike's trail too, for the label on hover whatever the dots are coloured by.
      const ti = (points.kinds || []).indexOf('trail');
      const allHikes = points.rows.map((r, i) => ({ r, kind: ki >= 0 ? points.kindRows[i][ki] : null, trail: ti >= 0 ? points.kindRows[i][ti] : null }))
        .filter(({ r }) => r[xi] !== null && r[yi] !== null)
        .map(({ r, kind, trail }) => ({ long: r[0] === 1, kind, trail, x: inUnit(r[xi], ax.unit), y: inUnit(r[yi], ay.unit), rawX: r[xi], rawY: r[yi] }));
      // A hike far outside the rest would squeeze everyone else into a corner: zoomed in on the others by
      // default, with a note. Far out: on a number axis, the gap to the next hike is more than half the range of
      // all the others (the 5,800 mi ECT next to hikes up to 2,800 mi), checked from both ends, at most a quarter.
      const farOut = (spec, key) => {
        if (spec.ordered || allHikes.length < 8) return () => false;
        const v = allHikes.map(h => h[key]).sort((a, b) => a - b);
        let lo = 0, hi = v.length - 1;
        const most = Math.floor(v.length / 4);
        while (v.length - 1 - hi + lo < most && hi - lo > 2) {
          if (v[hi] - v[hi - 1] > 0.5 * (v[hi - 1] - v[lo])) hi -= 1;
          else if (v[lo + 1] - v[lo] > 0.5 * (v[hi] - v[lo + 1])) lo += 1;
          else break;
        }
        const top = v[hi], bottom = v[lo];
        return h => h[key] > top || h[key] < bottom;
      };
      const outX = farOut(ax, 'x'), outY = farOut(ay, 'y');
      const outside = allHikes.filter(h => outX(h) || outY(h));
      const zoomed = picked.zoom && outside.length > 0 && outside.length < allHikes.length / 4;
      // The chart, its line and its legend use the hikes shown; "Show the numbers" lists them all.
      const hikes = zoomed ? allHikes.filter(h => !outside.includes(h)) : allHikes;
      // Each kind's colour: trails and outcomes their own (as everywhere), shelter and footwear the accents, most common first.
      const byCount = list => [...new Set(list)].sort((a, b) => hikes.filter(h => h.kind === b).length - hikes.filter(h => h.kind === a).length);
      const allKinds = ki < 0 ? [] : byCount(hikes.map(h => h.kind));
      // Colour: Trail: only the trails picked get a colour (the most common one at first), the rest are "Other trails".
      const byTrail = picked.colour === 'trail';
      if (byTrail && !picked.trails) picked.trails = new Set(allKinds.filter(k => k !== null).slice(0, 1));
      if (byTrail) hikes.forEach(h => { if (!picked.trails.has(h.kind)) h.kind = 'other-trails'; });
      const kindsShown = byTrail ? [...byCount(hikes.map(h => h.kind)).filter(k => k !== 'other-trails'), ...(hikes.some(h => h.kind === 'other-trails') ? ['other-trails'] : [])] : allKinds;
      // Each picked trail keeps a tab10 colour (styles.css) from when it was picked: the lowest one free then, so
      // picking or dropping another trail never repaints it. Seven at most; past that, colours repeat.
      if (byTrail) {
        picked.trailSlots = picked.trailSlots || new Map();
        [...picked.trailSlots.keys()].filter(code => !picked.trails.has(code)).forEach(code => picked.trailSlots.delete(code));
        picked.trails.forEach(code => {
          if (picked.trailSlots.has(code)) return;
          const used = new Set(picked.trailSlots.values());
          let slot = 0;
          while (used.has(slot)) slot += 1;
          picked.trailSlots.set(code, slot);
        });
      }
      const trailColourOf = code => cat(picked.trailSlots.get(code) ?? 0);
      const colourOf = h => (ki < 0 ? GROUP_COLOR[h.long ? 'long' : 'short']
        : h.kind === null || h.kind === 'other-trails' ? 'var(--chart-trail-other)'
        : byTrail ? trailColourOf(h.kind)
        : picked.colour === 'completionStatus' ? OUTCOME_CAT[h.kind] || 'var(--chart-trail-other)'
        : cat(kindsShown.filter(k => k !== null).indexOf(h.kind)));
      if (hikes.length < 2) { empty(plot); return; }

      // Drawn at about the width it is shown, so the 12px labels stay 12px on phones too.
      const W = Math.round(Math.min(880, Math.max(300, window.innerWidth - 90))), narrow = W < 560;
      const H = narrow ? 300 : 400, R = 12, T = 10, B = 44;
      // Room for the answers on the left when the vertical axis is an ordered answer.
      const L = ansY ? Math.min(narrow ? 124 : 150, 16 + 6.6 * Math.max(...ay.ordered.map((_, i) => ansY(i).length))) : 44;
      // Round tick values (1, 2, 2.5 or 5 times a power of ten; whole numbers for whole-number answers).
      const scale = (vals, from, to, count, whole, ordered) => {
        if (ordered) {
          // Every answer from the first to the last, also those nobody gave, half a step of room at each end.
          const lo = -0.5, hi = ordered.length - 0.5;
          return { ticks: ordered.map((_, i) => i), step: 1, at: v => from + ((v - lo) / (hi - lo)) * (to - from) };
        }
        let lo = Math.min(...vals), hi = Math.max(...vals);
        if (lo === hi) { lo -= 1; hi += 1; }
        const pad = (hi - lo) * 0.06;
        lo -= pad; hi += pad;
        return Object.assign(niceTicks(lo, hi, count, whole), { at: v => from + ((v - lo) / (hi - lo)) * (to - from) });
      };
      const whole = spec => spec.decimals === 0 && !METRIC[spec.unit];
      const sx = scale(hikes.map(h => h.x), L, W - R, narrow ? 4 : 6, whole(ax), ax.ordered);
      const sy = scale(hikes.map(h => h.y), H - B, T, narrow ? 4 : 5, whole(ay), ay.ordered);
      const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'mt-2 w-full h-auto', role: 'img' });
      const chartBox = el('div', 'relative');
      const dotTip = el('span', 'hidden absolute z-10 pointer-events-none w-max max-w-full px-2 py-1 rounded-md text-xs bg-sunken text-ink border border-line');
      const muted = node => { node.style.fill = 'var(--text-muted)'; return node; };
      const tickText = (s, v, ans, plain) => (ans ? ans(v) : plain ? String(v) : number(v, s.step >= 1 ? 0 : s.step >= 0.1 ? 1 : 2));
      sy.ticks.forEach(v => {
        const line = svg('line', { x1: L, x2: W - R, y1: sy.at(v), y2: sy.at(v) });
        line.style.stroke = 'var(--soft-border)';
        const t = muted(svg('text', { x: L - 8, y: sy.at(v) + 4, 'text-anchor': 'end', 'font-size': 12 }));
        t.textContent = tickText(sy, v, ansY, ay.plain);
        chart.append(line, t);
      });
      // Ordered answers across: on a phone, every third one when there are many (ages), so they don't overlap.
      sx.ticks.filter((v, i) => !ansX || !narrow || ax.ordered.length <= 4 || i % 3 === 1).forEach(v => {
        const t = muted(svg('text', { x: sx.at(v), y: H - B + 18, 'text-anchor': 'middle', 'font-size': 12 }));
        t.textContent = tickText(sx, v, ansX, ax.plain);
        if (ansX && !narrow && ax.ordered.length > 6) t.setAttribute('font-size', 11);
        chart.appendChild(t);
      });
      const base = svg('line', { x1: L, x2: W - R, y1: H - B, y2: H - B });
      base.style.stroke = 'var(--strong-border)';
      chart.appendChild(base);
      const unitOf = spec => (spec.unit && !spec.ordered ? ` (${unitName(spec.unit)})` : '');
      const xLabel = muted(svg('text', { x: (L + W - R) / 2, y: H - 6, 'text-anchor': 'middle', 'font-size': 12 }));
      xLabel.textContent = `${ax.label}${unitOf(ax)}`;
      chart.appendChild(xLabel);
      // Hikes with the same two answers (and the same colour) share one dot, larger for more hikes.
      const same = new Map();
      hikes.forEach(h => {
        const k = `${ki < 0 ? h.long : h.kind}|${h.rawX}|${h.rawY}`;
        if (!same.has(k)) same.set(k, Object.assign({}, h, { n: 0, trails: new Map() }));
        const dot = same.get(k);
        dot.n += 1;
        if (h.trail !== null) dot.trails.set(h.trail, (dot.trails.get(h.trail) || 0) + 1);
      });

      [...same.values()].sort((a, b) => b.n - a.n).forEach(h => {
        const dot = svg('circle', { cx: sx.at(h.x), cy: sy.at(h.y), r: Math.min(12, 6 + 2 * (h.n - 1)), 'stroke-width': 1.5 });
        dot.style.fill = colourOf(h);
        if (h.kind === 'other-trails') dot.style.fillOpacity = '0.45';
        dot.style.stroke = 'var(--chart-dot-edge)';
        dot.style.setProperty('fill-opacity', 'var(--chart-dot-fill)');
        const colourText = ki < 0 || byTrail ? '' : `${kindName(picked.colour, h.kind)} · `;
        // The trail only on a dot of one hike.
        const trailText = h.n === 1 && h.trails.size ? `${label('trail', [...h.trails.keys()][0])} · ` : '';
        const text = `${trailText}${colourText}${ax.label}: ${show(ax, h.rawX)} · ${ay.label}: ${show(ay, h.rawY)}${h.n > 1 ? ` · ${h.n} hikes` : ''}`;
        dot.classList.add('cursor-pointer');
        dot.setAttribute('tabindex', '0');
        dot.setAttribute('role', 'img');
        dot.setAttribute('aria-label', text);
        // The same label above the dot as on the other dot charts: on hover, keyboard focus or tap.
        const showLabel = () => {
          dotTip.textContent = text;
          dotTip.classList.remove('hidden');
          const box = chartBox.getBoundingClientRect(), r = dot.getBoundingClientRect();
          const left = r.left + r.width / 2 - box.left - dotTip.offsetWidth / 2;
          dotTip.style.left = `${Math.min(Math.max(0, left), box.width - dotTip.offsetWidth)}px`;
          dotTip.style.top = `${r.top - box.top - dotTip.offsetHeight - 6}px`;
        };
        const hideLabel = () => dotTip.classList.add('hidden');
        dot.addEventListener('pointerenter', showLabel);
        dot.addEventListener('pointerleave', hideLabel);
        dot.addEventListener('focus', showLabel);
        dot.addEventListener('blur', hideLabel);
        dot.addEventListener('click', showLabel); // phones: a tap shows it
        chart.appendChild(dot);
      });
      // The straight line that fits the dots best (least squares), when both answers are numbers.
      const fit = ax.ordered || ay.ordered ? null : linearFit(hikes);
      const strong = fit && Math.abs(fit.r) >= LINE_MIN_R;
      if (strong) {
        const xs = hikes.map(h => h.x), x0 = Math.min(...xs), x1 = Math.max(...xs);
        const clipId = `fit-${Math.random().toString(36).slice(2, 9)}`;
        const clip = svg('clipPath', { id: clipId });
        clip.appendChild(svg('rect', { x: L, y: T, width: W - R - L, height: H - B - T }));
        const line = svg('line', { x1: sx.at(x0), y1: sy.at(fit.intercept + fit.slope * x0), x2: sx.at(x1), y2: sy.at(fit.intercept + fit.slope * x1),
          'stroke-width': 2.5, 'stroke-dasharray': '7 5', 'stroke-linecap': 'round', 'clip-path': `url(#${clipId})` });
        line.style.stroke = 'var(--page-text)';
        chart.append(clip, line);
      }
      chart.setAttribute('aria-label', `${ay.label} against ${ax.label}, one dot per hike, ${hikes.length} hikes. The table below has every value.`);
      plot.appendChild(el('p', 'mt-5 text-xs text-muted', `${ay.label}${unitOf(ay)}`));
      chartBox.append(chart, dotTip);
      plot.appendChild(chartBox);
      if (outside.length && outside.length < allHikes.length / 4) {
        const wrap = el('label', 'mt-2 inline-flex items-center gap-2 min-h-11 text-xs text-secondary cursor-pointer select-none');
        const check = el('input');
        check.type = 'checkbox';
        check.checked = picked.zoom;
        Object.entries({ autocomplete: 'off', 'data-1p-ignore': '', 'data-lpignore': 'true', 'data-bwignore': '', 'data-form-type': 'other' })
          .forEach(([k, v]) => check.setAttribute(k, v));
        check.addEventListener('change', () => { picked.zoom = check.checked; draw(); });
        wrap.append(check, document.createTextNode('Zoom in on most hikes'));
        plot.appendChild(wrap);
        if (zoomed) {
          // "5,800 mi", "2,220 days on trail": with the unit, or the answer's own word when it has none.
          const withWord = (spec, raw) => `${show(spec, raw)}${spec.unit || spec.ordered || !spec.many ? '' : ` ${spec.many}`}`;
          const values = outside.map(h => (outX(h) ? withWord(ax, h.rawX) : withWord(ay, h.rawY))).join(', ');
          plot.appendChild(el('p', 'text-xs text-muted', `${outside.length} ${outside.length === 1 ? 'hike' : 'hikes'} outside this view (${values}). Switch off to show ${outside.length === 1 ? 'it' : 'them'}.`));
        }
      }
      const groups = [['long', groupLabel('long', longMiles)], ['short', groupLabel('short', longMiles)]]
        .map(([key, text]) => ({ key, n: hikes.filter(h => h.long === (key === 'long')).length, text }))
        .filter(g => g.n);
      if (ki < 0) plot.appendChild(legend(groups.map(g => ({ label: groupCount(g.text, g.n), color: GROUP_COLOR[g.key] }))));
      else plot.appendChild(legend(kindsShown.map(k => {
        const n = hikes.filter(h => h.kind === k).length;
        return { label: `${kindName(picked.colour, k)} · ${n} ${n === 1 ? 'hike' : 'hikes'}`, color: colourOf({ kind: k }) };
      })));
      if (byTrail) {
        // Which trails get a colour: one button per trail in the chart, most hikes first.
        const pickRow = el('div', 'mt-3 flex flex-wrap items-center gap-2');
        pickRow.appendChild(el('span', 'text-xs font-semibold text-ink-soft mr-1', 'Colour these trails:'));
        const hikesOn = code => hikes.filter(h => h.trail === code).length;
        [...new Set(hikes.map(h => h.trail))].filter(code => code !== null).sort((x, y) => hikesOn(y) - hikesOn(x)).forEach(code => {
          const on = picked.trails.has(code);
          const pill = el('button', `select-pill px-3 py-1.5 text-xs${on ? ' active' : ''}`, label('trail', code));
          pill.type = 'button';
          pill.setAttribute('aria-pressed', String(on));
          pill.addEventListener('click', () => { if (on) picked.trails.delete(code); else picked.trails.add(code); draw(); });
          pickRow.appendChild(pill);
        });
        plot.appendChild(pickRow);
      }
      if (same.size < hikes.length) plot.appendChild(el('p', 'text-xs text-muted mt-2', 'A larger dot is several hikes with the same two answers.'));
      if (strong) {
        const unitText = spec => (spec.unit === '%' ? ' percentage points' : spec.unit ? ` ${unitName(spec.unit)}` : spec.many ? ` ${spec.many}` : '');
        const per = ax.unit === '%' ? 'percentage point' : ax.unit ? unitName(ax.unit) : ax.one || 'step';
        const maths = el('div', 'fit-formula mt-4 flex flex-wrap items-baseline gap-x-8 gap-y-2 text-ink [&_math]:text-base');
        maths.append(formula(ax, ay, fit), fitStats(fit));
        maths.setAttribute('aria-label', `Dashed line (least squares): ${ay.label} = ${sig(fit.intercept)} ${fit.slope < 0 ? 'minus' : 'plus'} ${sig(Math.abs(fit.slope))} times ${ax.label}; r = ${sig(fit.r)}, R squared = ${sig(fit.r * fit.r)}, ${fit.n} hikes.`);
        // The key: what the symbols stand for (with the unit shown), then the slope in words.
        const name = spec => `${spec.label}${spec.unit ? ` in ${spec.unit === '%' ? '%' : unitName(spec.unit)}` : ''}`;
        const key = el('p', 'text-xs text-muted mt-2', 'Dashed line (least squares). ');
        [ay, ax].forEach((spec, i) => {
          key.append(siteFont(mathml('math', symbol(spec))), `: ${name(spec)}${i ? '.' : ' · '}`);
        });
        const q = el('p', 'text-xs text-muted mt-1');
        q.textContent = `${fit.slope < 0 ? '−' : '+'}${sig(Math.abs(fit.slope))}${unitText(ay)} ${ax.perPhrase || `for each extra ${per}`}.`;
        plot.append(maths, key, q);
      } else if (fit) {
        plot.appendChild(el('p', 'text-xs text-muted mt-3', `No line: r = ${sig(fit.r)} from ${fit.n} hikes. A line is drawn from r = ±${LINE_MIN_R}.`));
      } else if (ax.ordered || ay.ordered) {
        plot.appendChild(el('p', 'text-xs text-muted mt-3', 'No straight line for answers without numbers (like age bands).'));
      }
      const sorted = [...allHikes].sort((a, b) => a.rawX - b.rawX || a.rawY - b.rawY);
      const colourColumn = ki < 0 ? [] : [COLOUR_BY.find(([key]) => key === picked.colour)[1]];
      numbersOfChart.replaceChildren(tableNode([ax.label, ay.label, trailFilter ? 'Hike' : 'Trail', ...colourColumn],
        sorted.map(h => [show(ax, h.rawX), show(ay, h.rawY), h.long ? 'Long' : 'Shorter', ...(ki < 0 ? [] : [kindName(picked.colour, h.kind)])])));
    }
    draw();
  }

  // --- The page -------------------------------------------------------------------

  function headline(box, yes, answered, text) {
    const p = el('p', 'mt-3');
    p.append(el('span', 'text-2xl font-extrabold text-ink', `${yes} of ${answered}`), document.createTextNode(` ${text}`));
    box.appendChild(p);
  }

  // The trail filter: '' for every hike, or a trail with its own charts in insights.byTrail.
  let trailFilter = '';
  let lastRender = null; // the arguments of the last render(), to draw again for another trail

  /** The "Trail" dropdown next to the section links (#insights-filter). */
  function trailFilterControl(trails, label) {
    const host = document.getElementById('insights-filter');
    if (!host) return;
    host.replaceChildren();
    const codes = Object.keys(trails).sort((a, b) => trails[b].total - trails[a].total);
    if (!codes.length) return;
    const wrap = el('label', 'flex items-center gap-2 text-sm');
    wrap.appendChild(el('span', 'font-semibold text-ink-soft', 'Trail'));
    const select = el('select', 'field field-compact sm:text-xs min-w-0');
    Object.entries({ autocomplete: 'off', 'data-1p-ignore': '', 'data-lpignore': 'true', 'data-bwignore': '', 'data-form-type': 'other' })
      .forEach(([k, v]) => select.setAttribute(k, v));
    select.appendChild(Object.assign(el('option', '', 'All trails'), { value: '' }));
    codes.forEach(code => select.appendChild(Object.assign(el('option', '', `${label('trail', code)} (${trails[code].total} hikes)`), { value: code })));
    select.value = trailFilter;
    select.addEventListener('change', () => { trailFilter = select.value; if (lastRender) render(...lastRender); });
    wrap.appendChild(select);
    host.appendChild(wrap);
  }

  /** "A typical Colorado Trail hike so far: 486 mi in 31 days, 14 lb base weight, 2 zero days." (medians) */
  function typicalHike(d, name) {
    const col = field => {
      const i = d.points ? d.points.fields.indexOf(field) + 1 : 0;
      const vals = i ? d.points.rows.map(r => r[i]).filter(v => v !== null).sort((a, b) => a - b) : [];
      return vals.length ? median(vals) : null;
    };
    const miles = col('totalDistanceMiles'), days = col('daysOnTrail'), base = col('baseWeightLbs'), zeros = col('totalZeroDays');
    const parts = [];
    if (miles !== null && days !== null) parts.push(`${fmt(miles, 'mi', 0)} in ${Math.round(days)} days`);
    if (base !== null) parts.push(`${fmt(base, 'lb')} base weight`);
    if (zeros !== null) parts.push(`${Math.round(zeros)} zero ${Math.round(zeros) === 1 ? 'day' : 'days'}`);
    const p = el('p', 'pt-8 text-base text-ink-soft');
    p.append(el('strong', 'font-semibold text-ink', `A typical ${name} hike so far: `), document.createTextNode(`${parts.join(', ')}.`));
    return p;
  }

  /** Draws everything from insights.json ({ total, describe, charts, correlations }). */
  function render(container, insights, options) {
    const label = (options && options.label) || ((field, value) => String(value));
    metric = !!options && options.unitSystem === 'metric';
    lastRender = [container, insights, options];
    // The trail filter: the whole page for one trail (insights.byTrail), or every hike.
    const trails = insights.byTrail || {};
    if (trailFilter && !trails[trailFilter]) trailFilter = '';
    const d = (trailFilter ? trails[trailFilter] : insights.describe) || {};
    trailFilterControl(trails, label);
    const longMiles = d.longTrailMiles || 400;
    container.replaceChildren();
    // All sections one after another, with a link to each in the row above them (#insights-nav).
    sectionNav = document.getElementById('insights-nav');
    if (sectionNav) sectionNav.replaceChildren();
    numbers = null;

    if (trailFilter) container.appendChild(typicalHike(d, label('trail', trailFilter)));

    let grid = section(container, 'Who answered');
    if (d.sample) {
      // Pies for a few answers that split everyone (one each), bars for the rest; laid out so a pie
      // never sits next to or under another pie (two columns on wide screens).
      if (!trailFilter) countCard(grid, 'Trail', null, d.sample.trail, { label: v => label('trail', v), color: row => trailColor(row.key), foldSingles: 'trails' });
      countCard(grid, 'Home region', null, d.sample.homeRegion, { label: v => label('homeRegion', v) });
      countCard(grid, 'Year of the hike', null, d.sample.hikeYear, { label: String });
      countCard(grid, 'Age at the start of the hike', null, d.sample.ageBand, { label: v => label('ageBand', v) });
    }

    grid = section(container, 'What people used');
    const gearTitles = { shelterType: 'Shelter', footwearCategory: 'Footwear', waterFiltration: 'Water treatment', backpackType: 'Backpack', trekkingPoleUsage: 'Trekking poles', cookSystem: 'Food and cooking', sleepPadType: 'Sleeping pad' };
    Object.entries(gearTitles).forEach(([field, title]) => {
      const name = v => (field === 'shelterType' && v === 'indoors' ? 'Huts, refuges or hotels'
        : field === 'sleepPadType' && v === 'none_indoors' ? 'No pad (huts, refuges or hotels)' : label(field, v));
      if (d.gear && d.gear[field]) countCard(grid, title, null, d.gear[field], { label: name });
    });

    grid = section(container, 'Hike by hike', `One dot per hike, with long ${trailFilter ? 'hikes' : 'trails'} (${fmt(longMiles, 'mi', 0)} or more) and shorter ones apart. The dark line marks the median: half the hikes are below it, half above.`);
    SPREADS.forEach(spec => {
      const box = card(spec.title, spec.subtitle);
      const groups = spreadGroups(d.spread && d.spread[spec.id], longMiles, label);
      if (!groups.length) empty(box);
      // Days on trail: long and shorter hikes are so different that each group gets its own scale.
      else if (spec.ownScales) groups.forEach(g => renderDots(box, spec, [g]));
      else renderDots(box, spec, groups);
      grid.appendChild(box);
    });

    // Enjoyment is a whole number from 1 to 10: a bar per rating, all hikes together.
    const enjoyment = d.spread && d.spread.overallEnjoymentRating;
    const ratings = enjoyment ? [...enjoyment.long, ...enjoyment.short] : [];
    const byRating = {};
    ratings.forEach(v => { byRating[v] = (byRating[v] || 0) + 1; });
    countCard(grid, 'Enjoyment', 'How much hikers enjoyed their hike, from 1 to 10.',
      { answered: ratings.length, rows: Object.keys(byRating).map(Number).sort((a, b) => b - a).map(v => ({ key: v, n: byRating[v] })) },
      { label: v => `${v} out of 10` });

    if (d.points && d.points.rows.length) {
      grid = section(container, 'DIY chart', 'One dot per hike. Choose what goes on each axis.');
      const box = el('div', 'chart-figure relative flex flex-col min-w-0 border-t border-line pt-4 lg:col-span-2');
      figureTitle = 'DIY chart';
      renderPickTwo(box, d.points, longMiles, label);
      grid.appendChild(box);
    }

    grid = section(container, 'The first four weeks');
    const ramp = card('Daily distance in the first four weeks', 'Average distance a day in each week, for the hikes with at least two weeks answered.');
    if (!d.rampUp || d.rampUp.length < 2) empty(ramp); else renderRampUp(ramp, d.rampUp, longMiles, label);
    ramp.classList.add('lg:col-span-2');
    grid.appendChild(ramp);

    grid = section(container, 'Injuries and illness');
    if (d.health) {
      const injury = card('Injuries that changed the hike', 'Including ones that ended it. One hiker can report several.');
      headline(injury, d.health.injury.yes, d.health.injury.answered, 'hikers had one.');
      if (d.health.injury.locations.rows.length) {
        const rows = d.health.injury.locations.rows.map((r, i) => ({
          key: r.key, label: label('injuryLocations', r.key), value: Math.round((r.n / d.health.injury.yes) * 100), n: r.n, of: d.health.injury.yes, index: i
        }));
        renderBars(injury, { unit: '%', nLabel: 'injured hikers', color: calm(rows) }, rows);
      }
      grid.appendChild(injury);

      const where = card('When injuries happened', 'Distance into the hike, one dot per injured hiker.');
      if (d.health.injury.miles.length) {
        // Each dot says which injuries it is (insights.json from now on; older files have the distances only).
        const dots = d.health.injury.dots;
        const group = dots
          ? { key: 'all', label: 'Injured hikers', values: dots.map(p => p.miles), labels: dots.map(p => p.injuries.map(v => label('injuryLocations', v)).join(', ')), color: GROUP_COLOR.all }
          : { key: 'all', label: 'Injured hikers', values: d.health.injury.miles, color: GROUP_COLOR.all };
        renderDots(where, { title: 'When injuries happened', unit: 'mi', format: v => fmt(v, 'mi', 0) }, [group]);
      } else empty(where);
      grid.appendChild(where);

      const illness = card('Illness', 'Getting sick on the trail. One hiker can report several kinds.');
      headline(illness, d.health.illness.yes, d.health.illness.answered, 'hikers got sick.');
      if (d.health.illness.types.rows.length) {
        const rows = d.health.illness.types.rows.map((r, i) => ({
          key: r.key, label: label('illnessTypes', r.key), value: Math.round((r.n / d.health.illness.yes) * 100), n: r.n, of: d.health.illness.yes, index: i
        }));
        renderBars(illness, { unit: '%', nLabel: 'sick hikers', color: calm(rows) }, rows);
      }
      grid.appendChild(illness);
    }

    grid = section(container, 'How hikes ended');
    if (d.endings) {
      countCard(grid, 'Outcome', null, d.endings.outcome, { label: v => label('completionStatus', v), color: row => `var(--chart-outcome-${row.key})`, pie: true });
      countCard(grid, 'Why hikers left the trail, skipped parts or flip-flopped', 'The main reason, as each hiker chose it.', d.endings.quitReason, { label: v => label('quitReason', v) });
      countCard(grid, 'Thoughts of quitting, among hikers who finished', null, d.endings.consideredQuittingFinished, { label: v => label('consideredQuitting', v), color: () => 'var(--sage)' });
      countCard(grid, 'Thoughts of quitting, among hikers who didn’t hike every mile', null, d.endings.consideredQuittingNotEveryMile, { label: v => label('consideredQuitting', v), color: () => 'var(--terracotta)' });
    }

    // Comparisons between groups: only once insights.json has them (30 hikes per group).
    const comparisons = COMPARISONS.filter(c => (insights.charts[c.id] || []).length >= 2);
    if (comparisons.length) {
      grid = section(container, 'Comparisons');
      comparisons.forEach(chart => {
        const box = card(chart.title, chart.subtitle);
        const rows = insights.charts[chart.id];
        renderBars(box, chart, chart.rowLabel ? rows.map(row => Object.assign({}, row, { label: chart.rowLabel(row) })) : rows);
        grid.appendChild(box);
      });
    }
    flushNumbers();
  }

  // Accent per card (rank 1-3): the validated outcome colors, per theme.
  const TOGETHER_ACCENTS = ['var(--chart-outcome-continuous_purist)', 'var(--chart-outcome-flip_flop)', 'var(--chart-outcome-skipped_sections)'];
  const STRENGTH = { weak: ['Weak link', 2], moderate: ['Moderate link', 3], strong: ['Strong link', 5] };

  /** "Some things that go together": the strongest links in the data, one card each (from 300 hikes on). */
  function renderTogether(sectionEl, note, cards, insights) {
    const list = insights.correlations || [];
    sectionEl.classList.toggle('hidden', !list.length);
    if (!list.length) return;
    note.textContent = `Calculated from the ${insights.total} hikes in the dataset each time it is updated: I check ` +
      `${insights.comparisonsTried || 'several'} pairs of answers and show the strongest links. They are ` +
      'hints, not findings: going together doesn’t mean one causes the other.';
    cards.replaceChildren();
    list.forEach((item, i) => cards.appendChild(togetherCard(item, i)));
  }

  function togetherCard(item, i) {
    const color = TOGETHER_ACCENTS[i % TOGETHER_ACCENTS.length];
    const box = el('article', 'card p-6 pt-7 relative overflow-hidden flex flex-col w-full md:w-[calc((100%-3rem)/3)]');
    const stripe = el('div', 'absolute inset-x-0 top-0 h-1');
    stripe.style.backgroundColor = color;

    const head = el('div', 'relative flex items-start gap-3');
    head.append(el('h3', 'text-lg font-extrabold leading-snug pt-1', item.headline));

    // The two groups on one shared scale, with their real values.
    const bars = el('div', 'relative mt-5 space-y-3');
    const max = Math.max(...item.groups.map(g => g.value)) * 1.1 || 1;
    item.groups.forEach((group, g) => {
      const row = el('div');
      const top = el('div', 'flex items-baseline justify-between gap-3 text-xs');
      top.append(el('span', 'text-secondary', `${group.label} (${group.n})`), el('span', 'font-bold tabular-nums whitespace-nowrap', group.display));
      const track = el('div', 'mt-1 h-2.5 rounded-full bg-subtle overflow-hidden');
      const fill = el('div', 'chart-fill h-full rounded-full');
      fill.style.width = `${Math.max(3, (group.value / max) * 100)}%`;
      fill.style.backgroundColor = color;
      if (g === 1) fill.style.opacity = '0.45';
      track.appendChild(fill);
      row.append(top, track);
      bars.appendChild(row);
    });

    const text = el('p', 'relative text-sm text-muted mt-4', item.text);

    const [strengthLabel, dots] = STRENGTH[item.strength] || STRENGTH.weak;
    const footer = el('div', 'relative mt-auto pt-5 flex items-center gap-2 text-xs text-muted');
    const meter = el('span', 'inline-flex gap-1');
    meter.setAttribute('aria-hidden', 'true');
    for (let d = 0; d < 5; d++) {
      const dot = el('span', 'inline-block w-1.5 h-3 rounded-full');
      dot.style.backgroundColor = d < dots ? color : 'var(--range-track)';
      meter.appendChild(dot);
    }
    footer.append(meter, el('span', '', `${strengthLabel} · r = ${item.r} · ${item.n} hikes`));

    box.append(stripe, head, bars, text, footer);
    return box;
  }

  window.Insights = { render, renderTogether };
})();
