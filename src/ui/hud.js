// HUD (M6-03): plain-DOM telemetry panels. All numbers come from
// hudView() in hudModel.js; this file only places them on screen.
//
// Panels: title/status, signal countdown, live counters, V2X vs baseline
// deltas, message feed, and the adoption and bloom controls.
//
// Text is written with textContent only (never innerHTML), and a node is
// touched only when its text actually changes, so the HUD stays cheap at 4 Hz.

import './hud.css';
import { DELTA_KEYS, deltaTone, formatDelta, formatValue } from './hudModel.js';
import { APPROACH_IDS } from '../sim/network.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

function setClass(node, className) {
  if (node.className !== className) node.className = className;
}

function panel(title, extra) {
  const p = el('section', 'panel');
  const h = el('h2');
  h.append(el('span', '', title));
  const note = el('em', 'dim', extra ?? '');
  h.append(note);
  p.append(h);
  return { root: p, note };
}

const DELTA_LABELS = {
  throughputPerHour: 'Throughput (veh/h)',
  avgDelaySeconds: 'Avg delay (s)',
  avgStops: 'Stops / vehicle',
  collisions: 'Collisions',
  nearMisses: 'Near-misses (TTC)',
};

/**
 * @param {object} o
 * @param {HTMLElement} o.root
 * @param {{penetration: number, bloom: number}} o.initial penetration 0..1
 * @param {(fraction: number) => void} o.onPenetration called when the slider is released
 * @param {(strength: number) => void} o.onBloom called while the bloom slider moves
 */
export function createHud({ root, initial, onPenetration, onBloom }) {
  const left = el('div', 'col col-left');
  const right = el('div', 'col col-right');

  // ---- title ----
  const title = panel('V2X Crossroads');
  title.root.firstChild.firstChild.className = 'cyan';
  const status = el('div', 'sub num');
  title.root.append(status);

  // ---- signal ----
  const sig = panel('Signal');
  const countdown = el('div', 'countdown num', '—');
  const stage = el('div', 'stage', '');
  const phase = el('div', 'sub num', '');
  const cd = el('div');
  cd.append(countdown, stage, phase);
  const compass = el('div', 'compass');
  const lamps = {};
  const grid = [null, 'N', null, 'W', 'C', 'E', null, 'S', null];
  for (const id of grid) {
    const cell = el('div', 'cell');
    if (id && id !== 'C') {
      const lamp = el('div', 'lamp');
      lamp.title = id;
      lamps[id] = lamp;
      cell.append(lamp);
    } else if (id === 'C') {
      cell.textContent = '+';
    }
    compass.append(cell);
  }
  const sigRow = el('div', 'signal');
  sigRow.append(cd, compass);
  sig.root.append(sigRow);

  // ---- live counters ----
  const counters = panel('Live counters', 'V2X run');
  counters.root.classList.add('counters-panel');
  const ctab = el('table');
  const counterRows = {};
  const counterDefs = [
    ['completed', 'Trips completed'],
    ['throughput', 'Throughput (veh/h)'],
    ['delay', 'Avg delay (s)'],
    ['collisions', 'Collisions'],
    ['nearMisses', 'Near-misses (TTC)'],
    ['sent', 'Messages sent'],
    ['delivered', 'Delivered'],
    ['dropped', 'Dropped'],
    ['latency', 'Mean latency (ms)'],
  ];
  for (const [key, label] of counterDefs) {
    const tr = el('tr');
    const val = el('td', 'num', '—');
    tr.append(el('td', '', label), val);
    ctab.append(tr);
    counterRows[key] = val;
  }
  counterRows.collisions.classList.add('crimson');
  counterRows.nearMisses.classList.add('crimson');
  counters.root.append(ctab);

  left.append(title.root, sig.root, counters.root);

  // ---- deltas ----
  const deltas = panel('V2X vs baseline', 'same seed');
  const dtab = el('table');
  const dhead = el('tr');
  for (const h of ['', 'V2X', 'Base', 'Δ']) dhead.append(el('th', '', h));
  dtab.append(dhead);
  const deltaCells = {};
  for (const key of DELTA_KEYS) {
    const tr = el('tr');
    const cells = { v: el('td', 'num', '—'), b: el('td', 'num', '—'), d: el('td', 'num tone-neutral', '—') };
    tr.append(el('td', '', DELTA_LABELS[key]), cells.v, cells.b, cells.d);
    dtab.append(tr);
    deltaCells[key] = cells;
  }
  const deltaNote = el('div', 'note', '');
  deltas.root.append(dtab, deltaNote);

  // ---- message feed ----
  const feed = panel('V2X message feed', 'sampled');
  feed.root.classList.add('feed-panel');
  const feedList = el('ul', 'feed');
  const feedEmpty = el('div', 'feed-empty', 'No messages yet. Raise V2X adoption above 0%.');
  feed.root.append(feedList, feedEmpty);
  let lastFeedSeq = -1;

  // ---- controls ----
  const controls = panel('Controls');
  controls.root.classList.add('controls');
  const adoptLabel = el('b', 'num cyan', '');
  const adopt = el('input');
  adopt.type = 'range';
  adopt.min = '0';
  adopt.max = '100';
  adopt.step = '5';
  adopt.value = String(Math.round(initial.penetration * 100));
  adopt.setAttribute('aria-label', 'V2X adoption rate');
  const adoptRow = el('label', 'control');
  const adoptTop = el('div', 'row');
  adoptTop.append(el('span', '', 'V2X adoption'), adoptLabel);
  adoptRow.append(adoptTop, adopt, el('div', 'note', 'Release to restart the run on the same seed.'));
  setText(adoptLabel, `${adopt.value}%`);
  adopt.addEventListener('input', () => setText(adoptLabel, `${adopt.value}%`));
  adopt.addEventListener('change', () => onPenetration(Number(adopt.value) / 100));

  const bloomLabel = el('b', 'num cyan', '');
  const bloom = el('input');
  bloom.type = 'range';
  bloom.min = '0';
  bloom.max = '3';
  bloom.step = '0.1';
  bloom.value = String(initial.bloom);
  bloom.setAttribute('aria-label', 'Bloom strength');
  const bloomRow = el('label', 'control');
  const bloomTop = el('div', 'row');
  bloomTop.append(el('span', '', 'Bloom'), bloomLabel);
  bloomRow.append(bloomTop, bloom);
  setText(bloomLabel, Number(bloom.value).toFixed(1));
  bloom.addEventListener('input', () => {
    setText(bloomLabel, Number(bloom.value).toFixed(1));
    onBloom(Number(bloom.value));
  });
  controls.root.append(adoptRow, bloomRow);

  right.append(deltas.root, feed.root, controls.root);

  // ---- legend ----
  const legend = el('div', 'legend');
  for (const [color, label] of [
    ['#22d3ee', 'V2X vehicle'],
    ['#626872', 'no V2X'],
    ['#fbbf24', 'signal / warning'],
    ['#f43f5e', 'near-miss / collision'],
  ]) {
    const item = el('span');
    const dot = el('i');
    dot.style.background = color;
    item.append(dot, label);
    legend.append(item);
  }

  root.append(left, right, legend);

  return {
    update(view) {
      const { live, base, deltas: d, network, signal } = view;

      setText(
        status,
        `seed ${view.seed} · t ${view.time.toFixed(1)} s · ${live.vehicles} veh (${live.equipped} V2X)`,
      );
      const perf = view.fps ? `${Math.round(view.fps)} fps · ${view.drawCalls ?? '?'} draws` : '';
      setText(title.note, perf);

      // signal
      if (signal.ready) {
        setText(countdown, signal.countdown.toFixed(1));
        setText(stage, signal.stageLabel);
        setClass(stage, `stage stage-${signal.stage}`);
        setClass(countdown, `countdown num stage-${signal.stage}`);
        setText(phase, `phase ${signal.phaseId}`);
        for (const id of APPROACH_IDS) setClass(lamps[id], `lamp ${signal.approaches[id]}`);
      }

      // counters
      setText(counterRows.completed, formatValue('completed', live.completed));
      setText(counterRows.throughput, formatValue('throughputPerHour', live.throughputPerHour));
      setText(counterRows.delay, formatValue('avgDelaySeconds', live.avgDelaySeconds));
      setText(counterRows.collisions, String(live.collisions));
      setText(counterRows.nearMisses, String(live.nearMisses));
      setText(counterRows.sent, network.sent.toLocaleString());
      setText(counterRows.delivered, network.delivered.toLocaleString());
      setText(
        counterRows.dropped,
        `${network.dropped.toLocaleString()} (${(network.dropRate * 100).toFixed(1)}%)`,
      );
      setText(counterRows.latency, network.delivered > 0 ? network.meanLatencyMs.toFixed(0) : '—');

      // deltas
      for (const key of DELTA_KEYS) {
        const c = deltaCells[key];
        const ready = d.ready;
        if (key === 'collisions' || key === 'nearMisses') {
          setText(c.v, String(live[key]));
          setText(c.b, String(base[key]));
        } else {
          setText(c.v, ready ? formatValue(key, live[key]) : '—');
          setText(c.b, ready ? formatValue(key, base[key]) : '—');
        }
        setText(c.d, formatDelta(key, d[key]));
        setClass(c.d, `num tone-${deltaTone(key, d[key])}`);
      }
      setText(
        deltaNote,
        d.ready
          ? `Single run, same seed and sim time, ${view.warmupSeconds} s warm-up. Direction only: not statistically significant. See the sweep results for confidence intervals.`
          : `Collecting data: flow deltas appear after ${view.warmupSeconds} s warm-up and 20 completed trips per arm.`,
      );

      // feed: rebuild only when new events arrived
      const newest = view.feed.length ? view.feed[0].seq : -1;
      if (newest !== lastFeedSeq) {
        lastFeedSeq = newest;
        feedList.textContent = '';
        for (const m of view.feed) {
          const li = el('li', m.dropped ? 'drop' : '');
          li.append(
            el('span', 't num', m.t.toFixed(1)),
            el('span', 'type', m.type),
            el('span', 'route', `${m.from} → ${m.to}`),
            el('span', 'lat', m.dropped ? 'DROP' : `${m.latencyMs.toFixed(0)} ms`),
          );
          feedList.append(li);
        }
      }
      feedEmpty.style.display = view.feed.length ? 'none' : '';
    },
  };
}
