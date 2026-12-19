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
- `src/render/` — read-only Three.js renderer
- `docs/baseline.md` — measured baseline sanity numbers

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
