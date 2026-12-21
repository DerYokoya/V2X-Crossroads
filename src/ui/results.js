// In-app results panel (M6-09): the precomputed experiment results, with the
// adoption chart. Opens from the Results button or the R key; Esc closes it.
//
// All numbers come from resultsModel.js (which reads resultsData.json, built
// from results/final). This file only draws them: SVG for the chart, plain DOM
// for the tables, no chart library. Text uses textContent only.

import './results.css';
import {
  METRICS,
  RESULTS,
  chartSeries,
  linearScale,
  niceTicks,
  overviewRows,
  takeaway,
  yDomain,
} from './resultsModel.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
}

function svg(tag, attrs = {}, text) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text !== undefined) n.textContent = text;
  return n;
}

const TONE_WORD = { good: 'better', bad: 'worse', neutral: 'within noise' };
const TABS = [
  { id: 'adoption', label: 'Adoption sweep (E2)', experiment: 'e2' },
  { id: 'demand', label: 'Demand sweep (E4)', experiment: 'e4' },
  { id: 'all', label: 'All experiments' },
];

const W = 760;
const H = 300;
const M = { left: 66, right: 22, top: 16, bottom: 46 };

function drawChart(series, livePenetration) {
  const root = svg('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${series.metric.label} effect of V2X versus baseline, ${series.title}` });
  const { lo, hi } = yDomain(series.points);
  const y = linearScale(lo, hi, H - M.bottom, M.top);
  const xs = series.points.map((p) => p.x);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const x = linearScale(x0, x1, M.left + 18, W - M.right - 18);

  for (const t of niceTicks(lo, hi, 5)) {
    root.append(svg('line', { class: t === 0 ? 'zero' : 'grid', x1: M.left, x2: W - M.right, y1: y(t), y2: y(t) }));
    root.append(svg('text', { x: M.left - 8, y: y(t) + 3.5, 'text-anchor': 'end' }, String(Number(t.toFixed(3)))));
  }
  const dir = series.metric.lowerIsBetter ? 'below 0: V2X better' : 'above 0: V2X better';
  root.append(svg('text', { x: M.left, y: H - 8 }, `${series.xLabel ?? ''}`));
  root.append(svg('text', { x: W - M.right, y: H - 8, 'text-anchor': 'end' }, `effect = V2X − baseline (${series.metric.unit || 'count'}); ${dir}`));

  // Live run marker on the adoption sweep.
  if (series.experimentId === 'e2' && livePenetration !== null && livePenetration >= x0 && livePenetration <= x1) {
    const lx = x(livePenetration);
    root.append(svg('line', { class: 'live', x1: lx, x2: lx, y1: M.top, y2: H - M.bottom }));
    root.append(svg('text', { class: 'live-label', x: lx + 5, y: M.top + 10 }, `live run ${Math.round(livePenetration * 100)}%`));
  }

  root.append(
    svg('polyline', { class: 'line', points: series.points.map((p) => `${x(p.x)},${y(p.mean)}`).join(' ') }),
  );
  for (const p of series.points) {
    const cx = x(p.x);
    const g = svg('g', { class: p.tone });
    g.append(svg('title', {}, `${p.label}: ${p.text} (n = ${p.n} seeds, ${TONE_WORD[p.tone]})`));
    if (p.ci95 > 0) {
      g.append(svg('path', { class: 'whisker', d: `M${cx},${y(p.mean - p.ci95)}V${y(p.mean + p.ci95)}M${cx - 5},${y(p.mean - p.ci95)}H${cx + 5}M${cx - 5},${y(p.mean + p.ci95)}H${cx + 5}` }));
    }
    g.append(svg('circle', { class: p.reference ? 'ref' : '', cx, cy: y(p.mean), r: 5 }));
    root.append(g);
    root.append(svg('text', { x: cx, y: H - M.bottom + 16, 'text-anchor': 'middle' }, p.label));
  }
  return root;
}

function seriesTable(series) {
  const t = el('table', 'rtable');
  const head = el('tr');
  for (const h of [series.xLabel ?? '', `${series.metric.label} effect (mean ± 95% CI)`, 'seeds', 'vs baseline']) head.append(el('th', '', h));
  t.append(head);
  for (const p of series.points) {
    const tr = el('tr');
    tr.append(el('td', '', p.label), el('td', `num ${p.tone}`, p.text), el('td', 'num', String(p.n)), el('td', p.tone, p.reference ? 'is the baseline' : TONE_WORD[p.tone]));
    t.append(tr);
  }
  return t;
}

function overviewTable() {
  const t = el('table', 'rtable');
  const head = el('tr');
  for (const h of ['exp', 'condition', 'arm', 'seeds', 'delay s', 'throughput /h', 'PET near-misses', 'TTC near-misses']) head.append(el('th', '', h));
  t.append(head);
  for (const r of overviewRows()) {
    const tr = el('tr');
    tr.append(el('td', '', r.experiment), el('td', '', r.condition), el('td', '', r.arm), el('td', 'num', String(r.seeds)));
    for (const k of ['delay', 'throughput', 'pet', 'ttc']) tr.append(el('td', `num ${r[k].tone}`, r[k].text));
    t.append(tr);
  }
  const wrap = el('div', 'scroll-x');
  wrap.append(t);
  return wrap;
}

/**
 * @param {object} o
 * @param {HTMLElement} o.root HUD root to mount the button into
 * @param {() => number|null} [o.getLivePenetration] current live adoption (0..1) for the chart marker
 */
export function createResultsPanel({ root, getLivePenetration = () => null }) {
  // ?results=1 opens the panel; ?rtab=adoption|demand|all and ?metric=<key>
  // preselect the tab/metric (used for screenshots and the demo).
  const q = new URLSearchParams(window.location.search);
  let tab = TABS.some((t) => t.id === q.get('rtab')) ? q.get('rtab') : 'adoption';
  let metricKey = METRICS.some((m) => m.key === q.get('metric')) ? q.get('metric') : 'avgDelaySeconds';

  const button = el('button', 'results-btn', 'Results');
  button.type = 'button';
  button.append(el('kbd', '', 'R'));

  const overlay = el('div', 'results-overlay');
  const card = el('div', 'results-card');
  card.tabIndex = -1;
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-label', 'Experiment results');
  overlay.append(card);
  root.append(button);
  document.body.append(overlay);

  function render() {
    card.textContent = '';
    const close = el('button', 'results-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close results');
    close.addEventListener('click', () => api.close());
    card.append(close, el('h1', '', 'Experiment results'));
    card.append(
      el(
        'p',
        'lede',
        `Precomputed offline, not from the live run. Each point is the paired per-seed difference between V2X and its matched baseline (same seeds): mean ± 95% CI. ` +
          `${RESULTS.experiments.e2.seeds} seeds for the adoption sweep, ${RESULTS.experiments.e4.seeds} for the others, ${RESULTS.warmupSeconds} s warm-up.`,
      ),
    );

    const tabs = el('div', 'tabs');
    tabs.setAttribute('role', 'tablist');
    for (const t of TABS) {
      const b = el('button', 'tab', t.label);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(t.id === tab));
      b.addEventListener('click', () => {
        tab = t.id;
        render();
      });
      tabs.append(b);
    }
    card.append(tabs);

    const current = TABS.find((t) => t.id === tab);
    if (current.experiment) {
      const row = el('div', 'chart-row');
      row.append(el('span', 'dim', 'Metric'));
      const sel = el('select');
      sel.setAttribute('aria-label', 'Metric');
      for (const m of METRICS) {
        const o = el('option', '', m.label);
        o.value = m.key;
        o.selected = m.key === metricKey;
        sel.append(o);
      }
      sel.addEventListener('change', () => {
        metricKey = sel.value;
        render();
      });
      const lg = el('div', 'legend-inline');
      for (const [c, label] of [['#22d3ee', 'clearly better'], ['#fbbf24', 'clearly worse'], ['#8b94a3', 'within noise']]) {
        const s = el('span');
        const dot = el('i');
        dot.style.background = c;
        s.append(dot, label);
        lg.append(s);
      }
      row.append(sel, lg);
      const series = chartSeries(current.experiment, metricKey);
      card.append(row, drawChart(series, getLivePenetration()), el('div', 'takeaway', takeaway(series)), seriesTable(series));
    } else {
      card.append(overviewTable());
    }

    card.append(
      el(
        'div',
        'rfoot',
        'A point is "clearly better/worse" when its 95% CI excludes zero. Live HUD deltas are single runs; these are the statistically meaningful numbers. ' +
          'Caveats, validity notes and the findings not yet explained are in docs/results.md.',
      ),
    );
  }

  const api = {
    get isOpen() {
      return overlay.classList.contains('open');
    },
    open() {
      render();
      overlay.classList.add('open');
      card.focus();
    },
    close() {
      overlay.classList.remove('open');
    },
    toggle() {
      if (api.isOpen) api.close();
      else api.open();
    },
  };

  button.addEventListener('click', () => api.toggle());
  overlay.addEventListener('pointerdown', (e) => {
    if (e.target === overlay) api.close();
  });
  // Capture phase, so Esc and R are handled here before the camera controls see them.
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'escape' && api.isOpen) {
        api.close();
        e.stopImmediatePropagation();
        e.preventDefault();
      } else if (k === 'r' && !(e.target instanceof HTMLSelectElement)) {
        api.toggle();
        e.stopImmediatePropagation();
        e.preventDefault();
      } else if (api.isOpen) {
        e.stopImmediatePropagation(); // swallow camera/toggle keys while the panel is up
      }
    },
    true,
  );
  return api;
}
