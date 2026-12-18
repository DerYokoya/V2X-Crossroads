// Policy swap interface (M3-07).
//
// Baseline and V2X configurations are interchangeable through POLICIES:
// each name resolves to {signal, penetrationRate, v2x} which the caller
// feeds into the SAME engine systems — createSignalController /
// createAdaptiveSignal both satisfy the controller interface, and
// createSpawnSystem / createV2xSystem take penetrationRate as config.
// There is no separate code path per policy.

import { V2X } from '../sim/config.js';
import { createSignalController, DEFAULT_PLAN } from '../sim/signal.js';
import { createAdaptiveSignal } from './adaptiveSignal.js';

export const POLICIES = Object.freeze({
  // No V2X at all: fixed-time signal, 0% penetration, no channel system.
  baseline: Object.freeze({
    id: 'baseline',
    signal: 'fixed',
    penetrationRate: 0,
    v2x: false,
  }),
  // V2X equipped fleet, fixed-time signal (isolates the V2X effect).
  v2x: Object.freeze({
    id: 'v2x',
    signal: 'fixed',
    penetrationRate: V2X.penetrationRate,
    v2x: true,
  }),
  // V2X fleet + adaptive signal driven by V2I reports.
  'v2x-adaptive': Object.freeze({
    id: 'v2x-adaptive',
    signal: 'adaptive',
    penetrationRate: V2X.penetrationRate,
    v2x: true,
  }),
});

export function policyConfig(name) {
  const p = POLICIES[name];
  if (!p) throw new Error(`unknown policy "${name}"; expected one of ${Object.keys(POLICIES)}`);
  return p;
}

/**
 * Build the signal controller for a policy. Adaptive and fixed controllers
 * share the same interface, so signalSystem() works for both.
 */
export function createSignalForPolicy(name, { plan = DEFAULT_PLAN, ...opts } = {}) {
  const p = policyConfig(name);
  return p.signal === 'adaptive'
    ? createAdaptiveSignal({ plan, ...opts })
    : createSignalController({ plan });
}
