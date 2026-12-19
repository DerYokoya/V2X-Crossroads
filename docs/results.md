# Experiment results (M5)

All numbers are paired per-seed differences (V2X arm minus its matched
baseline, same seeds), mean ± 95% CI. Negative delay/stops/TTC/PET means V2X
is better. E1/E2: 100 seeds. E3–E6: 30 seeds. Full tables: `e1-e6-findings.md`.
Charts: `results/final/charts/`. Nothing was tuned to favor V2X.

## Headline

In this simulator V2X does **not** reduce delay, stops, or increase throughput
at any adoption level, demand level, or channel quality tested.

- **E2 (adoption sweep, 200 veh/h/approach):** delay rises with penetration:
  +0.85±0.46 s at 25%, +1.51±0.54 at 50%, +1.96±0.74 at 75%, +2.84±0.90 at
  100%. Throughput is unchanged (CI spans 0).
- **Safety is mixed.** PET near-misses fall with adoption (−8.0±1.9 per run
  at 100%), but TTC near-miss counts rise (+192±38 at 100%). Collisions are
  rare (0–0.2 per run) and the differences are within noise.
- **E4 (demand):** delay penalty +1.4±0.3 s at 50 veh/h/approach up to
  +3.4±2.2 at 200; neutral at 250 (+3.7±6.3), where the junction is already
  oversaturated. PET benefit grows with demand (−15.4±4.7 at 250).
- **E3 (network):** every channel condition is worse than baseline; 500 ms
  latency + 200 ms jitter is worst (+6.9±1.5 s). 30% loss and an 80 m range
  are no worse than the default channel.
- **E5 (occlusion):** with radio occlusion disabled V2X is *worse* (+12.1±2.6 s
  vs +3.3±2.2 s with occlusion), because far more BSMs are received.
- **E6 (emergency, 20/h/approach):** versus baseline, emergency delay is
  +2.3±3.0 s (V2X yield only), +3.6±2.9 (adaptive, no preemption) and
  +8.2±6.3 (adaptive + preemption). Preemption did not shorten emergency
  trips and raised overall delay by +11.9±6.1 s relative to adaptive without
  it.

## Not explained yet

The model's V2X policies add delay even at 50 veh/h/approach, and preemption
makes emergency delay worse. Plausible causes (untested hypotheses): collision
warnings and auto-brake trigger braking that the baseline never does; the
conservative whole-path/gap-acceptance junction (docs/baseline.md) turns any
extra braking into queueing; preemption forces an extra yellow + all-red
clearance that costs more than it saves. These are candidates to investigate,
not conclusions.

## Validity notes

- E4 stops at 250 veh/h/approach. The baseline junction saturates near 195
  (docs/baseline.md), and V2X broadcast is O(n²) in vehicles, so runs above
  ~300 take minutes each.
- E3 is paired against the E1 baseline rows (same seeds 1–30, same demand).
- E6 raises emergency rate from 3 to 20 /h/approach to get a usable sample.
- Delay is measured after a 300 s warm-up; the V2X arm at 0% penetration
  equals baseline (tested).
