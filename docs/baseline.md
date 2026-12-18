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

1800 s warm-up + 3600 s measured:

| Metric | Value |
|---|---|
| Throughput | ~620–1320 veh/h depending on conflict-model revision |
| Avg delay | ~360–480 s |
| Stops per vehicle | ~8–10 |
| Signal violations | ~30–80 |
| Collisions | 0 (safe configuration) |

Discharge per movement at saturation (safe configuration): left-turn
movements reach ~150–210 veh/h; through/right movements starve to
~0–70 veh/h because the whole-path conflict-zone model requires *every*
conflicting zone to be simultaneously clear.

## Known limitation — junction capacity

The v0 conflict model treats each movement path as a mutually exclusive
zone. Conflict pairs were verified geometrically necessary (perpendicular
paths cross at <1 m; opposing left-turners pass ~3.4 m apart, inside truck
swept-path clearance), and same-approach cross-lane pairs were confirmed
necessary by observed truck-vs-car collisions. The result is a safe but
conservative junction: capacity is roughly 600–1300 veh/h total versus
~2000+ veh/h for a real signalized intersection.

Realistic saturation flow requires gap acceptance — letting a vehicle
enter when conflicting traffic will clear the conflict *point* before it
arrives, rather than requiring all conflicting zones empty. That is the
natural role of the M3 V2X reservation protocol and is flagged as future
work rather than tuned away here (results are reported as measured; the
baseline is not adjusted to favor V2X).

## Reproduce

```
node src/batch/measureBaseline.js 200 600 1200 42   # free-flow baseline
node src/batch/measureBaseline.js 800 1800 3600 42  # oversaturation
npm test                                            # includes saturation sanity test
```
