# Devpost submission draft: V2X Crossroads

> **Status: draft for author review.** Facts below are taken from the repository, `docs/results.md` and the in-app data. Items in [square brackets] need you. Before submitting, check the tone and every claim you are not comfortable defending out loud.

## Project name

V2X Crossroads

## Tagline (one line)

A simulator that asks how much connected-vehicle adoption a junction needs, and reports the answer even when it is "it makes things worse."

## Elevator pitch (about 50 words)

V2X Crossroads is an agent-based simulation of a signalized intersection where cars, pedestrians and ambulances share messages over a lossy radio channel. Every experiment pits V2X against a no-V2X baseline on identical traffic. The surprise: in this model, V2X adds delay at every adoption level. The tool shows why we should test before we assume.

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

I ran about 1,500 simulated 30-minute runs (roughly 745 hours of simulated traffic). The headline is not the one a V2X pitch would lead with:

> **In this simulator, V2X does not reduce delay or raise throughput at any adoption level, demand level or channel quality tested.**

With 100 seeds per arm, delay rises with adoption: +0.85 ± 0.46 s at 25% adoption, up to +2.84 ± 0.90 s at 100% (mean and 95% CI, V2X minus matched baseline). Safety is mixed: post-encroachment-time near-misses fall (−8.0 ± 1.9 per run at 100%), while time-to-collision near-miss counts rise (+192 ± 38). Collisions are too rare to separate. Two results I find most useful precisely because they are counterintuitive: giving the radio *more* coverage (switching occlusion off) made things worse, and emergency-vehicle signal preemption did not shorten emergency trips.

Why does it matter? A tool that can say "no" is worth more to a planner than one that always says "yes." This result does not show that real V2X fails. It shows that the *policy details* (when vehicles brake on a warning, how a signal reacts to reports) can cost more than they save, and it gives a reproducible testbed for finding out which details do. The causes are not yet established, and I say so: candidate explanations are written up as untested hypotheses.

## How I built it

- **Headless core, two consumers.** The simulation (`sim`, `agents`, `v2x`, `policy`, `metrics`) never touches Three.js or the DOM, so the same code runs in Node for the experiments and in the browser for the live view. A single function builds the engine's system list for both, so the demo has no separate "demo physics."
- **Determinism as a design rule.** No `Math.random()` or wall-clock time in the core. Three seeded random streams (demand, driver behavior, network) mean V2X randomness can never change the traffic the baseline sees, so both arms get identical cars. A test checks that the same seed gives the same world-state hash, and that V2X at 0% adoption reproduces the baseline exactly.
- **Models.** IDM car-following, per-driver reaction delay, spatiotemporal gap acceptance at conflict zones, line-of-sight occlusion, and typed BSM/SPaT/PSM/PRM messages with tracked byte sizes. V2X behaviors: collision warning with auto-braking, SPaT speed advisory, adaptive signal timing from V2I reports, emergency preemption, platooning, pedestrian-aware crosswalk yielding.
- **Statistics.** Every figure is a paired per-seed difference (same seed, V2X arm minus baseline arm), mean with a 95% confidence interval, after a 300-second warm-up. Charts are generated from the raw results, never hand-edited.
- **Visual layer.** Three.js with instanced meshes (about 50 draw calls in total however many vehicles are on screen), bloom on accent colors only, radial fog to hide the map edge, link arcs drawn from the real message stream, blob shadows, and a camera rig with orbit, free-look, follow and a cinematic drone mode. The renderer only reads world state; it cannot change the simulation.
- **Stack:** JavaScript (ES modules), Vite, Three.js, Vitest. Over 200 automated tests.

![Architecture](docs/images/01-architecture.png)

## Development process

I worked milestone by milestone from a written plan with acceptance criteria: an engine that moves cars correctly first, a baseline I could sanity-check, then the V2X layer, then experiments, and only then the visuals. Each milestone had to pass its checks before the next began. Two rules in the project's working agreement shaped everything: results are not predetermined, and results must not be tuned to favor V2X. So when the experiments came back with V2X adding delay, the finding went into the write-up as measured. [Edit this paragraph so it reads as you wish, and add anything about your own process, such as design decisions and what you changed course on.]

## Challenges

- **A believable baseline.** My junction's saturation flow came out near 780 vehicles per hour against roughly 2,000 for a real signalized junction, because conflict-zone and gap-acceptance rules are conservative. I documented it rather than adjusting the baseline to favor V2X, and it is the first suspect for the delay result.
- **Not fooling myself.** I cross-checked generated tables against the written results and caught a loader that could silently read a partial 30-seed run instead of the final 100-seed run. It is fixed, and a test now fails if the in-app results drift from the raw data.
- **Cost.** V2X broadcast is O(n²) in vehicles, so dense scenarios get slow; the demand sweep stops at 250 vehicles per hour per approach for that reason.
- **Honest visuals.** The live HUD compares V2X to a shadow baseline on the same seed, but single runs are noisy, so the HUD says "direction only" and points to the confidence-interval charts.

## What I learned

Paired seeds and confidence intervals turn "it looks better in the demo" into something you can defend. A negative result is a legitimate and useful output. And a visualization is most convincing when every number on screen is the simulation's own data, with nothing scripted.

## What's next

- Find out *why* V2X adds delay: ablate each behavior (warnings, advisory, adaptive timing, preemption) one at a time.
- Calibrate the junction against real saturation-flow figures.
- Extend to a corridor of junctions, and add cyclists.
- Replace the channel abstraction with measured DSRC / C-V2X behavior.

## Limitations (stated openly)

One isolated intersection; simplified driver and vehicle dynamics; a fuel/CO2 proxy rather than an emissions model; a channel abstraction rather than a radio simulation; no calibration against field data. Results are relative effects under stated assumptions, not predictions for any real city. Full list in the README.

## Built with

JavaScript, Vite, Three.js, Vitest, Node.js worker threads, GitHub Pages [confirm after M7-05]

## Try it

- Live demo: [URL after M7-05]
- Source code: [GitHub URL]
- Demo video: [YouTube URL after M7-04]
- Quick path for judges (60 seconds): open the demo, press **V** for baseline vs V2X side by side, click a car to follow it, then press **R** to see the adoption chart.

## Credits

Designed and built solo by [your name]. Built with Three.js, Vite and Vitest (all MIT-licensed open source). [CONFIRM AND EDIT: disclose AI assistance in the form the hackathon rules require. The repository was developed with an AI coding assistant (Claude, by Anthropic) working from the written plan and `AGENTS.md`; experiment design, the decision to report results as measured, and final review are the author's.]

## Image gallery (upload order)

See `docs/visuals.md` for files, captions and alt text.
