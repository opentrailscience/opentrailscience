/**
 * "Your hike fingerprint" on the thank-you page: six answers as a radar, with the median hike of
 * the same trail and of everyone (Stats.fingerprint, sent with the submit and look-up responses).
 * Drawn like the charts on Insights: tab10 colours with ink outlines, a quiet grid, labels on
 * hover, focus or tap, and a table with the same numbers.
 */
import { $, Schema, Stats, state } from './core.js';

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs) => {
  const e = document.createElementNS(NS, tag);
  Object.entries(attrs || {}).forEach(([k, v]) => e.setAttribute(k, v));
  return e;
};
const el = (tag, className, text) => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
};

// Each spoke as in the "How you compare on every answer" table (Stats.TABLE_ROWS): its label, its
// unit or suffix. A unit is shown in the hiker's units; `METRIC_MAX` keeps that scale round
// (20 kg instead of 20.4, 50 km/day instead of 48.3).
const METRIC_MAX = { lb: 20, 'mi/day': 50 };

function spokes() {
  const metric = state.unitSystem === 'metric';
  return Stats.FINGERPRINT_SPOKES.map(s => {
    const u = s.row.unit && Schema.UNITS[s.row.unit];
    const shown = v => (u && metric ? v * u.factor : v);
    const max = u && metric ? METRIC_MAX[s.row.unit] : s.max;
    const unit = u ? ` ${metric ? u.metric : u.label}` : s.row.suffix || '';
    const format = v => `${Number(shown(v).toFixed(1)).toLocaleString('en-US')}${unit}`;
    return { key: s.key, label: s.row.label, max, share: v => Math.max(0, Math.min(1, shown(v) / max)), format };
  });
}

let closeOutside = null;
document.addEventListener('pointerdown', e => closeOutside && closeOutside(e));

// The viewBox: the grid and shapes only. Labels are HTML on top, so they keep their size on phones.
const SIZE = 400, C = SIZE / 2, R = 178;

/** Draws the fingerprint, or hides it when there is nothing to draw. */
export function renderFingerprint(fp) {
  const box = $('fingerprint');
  if (!box) return;
  const plot = $('fingerprint-plot');
  const legend = $('fingerprint-legend');
  const tableBody = $('fingerprint-table-body');
  plot.replaceChildren();
  legend.replaceChildren();
  tableBody.replaceChildren();
  closeOutside = null;
  const list = spokes();
  // Nothing to draw, or an answer from a server with other spokes (a page left open across a deploy).
  if (!fp || fp.mine.length !== list.length) {
    box.classList.add('hidden');
    return;
  }
  const ang = i => -Math.PI / 2 + (i * 2 * Math.PI) / list.length;
  const at = (i, p) => [C + R * p * Math.cos(ang(i)), C + R * p * Math.sin(ang(i))];

  // Bottom to top: everyone, the trail, you (dotted, dashed, solid; the same tab10 order as Insights).
  const shapes = [
    fp.all && { who: 'Median of all hikes', legend: `Median of all hikes (${fp.all.count})`, values: fp.all.values, color: 'var(--chart-cat-2)', dash: '2 4', dot: 4 },
    fp.trail && { who: `Median ${fp.trail.name} hike`, legend: `Median ${fp.trail.name} hike (${fp.trail.count} others)`, values: fp.trail.values, color: 'var(--chart-cat-1)', dash: '7 5', dot: 4 },
    { who: 'Your hike', legend: 'Your hike', values: fp.mine, color: 'var(--chart-cat-0)', dash: '', dot: 5.5 }
  ].filter(Boolean);

  const svg = svgEl('svg', { viewBox: `0 0 ${SIZE} ${SIZE}`, class: 'block w-full h-auto overflow-visible' });
  svg.setAttribute('aria-hidden', 'true');
  const quiet = (e, prop) => { e.style[prop] = 'var(--soft-border)'; return e; };
  [0.25, 0.5, 0.75, 1].forEach(p => svg.append(quiet(svgEl('circle', { cx: C, cy: C, r: R * p, fill: 'none', 'stroke-width': 1 }), 'stroke')));
  list.forEach((s, i) => {
    const [x, y] = at(i, 1);
    svg.append(quiet(svgEl('line', { x1: C, y1: C, x2: x, y2: y, 'stroke-width': 1 }), 'stroke'));
  });

  const tip = el('span', 'hidden absolute z-10 pointer-events-none whitespace-nowrap px-2 py-1 rounded-md text-xs bg-sunken text-ink border border-line');
  const hideTip = () => tip.classList.add('hidden');
  const targets = [];
  const groups = shapes.map((sh, k) => {
    const g = svgEl('g');
    g.style.transition = 'opacity 120ms';
    const pts = sh.values.map((v, i) => at(i, list[i].share(v)));
    g.append(svgEl('polygon', {
      points: pts.map(p => p.join(',')).join(' '), fill: sh.color, 'fill-opacity': 0.18, stroke: sh.color,
      'stroke-width': 2.5, 'stroke-dasharray': sh.dash, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
    }));
    pts.forEach((p, i) => {
      const dot = svgEl('circle', { cx: p[0], cy: p[1], r: sh.dot, fill: sh.color, stroke: 'var(--chart-dot-edge)', 'stroke-width': 1.5 });
      targets.push({ k, x: p[0], y: p[1], dot, text: `${sh.who}, ${list[i].label.toLowerCase()}: ${list[i].format(sh.values[i])}` });
      g.append(dot);
    });
    g.pts = pts;
    return g;
  });

  // Hovering a shape, a dot or a legend entry brings that shape to the front and fades the
  // others, like the outcome pie on Insights. With nothing hovered, yours is on top.
  const legendItems = [];
  let current = null;
  const layer = svgEl('rect', { x: 0, y: 0, width: SIZE, height: SIZE, fill: 'transparent' });
  const highlight = k => {
    if (k === current) return;
    current = k;
    const order = k === null ? shapes.map((_, j) => j) : shapes.map((_, j) => j).filter(j => j !== k).concat(k);
    order.forEach(j => svg.insertBefore(groups[j], layer));
    groups.forEach((g, j) => { g.style.opacity = k === null || j === k ? '' : '0.3'; });
    legendItems.forEach((item, j) => item.classList.toggle('font-bold', j === k));
  };
  const showTip = t => {
    tip.textContent = t.text;
    tip.classList.remove('hidden');
    const h = plot.getBoundingClientRect(), r = t.dot.getBoundingClientRect();
    tip.style.left = `${Math.max(0, Math.min(r.left + r.width / 2 - h.left - tip.offsetWidth / 2, h.width - tip.offsetWidth))}px`;
    tip.style.top = `${r.top - h.top - tip.offsetHeight - 6}px`;
  };
  const inside = (pts, x, y) => {
    let hit = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  // One invisible layer takes the pointer, so moving shapes to the front never fires stray
  // enter/leave events. Near a dot: its label and its shape. Inside a shape: that shape.
  const track = e => {
    const p = svg.createSVGPoint();
    p.x = e.clientX;
    p.y = e.clientY;
    const { x, y } = p.matrixTransform(svg.getScreenCTM().inverse());
    const near = targets.map(t => ({ t, d: Math.hypot(t.x - x, t.y - y) - (t.k === current ? 4 : 0) }))
      .filter(o => o.d < (e.pointerType === 'mouse' ? 14 : 36)).sort((a, b) => a.d - b.d)[0]; // fingers get a bigger target
    if (near) {
      highlight(near.t.k);
      showTip(near.t);
      return;
    }
    hideTip();
    const order = shapes.map((_, j) => j).reverse();
    const k = order.find(j => j === current && inside(groups[j].pts, x, y)) ?? order.find(j => inside(groups[j].pts, x, y));
    highlight(k === undefined ? null : k);
  };
  layer.style.cursor = 'pointer';
  layer.addEventListener('pointermove', track);
  // Phones: a tap picks the nearest dot or shape and it stays until the next tap (lifting the
  // finger fires pointerleave, which only clears it for a mouse).
  layer.addEventListener('pointerdown', track);
  layer.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { hideTip(); highlight(null); } });
  // A tap elsewhere clears it (one listener for the page, replaced on each new drawing).
  closeOutside = e => {
    if (!plot.contains(e.target) && !legend.contains(e.target)) { hideTip(); highlight(null); }
  };
  svg.append(...groups, layer);

  // The spoke names and your answer, as HTML around the circle.
  const labels = list.map((s, i) => {
    const [x, y] = at(i, 1.1);
    const cos = Math.cos(ang(i)), sin = Math.sin(ang(i));
    const label = el('div', 'absolute w-max max-w-[3.75rem] sm:max-w-[6rem] text-[11px] sm:text-xs leading-tight');
    label.style.left = `${(x / SIZE) * 100}%`;
    label.style.top = `${(y / SIZE) * 100}%`;
    const side = Math.abs(cos) < 0.2 ? 'center' : cos > 0 ? 'left' : 'right';
    label.style.textAlign = side;
    label.style.transform = `translate(${side === 'center' ? '-50%' : side === 'left' ? '0' : '-100%'}, ${Math.abs(cos) < 0.2 ? (sin < 0 ? '-100%' : '0') : '-50%'})`;
    label.append(el('div', 'text-ink', s.label), el('div', 'text-muted font-mono keep-mono', s.format(fp.mine[i])));
    return label;
  });
  // Each spoke's scale: 0 in the centre, its number at the edge, in mono like
  // the rulers on Insights. HTML too, so it stays readable on phones.
  const scale = list.map((s, i) => {
    const [x, y] = at(i, 1);
    const n = el('span', 'absolute text-[10px] leading-none text-muted font-mono keep-mono pointer-events-none', String(s.max));
    n.style.left = `${(x / SIZE) * 100}%`;
    n.style.top = `${(y / SIZE) * 100}%`;
    // On the right-hand spokes the number goes inside the ring, so it never runs into the label.
    n.style.transform = Math.cos(ang(i)) > 0.2 ? 'translate(calc(-100% - 4px), -110%)' : 'translate(4px, -110%)';
    return n;
  });
  // Room around the circle for the labels; the circle itself grows with the screen up to 480px
  // (beside the card, alignWithCard sizes it).
  const frame = el('div', 'fingerprint-frame relative mx-auto w-[calc(100%-4.5rem)] sm:w-[min(480px,calc(100%-9rem))]');
  frame.append(svg, ...labels, ...scale);
  plot.append(frame, tip);
  plot.setAttribute('aria-label', `Your hike fingerprint. ${list.map((s, i) => `${s.label}: ${s.format(fp.mine[i])}`).join(', ')}.`);
  plot.setAttribute('role', 'img');

  [...shapes].reverse().forEach(sh => {
    const k = shapes.indexOf(sh);
    const item = el('span', 'inline-flex items-center gap-1.5 cursor-pointer');
    const swatch = el('span', 'chart-swatch inline-block w-2.5 h-2.5 rounded-sm');
    swatch.style.backgroundColor = sh.color;
    item.append(swatch, document.createTextNode(sh.legend));
    item.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') highlight(k); });
    item.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') highlight(null); });
    item.addEventListener('click', () => { hideTip(); highlight(current === k ? null : k); }); // phones: tap to pick, tap again to clear
    legendItems[k] = item;
    legend.append(item);
  });
  highlight(null);

  // The same numbers as a table.
  $('fingerprint-table-trail').textContent = fp.trail ? `Median ${fp.trail.name} hike` : '';
  $('fingerprint-table-trail').classList.toggle('hidden', !fp.trail);
  $('fingerprint-table-all').classList.toggle('hidden', !fp.all);
  list.forEach((s, i) => {
    const tr = el('tr', 'border-t border-subtle/60');
    const cells = [s.label, s.format(fp.mine[i])];
    if (fp.trail) cells.push(s.format(fp.trail.values[i]));
    if (fp.all) cells.push(s.format(fp.all.values[i]));
    cells.forEach((text, j) => tr.append(el('td', `py-1.5 pr-3 ${j === 0 ? 'text-muted' : 'text-ink-soft'}`, text)));
    tableBody.append(tr);
  });
  box.classList.remove('hidden');
  alignWithCard();
}

// --- Beside the share card (wide screens) ----------------------------------------
// The radar starts where the column beside it starts (the trail-or-everyone choice, else the card)
// and its legend ends where the share buttons end.
// Measured, because the card appears later (drawn in the browser) and the labels wrap.
const wide = window.matchMedia('(min-width: 1024px)');

function alignWithCard() {
  const box = $('fingerprint');
  const frame = box && box.querySelector('.fingerprint-frame');
  if (!frame) return;
  box.style.marginTop = '';
  frame.style.width = '';
  const card = $('share-card-preview');
  const buttons = document.querySelector('.share-actions');
  const column = $('share-card-container');
  const code = $('deletion-code-panel');
  // Only when the radar sits alone beside the card (not under the personal code) and the card is shown.
  if (!wide.matches || box.classList.contains('hidden') || !card || !card.offsetHeight || (code && !code.classList.contains('hidden'))) return;
  const legend = $('fingerprint-legend');
  const labelsTop = () => Math.min(...[...frame.children].map(c => c.getBoundingClientRect().top));
  const maxWidth = frame.getBoundingClientRect().width; // the CSS width leaves room for the side labels
  // Twice: a new width can change how the labels wrap.
  for (let pass = 0; pass < 2; pass++) {
    const target = buttons.getBoundingClientRect().bottom - column.getBoundingClientRect().top;
    const height = legend.getBoundingClientRect().bottom - labelsTop();
    const width = Math.max(280, Math.min(maxWidth, frame.getBoundingClientRect().width + target - height));
    frame.style.width = `${width}px`;
  }
  const margin = parseFloat(getComputedStyle(box).marginTop) || 0;
  box.style.marginTop = `${margin + column.getBoundingClientRect().top - labelsTop()}px`;
}

let alignFrame = 0;
const realign = () => { cancelAnimationFrame(alignFrame); alignFrame = requestAnimationFrame(alignWithCard); };
window.addEventListener('resize', realign);
if (typeof ResizeObserver === 'function') {
  // The card container appears (and the code panel goes) after the radar is drawn.
  const watch = new ResizeObserver(realign);
  ['share-card-container', 'deletion-code-panel'].forEach(id => { const e = $(id); if (e) watch.observe(e); });
}
