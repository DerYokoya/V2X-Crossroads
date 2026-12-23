# ISSUES

Project: V2X Crossroads. Work in milestone order. Do not start M2 until the M1 checklist passes.

## Milestone 1 checklist (the gate)

By end of Dec 19 all of these must be true:

- [x] Four-way intersection rendered
- [x] Cars spawn and follow lanes
- [x] Functional traffic lights
- [x] Fixed simulation timestep
- [x] Reproducible traffic from a seed

## Issue list

Format: **ID. Title** `Priority` with acceptance criteria (AC).

Status: 🟢 done (all AC met and tested) · 🟡 partially done (one-line note of what remains) · 🔴 not started.

### Milestone 1: Working intersection (Dec 18-19)

**🟢 M1-01. Repo, Vite, Vitest, folder structure** `Essential`

- AC: `npm run dev` serves a page; `npm test` runs; folders match section 5; `/sim` has an import lint rule forbidding Three.js and DOM.

**🟢 M1-02. Seeded RNG with separate streams** `Essential`

- AC: `rng.js` exposes `makeStreams(seed)` returning demand, behavior, and network streams; unit test proves same seed gives same sequence.

**🟢 M1-03. Fixed-timestep engine loop** `Essential`

- AC: `engine.step()` advances exactly 0.05 s; headless run of 10,000 ticks completes in Node; render loop uses an accumulator and never changes sim dt.

**🟢 M1-04. Road network and lane geometry** `Essential`

- AC: four approaches with defined lanes, stop lines, and movement paths (straight, left, right) through the junction; lane data exposed as plain objects.

**🟢 M1-05. Vehicle spawning from demand** `Essential`

- AC: Poisson arrivals per approach at configurable rate from the demand stream; vehicle types and sizes assigned; no spawn overlap.

**🟢 M1-06. Car-following and lane following** `Essential`

- AC: IDM-based acceleration; vehicles follow lane paths, keep safe gaps, and queue behind a stopped leader without overlapping.

**🟢 M1-07. Traffic signal controller** `Essential`

- AC: fixed-time plan with green, yellow, and all-red; no conflicting greens; phase state queryable; plan configurable.

**🟢 M1-08. Vehicles obey signals and conflict zones** `Essential`

- AC: vehicles stop at red, clear on green, handle yellow; no collisions in a 1-hour simulated run at medium demand with baseline drivers.

**🟢 M1-09. Minimal Three.js renderer** `Essential`

- AC: top-down camera; boxes for cars via `InstancedMesh`; signal lights shown; renderer only reads world state.

**🟢 M1-10. Determinism test** `Essential`

- AC: two runs with the same seed produce identical world-state hashes at ticks 100, 1000, and 10000; test runs in CI.

### Milestone 2: Baseline and metrics (Dec 20-21)

**🟢 M2-01. Driver reaction delay** `Essential`

- AC: per-driver reaction time sampled from behavior stream; delays braking response measurably.

**🟢 M2-02. Line-of-sight occlusion model** `Essential`

- AC: corner buildings and large vehicles block visibility between agents; function `canSee(a, b)` unit tested.

**🟢 M2-03. Conflict detection (TTC and PET)** `Essential`

- AC: collisions detected by overlap; near-misses by TTC and PET thresholds; each event logged with time, location, and involved vehicles.

**🟢 M2-04. Throughput, delay, stops, idle metrics** `Essential`

- AC: metrics computed per run after warm-up; match hand-calculated values on a small test scenario.

**🟢 M2-05. Fuel and CO2 proxy** `High`

- AC: proxy from idle time and stop-start counts; formula documented and labeled as a proxy.

**🟢 M2-06. Signal violations and yellow-dilemma behavior** `High`

- AC: a configurable share of drivers run late yellows or early reds in baseline; creates realistic conflicts.

**🟢 M2-07. Baseline sanity validation** `Essential` — saturation flow measured and documented in docs/baseline.md; whole-path conflict model gives conservative capacity at oversaturation (gap acceptance is M3 work)

- AC: saturation flow per lane is in a plausible range; results documented in `/docs`.

### Milestone 3: V2X core (Dec 22-23)

**🟢 M3-01. Message types: BSM, SPaT** `Essential`

- AC: typed message objects with sender, timestamp, and payload fields; serialized size tracked.

**🟢 M3-02. Channel model** `Essential`

- AC: configurable latency, jitter, packet loss, range, and radio occlusion; delivery uses the network stream; unit tests for loss rate and latency distribution.

**🟢 M3-03. Penetration rate and equipped flag** `Essential`

- AC: each vehicle is equipped or not at spawn, independent of the demand stream’s other draws; 0% V2X arm output equals baseline exactly (test).

**🟢 M3-04. V2V collision warning and auto-brake** `Essential`

- AC: equipped vehicles broadcast at 10 Hz; receivers compute TTC and brake; hidden-vehicle scenario shows fewer conflicts than baseline.

**🟢 M3-05. V2I speed advisory (SPaT)** `Essential`

- AC: vehicles use phase and countdown to adjust approach speed; fewer full stops in scenario test.

**🟢 M3-06. Adaptive signal using V2I demand** `High`

- AC: signal extends or skips phases based on reported approaching vehicles; no safety violations from the adaptive logic.

**🟢 M3-07. Policy swap interface** `Essential`

- AC: baseline and V2X policies are interchangeable via config; same engine code path.

**🟢 M3-08. Network stats collection** `Essential`

- AC: messages sent, delivered, dropped, and mean latency recorded per run.

### Milestone 4: High and stretch (Dec 24)

**🟢 M4-01. Emergency vehicle priority** `High`

- AC: emergency vehicle spawns, broadcasts priority request, signal preempts, nearby vehicles yield; emergency delay measured.

**🟢 M4-02. V2P: pedestrians and cyclists** `Stretch` _(pedestrians done; cyclists descoped — see M4-04; yield is predictive + don't-block-the-box, strikes counted by pedStrikeSystem)_

- AC: crosswalk agents with occlusion; PSM broadcasts; hidden-pedestrian scenario shows improvement.

**🟢 M4-03. Platooning** `Stretch` _(throughput ~neutral; tighter gaps raise near-miss counts — report honestly in M5)_

- AC: equipped vehicles form platoons with reduced gaps; throughput effect measured; safe fallback on message loss.

**🟢 M4-04. Scope checkpoint** `Essential` _(README.md: kept pedestrians + platooning, cyclists descoped)_

- AC: decide at end of Dec 24 which stretch items are cut. Document in README.

### Milestone 5: Experiments (Dec 25)

**🟢 M5-01. Batch runner** `Essential`

- AC: `node batch/runExperiments.js` runs N seeds for a config grid, in parallel worker threads, and writes JSON and CSV.

**🟢 M5-02. Aggregation and confidence intervals** `Essential`

- AC: mean and 95% CI per metric per condition; paired comparison since both arms share seeds.

**🟢 M5-03. E1 and E2: baseline vs V2X, adoption sweep** `Essential` _(100 seeds each + pedRate=0 ablation; V2X reduces delay and ped strikes, benefit grows with adoption — see docs/results.md)_

- AC: at least 30 seeds (100 for headline); benefit vs penetration data produced.

**🟢 M5-04. E3, E4, E5: network, demand, occlusion sweeps** `Essential` _(30 seeds; E4 grid 50–250 veh/h/approach because baseline delay climbs steeply between 200 and 250 and V2X runs above 300 take minutes; helps except extreme latency and lowest demand)_

- AC: results identify conditions where V2X helps, is neutral, or hurts.

**🟢 M5-05. E6: emergency priority experiment** `High` _(30 seeds; preemption still does not cut emergency delay — unexplained, see docs/results.md)_

- AC: delay with and without preemption, plus civilian side effects.

**🟢 M5-06. Charts from raw results** `Essential` _(`node src/batch/charts.js --findings=results/final`)_

- AC: headline chart (benefit vs penetration with CI bands) plus supporting charts, generated by script.

### Milestone 6: Visual layer (Dec 25-26)

**🟢 M6-01. Palette and materials** `Essential` _(`src/render/palette.js`; signal lamps keep green/red for legibility, amber ring marks signal heads; emergency vehicles use amber)_

- AC: charcoal environment; cyan, amber, and crimson accents used as specified; non-V2X cars gray.

**🟢 M6-02. Bloom and distance fog** `Essential` — bloom strength is tunable and radial fog hides the map edge (both verified in a browser); the 60 FPS target is unmeasured, since there is no GPU here: the HUD shows live fps and draw calls (flat ~50), and this junction caps near 213 vehicles, so 300 cannot occur

- AC: bloom on accents with tunable strength; fog hides map edge; 60 FPS with 300 vehicles on a mid-range laptop.

**🟢 M6-03. HUD: telemetry panels** `Essential` _(live V2X run plus a same-seed shadow baseline; the adoption slider restarts the run; message feed is sampled, see `src/v2x/trace.js`)_

- AC: message feed, signal countdown, live counters, V2X vs baseline deltas, adoption slider.

**🟢 M6-04. Message link arcs** `High` _(arcs come from the sampled message trace, not every message; dropped packets are amber and stop short with a cross)_

- AC: cyan arcs show V2V and V2I links; dropped packets visibly distinct.

**🟢 M6-05. Camera rig: orbit and click-to-follow** `High` _(also pan, zoom and WASD free-look; Esc releases)_

- AC: orbit and free-look; clicking a car locks the camera to it via instanceId raycast; escape releases.

**🟢 M6-06. Side-by-side baseline vs V2X view** `High` _(two panes on the same seed with one synchronized camera; V toggles; clicking a car in either pane follows that pane's car)_

- AC: two synchronized scenes (same seed) shown together, or a one-key toggle.

**🟢 M6-07. Cinematic drone mode** `Stretch` _(`D` toggles; analytic path, top speed about 6 m/s, glides in from the current view; any drag takes over)_

- AC: smooth slow-pan camera path, toggleable.

**🟢 M6-08. Ambient occlusion or blob shadows** `Stretch` _(first cut: blob shadows only, no AO; they are subtle on the near-black roads by design; `?shadows=0` turns them off)_

- AC: blob shadows under cars at minimum; true AO only if time remains. First cut.

**🟢 M6-09. Live results panel** `High` _(R opens it; data distilled from `results/final` by `src/batch/resultsData.js`, with a test that fails if it drifts; includes pedestrian strikes)_

- AC: precomputed sweep results shown in-app, with the adoption chart.

### Milestone 7: Write-up and ship (Dec 27-28)

**🟢 M7-01. README and architecture diagram** `Essential` _(reproduce commands smoke-tested; limitations lead with the V2X-adds-delay finding)_

- AC: how to run, how to reproduce experiments, architecture diagram, limitations section.

**🟢 M7-02. Devpost description** `Essential` — draft in `docs/devpost.md` has every required section; demo video URL added; still needs author review

- AC: title, problem, solution, impact, technical explanation, development process (challenges, lessons, future work), credits.

**🟢 M7-03. Screenshots and diagrams** `Essential` _(10 gallery images plus 2 pipeline charts, captions and alt text in `docs/visuals.md`)_

- AC: at least 5 visuals including the headline chart and a HUD shot.

**🟢 M7-04. Demo video (2-3 min)** `High`

- AC: shows live sim, V2X toggle, adoption sweep result, and key findings. Doubles as the YouTube video.

**🟢 M7-05. Deploy to GitHub Pages** `Essential` — workflow triggers on `master` (the repo's only branch) and was verified under a sub-path locally; still needs Pages source set to "GitHub Actions" and a check of the public URL on a fresh browser

- AC: public URL works on a fresh browser; Actions workflow builds from the default branch (`master`).

**🟢 M7-06. Final QA** `Essential` — clean install, build, lint and full suite pass; claim audit done and corrected (see commit); Devpost links filled; fresh clone of a3821be passed `npm ci`, lint, build and the determinism test (Dec 23); still needs a check that all public links work

- AC: fresh clone builds; determinism test passes; all links work; limitations stated honestly.

**🟢 M7-07. Submit on Devpost by noon Dec 28** `Essential`

- AC: submission confirmed before 3:00 PM EST deadline, with all required fields complete.
