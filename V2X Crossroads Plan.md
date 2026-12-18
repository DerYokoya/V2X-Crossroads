# V2X Intersection: Project Document and Issue List

*Vehicle-to-Everything network simulator for the UrbanForge Hackathon. Solo build. Deadline: Dec 28, 2026, 3:00 PM EST. Internal submit target: Dec 28, noon.*

## 1. Goal

Build an agent-based simulation of a signalized four-way intersection where connected vehicles share real-time data (V2V, V2I, V2P), and compare it against a non-V2X baseline on safety, efficiency, and sustainability.

The core research question is not “does V2X work?” but **“how much V2X adoption is needed before the benefits become meaningful, and under what network and traffic conditions does it help or hurt?”**

**Target headline result:** “At X% adoption, conflicts fall by Y% and throughput rises by Z%, with confidence intervals across N seeds,” plus an honest account of conditions where V2X gives no benefit or makes things worse.

**Track fit:** Smart Transportation (primary), AI & Automation, Urban Resilience (secondary).

## 2. Non-negotiable rules

1. **Engine first.** Vehicles moving, following lanes, obeying signals, avoiding collisions. No pretty visuals before this works.
2. **Headless engine.** `/sim`, `/agents`, `/v2x`, `/policy`, `/metrics` never import Three.js or touch the DOM. They run in Node.
3. **Results are not predetermined.** V2X may lose some metrics. We report whatever comes out.
4. **Same traffic for both arms.** Identical seed produces identical demand for baseline and V2X runs.
5. **Milestone 1 gate.** Nothing else starts until the Milestone 1 checklist passes.
6. **No Grill Me sessions** unless there is a real problem or a technical review is wanted.

## 3. Scope and priorities

| Feature | Priority |
| --- | --- |
| V2I: signal phase and timing (SPaT) | Essential |
| V2V: collision warnings (BSM) | Essential |
| Network latency, packet loss, range | Essential |
| Adoption-rate sweep (0-100%) | Essential |
| Emergency vehicle priority | High |
| V2P (pedestrians and cyclists) | Stretch |
| Platooning | Stretch |

**Cut order if time slips:** ambient occlusion, then cinematic drone mode, then platooning, then V2P. Visuals never take priority over experiments.

## 4. Tech stack

- **Language:** JavaScript, ES modules.
- **Bundler:** Vite (deploys to GitHub Pages via a GitHub Actions workflow).
- **Rendering:** Three.js with `InstancedMesh` for vehicles, plus postprocessing (bloom). Fog is built in.
- **HUD and controls:** plain DOM with a small chart library (uPlot or Chart.js). No React.
- **Batch runner:** Node, no rendering imports. Outputs JSON and CSV.
- **Tests:** Vitest for determinism and engine invariants.
- **Rejected:** Unity (no instant URL access for judges, awkward headless batch runs) and React (overhead without benefit for a few panels).

## 5. Architecture

```
/src
  /sim       engine.js (fixed timestep), rng.js (seeded), world.js, config.js
  /agents    vehicle.js, pedestrian.js, signal.js
  /v2x       messages.js (BSM / SPaT / PSM), channel.js (latency, loss, range, occlusion)
  /policy    baseline.js, v2x.js (swappable decision logic)
  /metrics   conflicts.js, throughput.js, emissions.js
  /render    scene.js, vehicles.js, cameraRig.js, postfx.js   (read-only consumer of world state)
  /ui        hud.js, charts.js, controls.js
  /batch     runExperiments.js (N seeds, sweeps, JSON/CSV out)
/docs        writeup, diagrams, screenshots
/results     raw and aggregated experiment output
```

**Key design decisions**

- **Fixed timestep:** 0.05 s (20 Hz physics). V2X broadcasts at 10 Hz (every second tick).
- **Determinism:** one seeded PRNG (e.g. mulberry32) passed explicitly. No `Math.random()` and no wall-clock time inside `/sim`. Iteration order is stable.
- **Separate RNG streams:** demand (spawning), driver behavior, and network loss each use their own stream derived from the seed, so changing V2X settings does not change the traffic.
- **Car following:** Intelligent Driver Model (IDM) or Krauss-style model per lane.
- **Intersection conflicts:** reserved conflict zones per movement (straight, left, right), with signal phases controlling access.
- **Policy interface:** each vehicle asks its policy for `desiredAcceleration(world view)`. Baseline sees only line-of-sight. V2X policy also sees received messages.

## 6. Simulation model

**Intersection:** one four-way signalized junction, one or two lanes per approach, with left-turn movements.

**Baseline arm**

- Fixed-time signal plan.
- Drivers with reaction delay (about 0.8-1.5 s, sampled per driver).
- Line-of-sight occlusion: buildings at corners and large vehicles block the view.
- Yellow-light dilemma behavior (some drivers run it).

**V2X arm**

- **V2I:** signal broadcasts phase and time-to-change. Vehicles use it for speed advisory (green-wave approach), and the signal adapts to detected demand.
- **V2V:** equipped vehicles broadcast position, speed, acceleration, and braking state at 10 Hz. Receivers compute time-to-collision and issue warnings or auto-brake.
- **V2P (stretch):** pedestrians and cyclists broadcast position, so crossings hidden by occlusion become visible.
- **Emergency vehicle (high):** broadcasts priority request. Signal preempts, and nearby vehicles yield.
- **Platooning (stretch):** equipped vehicles on the same approach form short-gap platoons.

**Network channel:** configurable latency (ms), packet loss (%), communication range (m), and occlusion effect on radio. Defaults chosen from published C-V2X and DSRC ranges, and documented.

**Mixed traffic:** each vehicle is flagged equipped or not at spawn, based on the penetration rate. Non-equipped vehicles never send or receive.

## 7. Metrics

**Safety:** collisions; near-misses (time-to-collision below 1.5 s, or post-encroachment time below a threshold, both documented); hard-braking events.

**Efficiency:** throughput (vehicles/hour), average delay per vehicle, stops per vehicle, queue length, idle time.

**Sustainability:** simple fuel and CO2 proxy from idle time and stop-start events. Clearly labeled as a proxy, not a validated emissions model.

**Network (V2X arm):** messages sent, delivered, dropped, mean latency.

**Rigor:** every reported number is a mean with a 95% confidence interval across at least 30 seeds (target 100 for headline charts). Include a warm-up period excluded from statistics.

## 8. Experiment design

| Experiment | Variables | Output |
| --- | --- | --- |
| E1: Baseline vs V2X | 100% vs 0% penetration, medium demand | Headline comparison table |
| E2: Adoption sweep | Penetration 0, 10, 20, ... 100% | Benefit vs penetration curves (**headline chart**) |
| E3: Network sensitivity | Latency 20-500 ms, loss 0-50%, range | Where V2X stops helping |
| E4: Demand sweep | Low, medium, high, near-saturation | Benefit vs traffic density |
| E5: Occlusion stress | Dense blockers vs open view | Where V2X helps most |
| E6: Emergency priority | With and without preemption | Emergency delay, effect on civilian traffic |

All sweeps run headless in Node and write raw results to `/results`. Charts are generated from those files, never hand-edited.

**Validity checks:** 0% penetration V2X arm must equal baseline exactly. Same seed must give identical output. Spot-check behavior against known traffic-flow results (saturation flow of roughly 1800-1900 veh/h/lane).

## 9. Visual design

- **Palette:** 90% dark matte charcoal environment. **Cyan** = V2X-enabled vehicles and message links. **Amber** = signals and warnings. **Crimson** = near-misses and collisions. Non-V2X cars stay dull gray, so mixed adoption is visible at a glance.
- **Bloom** on accent colors. **Distance fog** to hide the map edge.
- **Camera:** top-down default, orbit and free-look, click any car (raycast `instanceId`) to lock on, slow cinematic drone pan last.
- **Network visualization:** cyan arcs between communicating vehicles and the signal.
- **HUD (real data only):** V2X message feed with latency and drops, signal phase and countdown, live conflict and throughput counters, V2X vs baseline deltas, adoption slider.
- **Ambient occlusion:** stretch. Fake blob shadows instead.

## 10. Schedule

| Dates | Milestone | Content |
| --- | --- | --- |
| Dec 18-19 | **M1: Working intersection** | Engine, seeded RNG, lanes, spawning, signals, fixed timestep, plain Three.js boxes, top-down camera |
| Dec 20-21 | **M2: Baseline + metrics** | Occlusion, reaction delay, conflict detection, throughput, delay, tests |
| Dec 22-23 | **M3: V2X core** | Channel model, BSM, SPaT, V2V warnings, V2I advisory, penetration flag |
| Dec 24 | **M4: High and stretch** | Emergency priority, then V2P, then platooning (cut as needed) |
| Dec 25 | **M5: Experiments** | Batch runner, E1-E6, aggregation, charts |
| Dec 25-26 | **M6: Visual layer** | Palette, bloom, fog, HUD, click-to-follow, drone mode |
| Dec 27 | **M7: Write-up** | README, Devpost text, diagrams, screenshots, video |
| Dec 28 | **Ship** | Final checks, **submit by noon** |

Dec 25-26 overlap on purpose: experiments run in the background while the visuals get built.

## 11. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Intersection dynamics take longer than planned | M1 gate. Simplify to one lane per approach first, add lanes after. |
| Non-determinism creeps in | Determinism test in CI from day one. Separate RNG streams. |
| V2X shows no benefit | Valid finding. Report honestly, explore network and demand conditions. |
| 3D layer late or buggy | Engine is headless. Results ship regardless. 2D fallback view. |
| Batch runs too slow | Profile early. Fixed timestep, typed arrays, run seeds in worker threads. |
| Scope overrun | Follow the cut order. Never cut Essential items. |
| Eligibility | Solo student entry. Confirm student status requirements in the full rules before submitting. |
| Late submission | Internal deadline is noon Dec 28. Draft Devpost entry by Dec 27. |

## 12. Milestone 1 checklist (the gate)

By end of Dec 19 all of these must be true:

- [ ] Four-way intersection rendered
- [ ] Cars spawn and follow lanes
- [ ] Functional traffic lights
- [ ] Fixed simulation timestep
- [ ] Reproducible traffic from a seed

## 13. Issue list

Format: **ID. Title** `Priority` with acceptance criteria (AC).

### Milestone 1: Working intersection (Dec 18-19)

**M1-01. Repo, Vite, Vitest, folder structure** `Essential`

- AC: `npm run dev` serves a page; `npm test` runs; folders match section 5; `/sim` has an import lint rule forbidding Three.js and DOM.

**M1-02. Seeded RNG with separate streams** `Essential`

- AC: `rng.js` exposes `makeStreams(seed)` returning demand, behavior, and network streams; unit test proves same seed gives same sequence.

**M1-03. Fixed-timestep engine loop** `Essential`

- AC: `engine.step()` advances exactly 0.05 s; headless run of 10,000 ticks completes in Node; render loop uses an accumulator and never changes sim dt.

**M1-04. Road network and lane geometry** `Essential`

- AC: four approaches with defined lanes, stop lines, and movement paths (straight, left, right) through the junction; lane data exposed as plain objects.

**M1-05. Vehicle spawning from demand** `Essential`

- AC: Poisson arrivals per approach at configurable rate from the demand stream; vehicle types and sizes assigned; no spawn overlap.

**M1-06. Car-following and lane following** `Essential`

- AC: IDM-based acceleration; vehicles follow lane paths, keep safe gaps, and queue behind a stopped leader without overlapping.

**M1-07. Traffic signal controller** `Essential`

- AC: fixed-time plan with green, yellow, and all-red; no conflicting greens; phase state queryable; plan configurable.

**M1-08. Vehicles obey signals and conflict zones** `Essential`

- AC: vehicles stop at red, clear on green, handle yellow; no collisions in a 1-hour simulated run at medium demand with baseline drivers.

**M1-09. Minimal Three.js renderer** `Essential`

- AC: top-down camera; boxes for cars via `InstancedMesh`; signal lights shown; renderer only reads world state.

**M1-10. Determinism test** `Essential`

- AC: two runs with the same seed produce identical world-state hashes at ticks 100, 1000, and 10000; test runs in CI.

### Milestone 2: Baseline and metrics (Dec 20-21)

**M2-01. Driver reaction delay** `Essential`

- AC: per-driver reaction time sampled from behavior stream; delays braking response measurably.

**M2-02. Line-of-sight occlusion model** `Essential`

- AC: corner buildings and large vehicles block visibility between agents; function `canSee(a, b)` unit tested.

**M2-03. Conflict detection (TTC and PET)** `Essential`

- AC: collisions detected by overlap; near-misses by TTC and PET thresholds; each event logged with time, location, and involved vehicles.

**M2-04. Throughput, delay, stops, idle metrics** `Essential`

- AC: metrics computed per run after warm-up; match hand-calculated values on a small test scenario.

**M2-05. Fuel and CO2 proxy** `High`

- AC: proxy from idle time and stop-start counts; formula documented and labeled as a proxy.

**M2-06. Signal violations and yellow-dilemma behavior** `High`

- AC: a configurable share of drivers run late yellows or early reds in baseline; creates realistic conflicts.

**M2-07. Baseline sanity validation** `Essential`

- AC: saturation flow per lane is in a plausible range; results documented in `/docs`.

### Milestone 3: V2X core (Dec 22-23)

**M3-01. Message types: BSM, SPaT** `Essential`

- AC: typed message objects with sender, timestamp, and payload fields; serialized size tracked.

**M3-02. Channel model** `Essential`

- AC: configurable latency, jitter, packet loss, range, and radio occlusion; delivery uses the network stream; unit tests for loss rate and latency distribution.

**M3-03. Penetration rate and equipped flag** `Essential`

- AC: each vehicle is equipped or not at spawn, independent of the demand stream’s other draws; 0% V2X arm output equals baseline exactly (test).

**M3-04. V2V collision warning and auto-brake** `Essential`

- AC: equipped vehicles broadcast at 10 Hz; receivers compute TTC and brake; hidden-vehicle scenario shows fewer conflicts than baseline.

**M3-05. V2I speed advisory (SPaT)** `Essential`

- AC: vehicles use phase and countdown to adjust approach speed; fewer full stops in scenario test.

**M3-06. Adaptive signal using V2I demand** `High`

- AC: signal extends or skips phases based on reported approaching vehicles; no safety violations from the adaptive logic.

**M3-07. Policy swap interface** `Essential`

- AC: baseline and V2X policies are interchangeable via config; same engine code path.

**M3-08. Network stats collection** `Essential`

- AC: messages sent, delivered, dropped, and mean latency recorded per run.

### Milestone 4: High and stretch (Dec 24)

**M4-01. Emergency vehicle priority** `High`

- AC: emergency vehicle spawns, broadcasts priority request, signal preempts, nearby vehicles yield; emergency delay measured.

**M4-02. V2P: pedestrians and cyclists** `Stretch`

- AC: crosswalk agents with occlusion; PSM broadcasts; hidden-pedestrian scenario shows improvement.

**M4-03. Platooning** `Stretch`

- AC: equipped vehicles form platoons with reduced gaps; throughput effect measured; safe fallback on message loss.

**M4-04. Scope checkpoint** `Essential`

- AC: decide at end of Dec 24 which stretch items are cut. Document in README.

### Milestone 5: Experiments (Dec 25)

**M5-01. Batch runner** `Essential`

- AC: `node batch/runExperiments.js` runs N seeds for a config grid, in parallel worker threads, and writes JSON and CSV.

**M5-02. Aggregation and confidence intervals** `Essential`

- AC: mean and 95% CI per metric per condition; paired comparison since both arms share seeds.

**M5-03. E1 and E2: baseline vs V2X, adoption sweep** `Essential`

- AC: at least 30 seeds (100 for headline); benefit vs penetration data produced.

**M5-04. E3, E4, E5: network, demand, occlusion sweeps** `Essential`

- AC: results identify conditions where V2X helps, is neutral, or hurts.

**M5-05. E6: emergency priority experiment** `High`

- AC: delay with and without preemption, plus civilian side effects.

**M5-06. Charts from raw results** `Essential`

- AC: headline chart (benefit vs penetration with CI bands) plus supporting charts, generated by script.

### Milestone 6: Visual layer (Dec 25-26)

**M6-01. Palette and materials** `Essential`

- AC: charcoal environment; cyan, amber, and crimson accents used as specified; non-V2X cars gray.

**M6-02. Bloom and distance fog** `Essential`

- AC: bloom on accents with tunable strength; fog hides map edge; 60 FPS with 300 vehicles on a mid-range laptop.

**M6-03. HUD: telemetry panels** `Essential`

- AC: message feed, signal countdown, live counters, V2X vs baseline deltas, adoption slider.

**M6-04. Message link arcs** `High`

- AC: cyan arcs show V2V and V2I links; dropped packets visibly distinct.

**M6-05. Camera rig: orbit and click-to-follow** `High`

- AC: orbit and free-look; clicking a car locks the camera to it via instanceId raycast; escape releases.

**M6-06. Side-by-side baseline vs V2X view** `High`

- AC: two synchronized scenes (same seed) shown together, or a one-key toggle.

**M6-07. Cinematic drone mode** `Stretch`

- AC: smooth slow-pan camera path, toggleable.

**M6-08. Ambient occlusion or blob shadows** `Stretch`

- AC: blob shadows under cars at minimum; true AO only if time remains. First cut.

**M6-09. Live results panel** `High`

- AC: precomputed sweep results shown in-app, with the adoption chart.

### Milestone 7: Write-up and ship (Dec 27-28)

**M7-01. README and architecture diagram** `Essential`

- AC: how to run, how to reproduce experiments, architecture diagram, limitations section.

**M7-02. Devpost description** `Essential`

- AC: title, problem, solution, impact, technical explanation, development process (challenges, lessons, future work), credits.

**M7-03. Screenshots and diagrams** `Essential`

- AC: at least 5 visuals including the headline chart and a HUD shot.

**M7-04. Demo video (2-3 min)** `High`

- AC: shows live sim, V2X toggle, adoption sweep result, and key findings. Doubles as the YouTube video.

**M7-05. Deploy to GitHub Pages** `Essential`

- AC: public URL works on a fresh browser; Actions workflow builds from main.

**M7-06. Final QA** `Essential`

- AC: fresh clone builds; determinism test passes; all links work; limitations stated honestly.

**M7-07. Submit on Devpost by noon Dec 28** `Essential`

- AC: submission confirmed before 3:00 PM EST deadline, with all required fields complete.

## 14. Definition of done

- Live demo runs from a public URL.
- Reproducible experiments with committed raw results.
- Headline chart with confidence intervals.
- Honest write-up that includes where V2X did not help.
- Devpost submitted before the deadline.

## 15. Known limitations to state openly

- Single intersection, not a network.
- Simplified vehicle dynamics and driver models.
- Fuel and CO2 numbers are proxies.
- Channel model is a simplified abstraction of DSRC and C-V2X, not a radio-level simulation.
- Results show relative effects under stated assumptions, not predictions for any real city.
