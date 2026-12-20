# Baseline sanity validation (M2-07)

Measured on 2026-12-20 with `node src/batch/measureBaseline.js <ratePerApproachPerHour> <warmupS> <measureS> <seed>`
against the default signal plan (NS/EW, 20 s green each, 3 s yellow, 1 s all-red;
48 s cycle, 42% green per approach) and the default fleet mix
(75% car / 15% van / 10% truck, IDM car-following, per-driver reaction delay,
baseline signal-violation shares).

An earlier version of this file reported an 84.0 s free-flow delay and ~780 veh/h
oversaturated throughput. Both regimes were re-measured after later changes to the
vehicle and conflict logic; the numbers below replace the old ones. The cause of the
change was not bisected.

## Free-flow regime: default demand (200 veh/h/approach, 800/h total)

seed 42, 600 s warm-up + 1200 s measured:

| Metric | Value |
|---|---|
| Throughput | 831 veh/h (demand is 800/h; junction not saturated) |
| Active vehicles at end | 10 |
| Avg travel time | 59.3 s |
| Avg delay (vs free-flow) | 31.9 s |
| Stops per vehicle | 2.74 |
| Idle share | 36.4% |
| Signal violations | 9 |
| Collisions | 0 |

Discharge per movement (veh/h, demand-limited): 24-150.

Seed 42 is the high end. Seeds 1-5 (same settings) gave throughput 759-816 veh/h,
delay 22.3-27.6 s, 2.15-2.55 stops per vehicle, idle share 26.6-32.2%,
5-13 signal violations and 0 collisions.

## Oversaturated regime: 800 veh/h/approach (3200/h total), seed 42

1800 s warm-up + 3600 s measured, with spatiotemporal gap acceptance
(M2-07): movement-vs-movement conflicts are resolved by comparing the
time intervals both vehicles spend in the conflict region instead of
requiring the whole zone to be empty. Tails and heads remain binary.

| Metric | Value |
|---|---|
| Throughput | 683 veh/h |
| Avg travel time | 416.8 s |
| Avg delay | 389.8 s |
| Stops per vehicle | 15.5 |
| Idle share | 80.1% |
| Signal violations | 15 |
| Active vehicles at end | 192 |
| Collisions | 0 |

Discharge per movement at saturation: left-turn movements reach
188-203 veh/h each; through/right movements starve to 0-7 veh/h (the
S-approach through movement discharged nothing).

## Where the junction saturates (from E4, 30 seeds, baseline arm)

| Demand (veh/h/approach) | Offered (veh/h) | Delivered (veh/h) | Avg delay |
|---|---|---|---|
| 150 | 600 | 587 | 18.1 s |
| 200 | 800 | 780 | 26.1 s |
| 250 | 1000 | 933 | 56.7 s |

Delay roughly doubles between 200 and 250 veh/h/approach, so the junction is
already struggling by 250. Under extreme overload (800 veh/h/approach, above)
throughput falls to 683 veh/h rather than holding at its peak.

## Known limitation: junction capacity

Two conservative mechanisms remain:

1. **Binary tail/head zones.** Queued approach traffic and blocked exit
   lanes still require full clearance. Under oversaturation cross-approach
   queues are permanently occupied, which starves turning movements;
   lefts survive only because they ignore tail conflicts by design.
2. **Dense conflict graph.** ~38 movement pairs conflict (all verified
   geometrically necessary: perpendicular paths cross at <1 m,
   turn-involved adjacent-lane pairs at ~3.5 m were confirmed by observed
   truck swept-path collisions). Even with gap acceptance, pairwise time
   separation over ~10-20 m conflict regions keeps capacity well below
   that of a real signalized intersection. The author's rough reference
   is ~2000+ veh/h; that figure is not sourced here, so treat the gap
   as qualitative.

A realistic saturation flow would need fine-grained conflict-point
reservations and queue-aware yielding, which this project did not build.
Results are reported as measured; the baseline is not adjusted to favor
V2X. The acceptance criterion "saturation flow per lane is in a plausible
range" is therefore not met, and M2-07 stays partially done.

## Reproduce

```
node src/batch/measureBaseline.js 200 600 1200 42   # free-flow baseline
node src/batch/measureBaseline.js 800 1800 3600 42  # oversaturation (~50 s)
npm test                                            # includes saturation sanity test
```
