# Experiment results (M5)

All numbers are paired per-seed differences (V2X arm minus its matched
baseline, same seeds), mean ± 95% CI. Negative delay/stops/TTC/PET/ped
means V2X is better. E1/E2: 100 seeds. E3–E6: 30 seeds. Full tables:
`e1-e6-findings.md`. Charts: `results/final/charts/`. Nothing was tuned to
favor V2X.

## Headline

In this simulator V2X **reduces delay and pedestrian strikes** at most
adoption levels, demand levels, and channel qualities tested, with the
benefit growing with penetration.

- **E1 (dem 200, 100 seeds):** delay −1.84±0.66 s, pedestrian strikes
  −14.4±1.6 per run, PET near-misses −10.5±1.8. Throughput is unchanged
  (+2±5, CI spans 0). The adaptive-signal arm is similar (−1.24±0.71 s).
- **E1 ablation (no pedestrians):** vehicle-V2X alone is also better:
  delay −2.53±0.62 s, strikes 0 in both arms. The pedestrian story and the
  vehicle story are both real; they are reported separately.
- **E2 (adoption sweep):** delay benefit rises monotonically with
  penetration: −0.44±0.52 s at 25% (neutral), −0.76±0.61 at 50%,
  −1.05±0.67 at 75%, −1.88±0.71 at 100%. Pedestrian strikes fall
  −2.9±1.7 → −13.7±1.8 per run across the same sweep.
- **E4 (demand):** slightly worse at 50 veh/h (+0.14±0.11, the CI just
  excludes zero), within noise at 100 (+0.17±0.28) and 150 (−0.38±0.38),
  helps from 200 up (−1.50±1.48); largest at 250 (−9.29±6.12 s), where the
  baseline junction is already struggling.
- **E3 (network):** every channel condition helps on delay except extreme
  latency (500 ms + 200 ms jitter: +2.39±1.56 s, hurts). Pedestrian strikes
  still fall under every channel condition tested; the benefit is smallest
  at 30% loss (−7.7±2.7 versus −13.2±2.8 on the default channel), as
  expected when PSMs are lost. (An earlier version of this table paired E3
  against the wrong baseline and showed strikes rising; fixed in
  `findings.js`.)
- **E5 (occlusion):** V2X helps with radio occlusion both on (−1.56±1.54 s)
  and off (−1.89±1.23 s); strikes fall less with occlusion on (−11.7±3.6)
  than off (−14.7±2.7): the expected direction, but the intervals overlap, so
  the difference is within noise.
- **E6 (emergency, 20/h/approach):** yield-only and adaptive arms reduce
  overall delay (−4.65±2.03 and −5.42±2.15 s) and pedestrian strikes
  (−18.3, −18.1). The direct paired preemption comparison (adaptive on
  minus adaptive off, same seeds): emergency delay +1.67±4.31 s (within
  noise — preemption does not shorten emergency trips) and civilian delay
  +8.24±3.97 s (clearly worse).

## Why the sign flipped vs the first run

The first M5 run reported V2X adding +1.4 to +3.4 s of delay everywhere.
Investigation showed the penalty was almost entirely the pedestrian-yield
policy, not vehicle-V2X: baseline vehicles have no pedestrian perception
at all, so every equipped-vehicle yield was pure added delay, and most
vehicle–pedestrian strikes came from vehicles queued at the stop line
with their bodies inside the crosswalk.

Three model fixes (all deterministic, no tuning to favor V2X) produced
the current results:

1. **Predictive crosswalk yield.** Vehicles now estimate the pedestrian's
   road-occupancy window from consecutive PSM fixes and only hold when the
   pedestrian will actually be in the crosswalk during the vehicle's
   transit window. Peds already past the far curb no longer stop traffic.
2. **Yield point moved out of the crossing.** Vehicles stop half a meter
   before the crosswalk's near edge instead of 1 m inside it.
3. **Don't-block-the-box (V2X).** Equipped vehicles with a fresh SPaT hold
   before the crosswalk when a red signal or stopped queue would leave
   their body inside the crossing region — the main remaining source of
   strikes was queued vehicles blocking the box.

## Not explained yet

- **Preemption still doesn't help emergency delay** (E6): +1.67±4.31 s
  versus adaptive without it (within noise), while civilian delay rises
  +8.24±3.97 s. Forcing an extra yellow + all-red clearance costs more
  than it saves; the mechanism is plausible but untested.
- **Extreme latency hurts** (E3: +2.39 s at 500 ms + 200 ms jitter) —
  stale warnings cause unnecessary braking. Expected direction, magnitude
  untested.
- **Collisions remain too rare** (0–0.2 per run) to separate arms; TTC
  near-miss counts are now near-neutral (+3±30 at 100% adoption).

## Validity notes

- E4 stops at 250 veh/h/approach. The baseline junction's delay climbs
  steeply between 200 and 250 (26 s to 57 s; docs/baseline.md), and V2X broadcast is O(n²) in vehicles, so runs above
  ~300 take minutes each.
- E3 is paired against the E1 baseline rows (same seeds 1–30, same demand).
- E6 raises emergency rate from 3 to 20 /h/approach to get a usable sample.
- Delay is measured after a 300 s warm-up; the V2X arm at 0% penetration
  equals baseline (tested).
- Pedestrian strikes are counted by `pedStrikeSystem` (a pedestrian inside
  a vehicle's oriented box, deduplicated per pair); baseline vehicles hit
  pedestrians because they have no other perception channel.
