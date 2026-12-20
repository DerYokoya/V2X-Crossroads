# V2X Crossroads

Agent-based V2X (vehicle-to-everything) intersection simulator for the UrbanForge
Hackathon. A fixed-timestep traffic sim models an isolated four-leg signalized
junction; vehicles, pedestrians, and emergency vehicles exchange typed BSM/SPaT/
PRM/PSM messages over a configurable lossy channel, and experiments compare
baseline vs V2X policies on identical seeds.

## Quick start

```bash
npm install
npm run dev        # visual demo (add ?speed=20 to fast-forward)
npm test           # full test suite (determinism + collision tests)
npm run lint       # eslint
```

## Layout

- `src/sim/` — fixed-timestep engine, world state, RNG streams, network geometry, signals
- `src/agents/` — vehicle (IDM + route following), pedestrian, spawn systems
- `src/v2x/` — message types, channel model (latency/jitter/loss/range/occlusion), V2V system, stats
- `src/policy/` — fixed-time and adaptive signal controllers, policy presets
- `src/metrics/` — conflicts (collisions/TTC/PET), flow, emissions
- `src/batch/` — experiment harness and runners
- `src/render/` — read-only Three.js renderer: palette, materials, bloom, radial fog, link arcs, camera rig, blob shadows
- `src/ui/` — DOM HUD (telemetry panels, message feed, adoption slider)
- `src/session.js` — live V2X run + same-seed shadow baseline for the HUD
- `docs/baseline.md` — measured baseline sanity numbers

## Live view (M6)

`npm run dev` opens the live scene. Optional URL parameters:

| Param | Meaning | Default |
| --- | --- | --- |
| `seed=N` | run seed | 1 |
| `speed=N` | sim speed multiplier | 1 |
| `pen=N` | initial V2X adoption, percent | 50 |
| `demand=N` | vehicles/hour/approach (try 900 for a crowd) | 200 |
| `policy=v2x-adaptive` | adaptive signal instead of fixed-time | `v2x` |
| `bloom=X` | bloom strength, `0` turns it off | 0.9 |
| `warmup=N` | pre-run N sim seconds so the road starts busy | 0 |
| `pr=X` | device-pixel-ratio cap (lower it on a weak GPU) | 1.5 |
| `links=0` | start with message link arcs hidden | on |
| `shadows=0` | turn blob shadows off | on |
| `split=1` | start side by side: baseline \| V2X | off |

Controls: drag to orbit, right-drag or Shift-drag to pan, wheel to zoom, click
a car to follow it, `Esc` to release (press again for top-down), `T` top-down,
`F` free-look (WASD to move, Q/E down/up, Shift faster), `L` message links,
`V` side by side, `D` cinematic drone (a slow pan around the junction; drag to take over), `R` results. Link arcs are drawn from a rate-limited sample of the real
V2X messages (cyan = delivered, amber with a cross = dropped), so they show
the character of the traffic, not every packet.

Results panel (`R` or the Results button): the precomputed experiment results,
with the adoption chart (V2X minus baseline, paired per seed, 95% CI) and a
metric selector. It reads `src/ui/resultsData.json`, which is distilled from
`results/final`; after re-running experiments, refresh it with
`npm run results:data` (a test fails if the committed file is out of date).

Colours: cyan = V2X vehicle, gray = no V2X, amber = signals and warnings,
crimson = near-miss or collision. The HUD runs a second, baseline run on the
same seed and shows live V2X-minus-baseline deltas. These are single-run
numbers (direction only); the confidence intervals are in `docs/results.md`.
The adoption slider restarts the run on the same seed. The live run uses the
same system list as the experiments (`src/policy/buildSystems.js`).

## Scope checkpoint (M4-04, Dec 24)

All essential milestones (M1–M3) and the high-priority stretch item (emergency
priority) shipped. Both remaining stretch items were implemented and kept:

- **V2P pedestrians (M4-02)** — kept. PSM broadcasts and crosswalk yield show a
  measurable hidden-pedestrian improvement.
- **Platooning (M4-03)** — kept but reported honestly: equipped followers close
  gaps ~33%, throughput is neutral, and tighter gaps raise near-miss/stops
  counts in dense traffic. `world.platoon = false` disables it for ablation.
- **Cyclists** — descoped, not implemented.

Known limitations documented in `docs/baseline.md`: saturation flow is
conservative (~800 veh/h vs ~2000 real) due to whole-path zone exclusion plus
gap acceptance; temporal gap acceptance / reservations are the M3+ answer.

## Reproduce the experiments (M5)

```bash
node src/batch/runExperiments.js --experiment=e2-adoption-sweep --seeds=100 --out=results/final/e2
node src/batch/runExperiments.js --experiment=e4-demand-sweep --seeds=30 --seed-start=1 --out=results/final/e4/chunks
node src/batch/merge.js results/final/e4/experiments-e4-demand-sweep.json results/final/e4/chunks/*.json
node src/batch/findings.js                        # paired effects table (E1-E6)
node src/batch/charts.js --findings=results/final # SVG charts -> results/final/charts
```

Raw rows, merged data and charts are in `results/final/`; the findings table is
`docs/e1-e6-findings.md` and the discussion is `docs/results.md`. Experiments
are chunkable with `--seed-start`; use `--workers=N` on multi-core machines.
