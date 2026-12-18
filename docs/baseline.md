# Baseline sanity validation (M2-07)

Measured with `node src/batch/measureBaseline.js <ratePerApproachPerHour> <warmupS> <measureS> <seed>`
against the default signal plan (NS/EW, 20 s green each, 3 s yellow, 1 s all-red;
48 s cycle, 42% green per approach) and the default fleet mix
(75% car / 15% van / 10% truck, IDM car-following, per-driver reaction delay,
baseline signal-violation shares).

## Free-flow regime — default demand (200 veh/h/approach, 800/h total)

seed 42, 600 s warm-up + 1200 s measured:

| Metric | Value |
|---|---|
| Throughput | 774 veh/h (≈ demand; junction not saturated) |
| Active vehicles at end | 16 |
| Avg travel time | 111.5 s |
| Avg delay (vs free-flow) | 84.0 s |
| Stops per vehicle | 3.67 |
| Idle share | 63.5% |
| Signal violations | 7 |
| Collisions | 0 |

Discharge per movement (veh/h, demand-limited): 24–144.

## Oversaturated regime — 800 veh/h/approach (3200/h total), seed 42

1800 s warm-up + 3600 s measured, with spatiotemporal gap acceptance
(M2-07): movement-vs-movement conflicts are resolved by comparing the
time intervals both vehicles spend in the conflict region instead of
requiring the whole zone to be empty. Tails and heads remain binary.

| Metric | Value |
|---|---|
| Throughput | ~780 veh/h |
| Avg delay | ~330 s |
| Stops per vehicle | ~15 |
| Signal violations | ~16 |
| Collisions | 0 |

Discharge per movement at saturation: left-turn movements reach
~217–218 veh/h each; through/right movements starve to ~1–12 veh/h.

## Known limitation — junction capacity

Two conservative mechanisms remain:

1. **Binary tail/head zones.** Queued approach traffic and blocked exit
   lanes still require full clearance. Under oversaturation cross-approach
   queues are permanently occupied, which starves turning movements —
   lefts survive only because they ignore tail conflicts by design.
2. **Dense conflict graph.** ~38 movement pairs conflict (all verified
   geometrically necessary — perpendicular paths cross at <1 m,
   turn-involved adjacent-lane pairs at ~3.5 m were confirmed by observed
   truck swept-path collisions). Even with gap acceptance, pairwise time
   separation over ~10–20 m conflict regions bounds capacity near
   ~800 veh/h versus ~2000+ veh/h for a real signalized intersection.

Realistic saturation flow needs the full M3 V2X reservation protocol:
fine-grained conflict-point reservations and queue-aware yielding.
Results are reported as measured; the baseline is not adjusted to favor
V2X.

## Reproduce

```
node src/batch/measureBaseline.js 200 600 1200 42   # free-flow baseline
node src/batch/measureBaseline.js 800 1800 3600 42  # oversaturation
npm test                                            # includes saturation sanity test
```
