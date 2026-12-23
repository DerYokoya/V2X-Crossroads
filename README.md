# V2X Crossroads

An agent-based simulator of a signalized four-way intersection, built to answer one question honestly: **how much V2X (vehicle-to-everything) adoption does it take before connected vehicles make a junction better, and when does it make things worse?**

Vehicles, pedestrians and emergency vehicles exchange typed messages (BSM, SPaT, PSM, PRM) over a lossy radio channel. Every experiment compares a V2X arm against a no-V2X baseline on **identical seeds**, and reports paired differences with 95% confidence intervals. A live 3D view runs the same engine in the browser.

Built solo for the UrbanForge Hackathon (track: Smart Transportation).

![V2X Crossroads live view: gray cars have no V2X radio, cyan cars do; cyan arcs are delivered messages, amber arcs ending in a cross are dropped packets](docs/images/10-drone-clean.png)

**Live demo:** <https://deryokoya.github.io/V2X-Crossroads/>

## What the experiments found

> In this simulator, V2X **reduces delay and pedestrian strikes** at most adoption levels, demand levels and channel qualities tested, with the benefit growing with penetration. It does not raise throughput, it hurts under extreme channel latency, and emergency preemption still does not pay off. The result is reported as measured; nothing was tuned to favor V2X.

Paired per-seed difference, V2X minus matched baseline, mean ± 95% CI (negative means V2X is better). Demand is 200 veh/h per approach, after a 300 s warm-up.

| V2X adoption (E2, 100 seeds) | Delay | Pedestrian strikes / run | PET near-misses / run | TTC near-miss samples / run |
| --- | --- | --- | --- | --- |
| 25% | −0.44 ± 0.52 s | −2.9 ± 1.7 | −1.3 ± 1.4 | −16 ± 15 |
| 50% | −0.76 ± 0.61 s | −6.1 ± 1.6 | −3.5 ± 1.5 | −11 ± 21 |
| 75% | −1.05 ± 0.67 s | −9.6 ± 1.6 | −7.1 ± 1.7 | +4 ± 30 |
| 100% | −1.88 ± 0.71 s | −13.7 ± 1.8 | −10.4 ± 1.7 | +3 ± 30 |

- **Delay falls with adoption.** It is clearly better than baseline from 50% adoption up (−1.88 ± 0.71 s at 100%).
- **Pedestrian strikes fall by about half.** At full penetration the V2X arm records about 14 fewer vehicle–pedestrian strikes per 30-minute run, 29.4 down to 15.1 (−49%, E1). A no-pedestrian ablation (delay −2.53 ± 0.62 s) shows the vehicle-V2X effect is real on its own.
- **Safety improves.** PET near-misses fall steadily with adoption (−10.4 ± 1.7 per run at 100%); TTC near-miss counts are now near-neutral. Collisions are rare and the differences are within noise.
- **Channel quality matters at the extremes.** Every channel condition tested helps except 500 ms latency with 200 ms jitter (+2.39 ± 1.56 s, hurts). 30% loss still helps on delay (−1.30 ± 1.19 s) but shrinks the pedestrian-strike benefit from −13.2 ± 2.8 to −7.7 ± 2.7 per run, as expected when PSMs are dropped (E3).
- **Occlusion may cost some benefit, not all of it.** With radio occlusion on, strikes fall −11.7 ± 3.6 per run versus −14.7 ± 2.7 with it off. That is the expected hidden-vehicle direction, but the two intervals overlap, so the difference is within noise (E5).
- **Emergency preemption still did not pay off.** Versus the adaptive signal without it, preemption did not shorten emergency trips (+1.67 ± 4.31 s, within noise) and clearly raised civilian delay (+8.24 ± 3.97 s) (E6).
- **Demand:** a hair worse at 50 veh/h/approach (+0.14 ± 0.11 s, the interval just excludes zero), within noise at 100 and 150, helps from 200 up (−1.50 ± 1.48 s), and largest at 250 where the baseline junction is already struggling (−9.29 ± 6.12 s) (E4).

An earlier run of these experiments reported V2X *adding* delay everywhere. The cause turned out to be the pedestrian-yield policy, not vehicle-V2X: baseline vehicles have no pedestrian perception at all, so every yield was pure added delay, and most strikes came from vehicles queued at the stop line blocking the crosswalk. Predictive yielding, a yield point outside the crossing, and don't-block-the-box queue placement (all detailed in `docs/results.md`) flipped the sign honestly. Full tables and validity notes: [`docs/results.md`](docs/results.md) and [`docs/e1-e6-findings.md`](docs/e1-e6-findings.md). The same charts are in the app: press **R**.

## Quick start

Requires Node 22.12 or newer (the test runner needs it; developed on Node 22).

```bash
npm install
npm run dev        # live 3D view at the URL Vite prints
npm test           # full suite, incl. determinism and V2X-at-0%-equals-baseline checks
npm run lint
npm run build      # static site in dist/ (deployable to GitHub Pages)
```

Some tests run long simulations; on a single core the full suite takes several minutes.

## Using the live view

The app runs a V2X run and, in lockstep, a baseline run on the same seed, so the HUD deltas are real same-seed comparisons (single runs: direction only; the confidence intervals are in the results panel).

![Side by side: baseline on the left, V2X at 60% adoption on the right, same seed and signal phase](docs/images/03-split-baseline-vs-v2x.png)

| Key / mouse | Action |
| --- | --- |
| drag, wheel, right-drag or Shift-drag | orbit, zoom, pan |
| click a car | follow it (Esc releases; Esc again returns to top-down) |
| `T` / `F` | top-down view / free-look fly camera (WASD, Q/E, Shift = faster) |
| `D` | cinematic drone: a slow pan around the junction (drag to take over) |
| `L` / `V` | message-link arcs / side-by-side baseline vs V2X |
| `R` | experiment results panel with the adoption chart |

Colors: cyan = V2X vehicle, gray = no V2X, amber = signals and warnings, crimson = near-miss or collision. Link arcs come from a rate-limited **sample** of the real message stream (cyan = delivered, amber ending in a cross = dropped), so they show the character of the traffic, not every packet. The adoption slider restarts the run on the same seed.

Optional URL parameters:

| Param | Meaning | Default |
| --- | --- | --- |
| `seed=N` | run seed | 1 |
| `speed=N` | sim speed multiplier | 1 |
| `pen=N` | initial V2X adoption, percent | 50 |
| `demand=N` | vehicles/hour/approach (try 900 for a crowd) | 200 |
| `policy=v2x-adaptive` | adaptive signal instead of fixed-time | `v2x` |
| `warmup=N` | pre-run N sim seconds so the road starts busy | 0 |
| `bloom=X` | bloom strength, `0` turns it off | 0.9 |
| `pr=X` | device-pixel-ratio cap (lower on a weak GPU) | 1.5 |
| `links=0`, `shadows=0`, `split=1` | start with arcs off / shadows off / side by side | |

## Architecture

![Architecture: one headless simulation core feeding both the batch experiments and the browser app](docs/images/01-architecture.png)

The simulation core (`src/sim`, `agents`, `v2x`, `policy`, `metrics`) never imports Three.js or touches the DOM, so it runs unchanged in Node (experiments, tests) and in the browser. `src/policy/buildSystems.js` builds the engine's system list for both consumers, so the live view has no separate "demo physics".

| Path | Contents |
| --- | --- |
| `src/sim/` | fixed-timestep engine (0.05 s), seeded RNG streams, junction geometry, signals, line-of-sight occlusion |
| `src/agents/` | vehicles (IDM car-following, routing, reaction delay), pedestrians, spawning |
| `src/v2x/` | message types, channel model, V2V/V2I system, network stats, sampled message trace |
| `src/policy/` | fixed-time and adaptive signals, policy presets, `buildSystems` |
| `src/metrics/` | flow, conflicts (collision, TTC, PET), fuel/CO2 proxy |
| `src/batch/` | experiment definitions and runner, aggregation, findings, charts, results-data builder |
| `src/render/` | read-only Three.js renderer: instanced meshes, bloom, radial fog, link arcs, blob shadows, camera rig |
| `src/ui/` | HUD, controls, results panel |
| `src/session.js` | live V2X run plus same-seed shadow baseline |
| `results/final/` | raw rows, merged data, summaries and SVG charts |
| `docs/` | `results.md`, `e1-e6-findings.md`, `baseline.md`, visuals, write-up |

Design rules: no `Math.random()` or wall-clock inside the core (three seeded streams: demand, behavior, network, so V2X randomness can never perturb traffic demand); the renderer only reads world state; the same seed always gives an identical run.

## The model in brief

- **Junction:** one isolated four-leg signalized intersection, one or two lanes per approach, left/through/right movements, corner buildings. Fixed-time baseline plan: 20 s green per axis, 3 s yellow, 1 s all-red.
- **Drivers:** IDM car-following, per-driver reaction delay, a small share of yellow and red violators, gap acceptance at conflict zones. Fleet mix 75% cars, 15% vans, 10% trucks (trucks block line of sight).
- **V2X, per equipped vehicle (equipment is decided at spawn):** BSMs at 10 Hz; collision warnings from time-to-collision with automatic braking; SPaT speed advisory at 1 Hz; yielding to emergency vehicles; short-gap platooning; pedestrian PSMs at 2 Hz for predictive crosswalk yielding, plus don't-block-the-box queue placement from SPaT map data. Unequipped vehicles neither send nor receive.
- **V2X infrastructure:** SPaT broadcast, and an adaptive signal that skips or extends green from V2I reports, with optional emergency preemption.
- **Channel (defaults):** 100 ms latency, 50 ms jitter, 5% loss, 300 m range, with radio line of sight blocked by buildings and large vehicles. These are simplified abstractions chosen within published DSRC and C-V2X ranges, not a radio-level model.
- **Metrics:** throughput, delay, stops, idle share; collisions, pedestrian strikes, near-misses by TTC (< 1.5 s, closest approach < 8 m) and PET (< 2 s); a fuel/CO2 **proxy**; network stats (sent, delivered, dropped, latency).

## Reproduce the experiments

All sweeps run headless in Node. Every config runs the same seed list, so seed *i* of one arm pairs with seed *i* of another. Experiment IDs: `e1-baseline-vs-v2x`, `e2-adoption-sweep`, `e3-network-sweep`, `e4-demand-sweep`, `e5-occlusion-sweep`, `e6-emergency-priority`.

```bash
# run one experiment (final results used 100 seeds for E1/E2 and 30 for E3-E6)
node src/batch/runExperiments.js --experiment=e2-adoption-sweep --seeds=100 --out=results/final/e2

# long runs can be split into seed chunks and merged
node src/batch/runExperiments.js --experiment=e4-demand-sweep --seeds=30 --seed-start=1 --out=results/final/e4/chunks
node src/batch/merge.js results/final/e4/experiments-e4-demand-sweep.json results/final/e4/chunks/*.json

# analysis
node src/batch/findings.js                         # paired effects table, E1-E6
node src/batch/charts.js --findings=results/final  # SVG charts -> results/final/charts
npm run results:data                               # refresh the in-app results panel data
```

Use `--workers=N` on multi-core machines. Each run simulates 30 minutes of traffic with a 300 s warm-up excluded from the statistics. Runs above about 300 veh/h/approach take minutes each because V2X broadcast is O(n²) in vehicles.

**Checks that keep it honest:** the same seed gives an identical world-state hash (`src/sim/determinism.test.js`); a V2X run at 0% adoption equals the baseline; a test fails if the app's results data drifts from `results/final`; and a test checks that the live app and the batch harness produce the same message counts and conflict counts for the same configuration.

## Limitations

**1. V2X helps here, but modestly and conditionally.** Delay falls up to about 1.9 s per trip at full adoption and pedestrian strikes drop about half, but throughput does not rise, V2X adds a hair of delay at the lowest demand and is within noise through 150 veh/h/approach, extreme channel latency reverses the delay benefit, and emergency preemption still does not shorten emergency trips. This is a result about *this simulator's policies on this junction*, not a claim about real-world V2X performance.

Other limitations:

- **The baseline junction is conservative.** Conflict-zone and gap-acceptance rules make the junction saturate early. In E4 the baseline's mean delay rises from 26 s at 200 veh/h/approach to 57 s at 250 (it delivers 933 of 1,000 offered veh/h), and under extreme overload (800 veh/h/approach) throughput collapses to about 680 veh/h because through movements starve. A real signalized junction would carry considerably more. Extra braking from V2X warnings may be amplified into queueing by this conservatism. E4 stops at 250 veh/h/approach for this reason. Measurements are in [`docs/baseline.md`](docs/baseline.md).
- **Single intersection, not a network.** No corridor effects, no green-wave coordination across junctions, no route choice.
- **Simplified dynamics and drivers.** IDM car-following with sampled reaction delay; vehicles do not change lanes; cyclists were descoped.
- **V2P benefits are partly built in.** Vehicles have no pedestrian perception except through PSM radio messages, so any yield to a pedestrian is a V2X effect by construction.
- **Safety metrics are surrogates.** TTC near-misses are counted by sampling once per simulated second, so a lasting close pair counts repeatedly. They measure conflict exposure, not crashes, and collisions are too rare here to detect differences reliably. The live HUD's counts use the same definition.
- **Fuel and CO2 are a proxy** from idle time and stop counts, not a validated emissions model.
- **The channel is an abstraction** of DSRC and C-V2X (latency, jitter, loss, range, line of sight), not a radio simulation.
- **Sweep design.** The adoption sweep uses 0/25/50/75/100%, not 10% steps. E3 to E6 use 30 seeds (E1/E2 use 100). E6 raises the emergency-vehicle rate from 3 to 20 per hour per approach to get enough samples.
- **Relative effects only.** Results show relative differences under stated assumptions. They are not predictions for any real city and the model is not calibrated against field data.

## Credits

Built with [Three.js](https://threejs.org), [Vite](https://vitejs.dev) and [Vitest](https://vitest.dev). Channel defaults sit within published DSRC and C-V2X ranges; all traffic, driver and V2X behavior is implemented in this repository.

## License

[MIT](LICENSE)
