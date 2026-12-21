# Devpost submission draft: V2X Crossroads

> **Status: draft for author review.** Facts below are taken from the repository, `docs/results.md` and the in-app data. Items in [square brackets] need you. Before submitting, check the tone and every claim you are not comfortable defending out loud.

## Project name

V2X Crossroads

## Tagline (one line)

A simulator that measures how much connected-vehicle adoption a junction needs — and reports the answer honestly, including the parts that don't work.

## Elevator pitch (about 50 words)

V2X Crossroads is an agent-based simulation of a signalized intersection where cars, pedestrians and ambulances share messages over a lossy radio channel. Every experiment pits V2X against a no-V2X baseline on identical traffic. The finding: at full adoption, V2X cuts delay by about two seconds per trip and pedestrian strikes by about half — but only once enough vehicles carry a radio, and not at all under extreme channel latency or for emergency preemption.

## Track

Smart Transportation. [Optional: say whether you also want to be considered for Urban Resilience (emergency-vehicle priority). Decide before submitting.]

## Inspiration: the problem

Connected-vehicle technology (V2X: vehicle-to-vehicle, vehicle-to-infrastructure, vehicle-to-pedestrian) is usually pitched as a clear win for safety and traffic flow. But the questions a city actually has to answer are harder than "does it work?":

- How many vehicles need a radio before the junction gets any better?
- What happens while only some vehicles are connected, which is the situation for years?
- What if the radio is slow, lossy, or short-ranged?
- When does it help, and when does it quietly make things worse?

Field trials are slow and expensive, and most simulators are built to demonstrate a benefit. I wanted a tool built to find out.

## What it does

V2X Crossroads simulates one four-way signalized intersection in fixed 0.05-second steps. Vehicles follow lanes, obey signals, and make human-like mistakes (reaction delay, a few yellow- and red-light violators). Equipped vehicles broadcast their position and braking state ten times a second, the signal broadcasts its phase and timing, pedestrians broadcast their position, and emergency vehicles request priority. Messages cross a configurable channel with latency, jitter, packet loss, range limits and radio occlusion by buildings and trucks.

Two ways to use it:

- **A live 3D view in the browser.** Gray cars have no radio; cyan cars do. Cyan arcs are delivered messages; amber arcs that stop short with a cross are dropped packets. A heads-up display shows the signal countdown, the message feed, and live V2X-versus-baseline deltas. Drag the adoption slider, click a car to ride along, split the screen into baseline and V2X on the same seed, or press R for the experiment results.
- **A headless experiment runner.** Six experiments sweep adoption, network quality, demand, radio occlusion and emergency priority, then report paired differences with 95% confidence intervals.

## The finding (impact)

I ran about 1,700 simulated 30-minute runs (roughly 850 hours of simulated traffic). The headline:

> **In this simulator, V2X reduces delay and pedestrian strikes once adoption is high enough — and the benefit grows with penetration.**

With 100 seeds per arm, delay falls monotonically with adoption: −0.44 ± 0.52 s at 25% (within noise), −0.76 ± 0.61 s at 50%, −1.05 ± 0.67 s at 75%, −1.88 ± 0.71 s at 100%. Pedestrian strikes fall about 14 per 30-minute run at full penetration (−13.7 ± 1.8, roughly half the baseline's 29), and a no-pedestrian ablation shows the vehicle-V2X effect is real on its own (−2.53 ± 0.62 s). Safety improves: PET near-misses fall −10.4 ± 1.7 per run at 100%. The honest caveats: throughput does not rise, extreme channel latency reverses the delay benefit (+2.39 ± 1.56 s at 500 ms + 200 ms jitter), 30% packet loss shrinks the pedestrian benefit (−7.7 ± 2.7 instead of −13.2 ± 2.8 strikes per run), and emergency-vehicle signal preemption still does not shorten emergency trips while clearly raising civilian delay (+8.24 ± 3.97 s versus the adaptive signal without it).

The most useful result for me is the adoption curve itself: at 25% penetration almost nothing changes, which is the situation cities will actually live in for years. A tool that can show *where* the threshold is, and *which* conditions break the benefit, is worth more to a planner than one that always says "yes."

## How I built it

- **Headless core, two consumers.** The simulation (`sim`, `agents`, `v2x`, `policy`, `metrics`) never touches Three.js or the DOM, so the same code runs in Node for the experiments and in the browser for the live view. A single function builds the engine's system list for both, so the demo has no separate "demo physics."
- **Determinism as a design rule.** No `Math.random()` or wall-clock time in the core. Three seeded random streams (demand, driver behavior, network) mean V2X randomness can never change the traffic the baseline sees, so both arms get identical cars. A test checks that the same seed gives the same world-state hash, and that V2X at 0% adoption reproduces the baseline exactly.
- **Models.** IDM car-following, per-driver reaction delay, spatiotemporal gap acceptance at conflict zones, line-of-sight occlusion, and typed BSM/SPaT/PSM/PRM messages with tracked byte sizes. V2X behaviors: collision warning with auto-braking, SPaT speed advisory, adaptive signal timing from V2I reports, emergency preemption, platooning, and V2P crosswalk yielding — predictive (vehicles estimate the pedestrian's crossing window from consecutive PSM fixes) plus don't-block-the-box queue placement from SPaT map data.
- **Statistics.** Every figure is a paired per-seed difference (same seed, V2X arm minus baseline arm), mean with a 95% confidence interval, after a 300-second warm-up. Charts are generated from the raw results, never hand-edited.
- **Visual layer.** Three.js with instanced meshes (under 60 draw calls in total, flat however many vehicles are on screen), bloom on accent colors only, radial fog to hide the map edge, link arcs drawn from the real message stream, blob shadows, and a camera rig with orbit, free-look, follow and a cinematic drone mode. The renderer only reads world state; it cannot change the simulation.
- **Stack:** JavaScript (ES modules), Vite, Three.js, Vitest. Over 200 automated tests.

![Architecture](images/01-architecture.png)

## Development process

I worked milestone by milestone from a written plan with acceptance criteria: an engine that moves cars correctly first, a baseline I could sanity-check, then the V2X layer, then experiments, and only then the visuals. Each milestone had to pass its checks before the next began. Two rules in the project's working agreement shaped everything: results are not predetermined, and results must not be tuned to favor V2X.

The first experiment run came back with V2X *adding* delay at every setting — the opposite of the pitch. Instead of writing around it, I dug into where the delay came from and found it was almost entirely the pedestrian-yield policy (baseline vehicles have no pedestrian perception at all, so every yield was pure cost, and most strikes came from vehicles queued at the stop line blocking the crosswalk). Fixing the yield to be predictive, moving the yield point out of the crossing, and adding don't-block-the-box queue placement flipped the result honestly — and the new pedestrian-strike metric showed *why* it mattered. [Edit this paragraph so it reads as you wish.]

## Challenges

- **A believable baseline.** My junction saturates early because conflict-zone and gap-acceptance rules are conservative: baseline delay doubles between 200 and 250 vehicles per hour per approach, and under extreme overload throughput collapses to about 680 veh/h. I documented it rather than adjusting the baseline, and it caps how far the demand sweep can go (E4 stops at 250 veh/h per approach).
- **A wrong first result.** The initial experiments showed V2X adding delay everywhere. Chasing that down — rather than shipping the convenient story — is what produced the pedestrian-strike metric and the predictive yield. The honest write-up only exists because the bad result was taken seriously.
- **Not fooling myself.** I cross-checked generated tables against the written results and caught a loader that could silently read a partial 30-seed run instead of the final 100-seed run. It is fixed, and a test now fails if the in-app results drift from the raw data.
- **Cost.** V2X broadcast is O(n²) in vehicles, so dense scenarios get slow; the demand sweep stops at 250 vehicles per hour per approach for that reason.
- **Honest visuals.** The live HUD compares V2X to a shadow baseline on the same seed, but single runs are noisy, so the HUD says "direction only" and points to the confidence-interval charts.

## What I learned

Paired seeds and confidence intervals turn "it looks better in the demo" into something you can defend. The most valuable debugging skill this project exercised was refusing to explain away a result I didn't like — the fix that flipped the headline was a better *model*, not better *numbers*. And a visualization is most convincing when every number on screen is the simulation's own data, with nothing scripted.

## What's next

- Explain why emergency preemption still doesn't shorten emergency trips, and fix or justify it.
- Calibrate the junction against real saturation-flow figures and extend the demand sweep past saturation.
- Extend to a corridor of junctions, and add cyclists.
- Replace the channel abstraction with measured DSRC / C-V2X behavior.

## Limitations (stated openly)

One isolated intersection; simplified driver and vehicle dynamics; a fuel/CO2 proxy rather than an emissions model; a channel abstraction rather than a radio simulation; no calibration against field data. The benefit is conditional: it needs high adoption, fails under extreme latency, and emergency preemption does not help. Results are relative effects under stated assumptions, not predictions for any real city. Full list in the README.

## Built with

JavaScript, Vite, Three.js, Vitest, Node.js worker threads, GitHub Pages [confirm after M7-05]

## Try it

- Live demo: https://deryokoya.github.io/V2X-Crossroads/
- Source code: https://github.com/deryokoya/V2X-Crossroads
- Demo video: [YouTube URL after M7-04]
- Quick path for judges (60 seconds): open the demo, press **V** for baseline vs V2X side by side, click a car to follow it, then press **R** to see the adoption chart.

## Credits

Designed and built solo by [your name]. Built with Three.js, Vite and Vitest (all MIT-licensed open source). [CONFIRM AND EDIT: disclose AI assistance in the form the hackathon rules require. The repository was developed with an AI coding assistant (Claude, by Anthropic) working from the written plan and `AGENTS.md`; experiment design, the decision to report results as measured, and final review are the author's.]

## Image gallery (upload order)

See `docs/visuals.md` for files, captions and alt text.
