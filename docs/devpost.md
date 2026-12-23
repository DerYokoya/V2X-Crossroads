## Project name

V2X Crossroads

## Track

Smart Transportation

## Elevator pitch

Simulating when connected-vehicle (V2X) tech actually makes an intersection safer and faster, and when it doesn't.

## Inspiration

Connected-vehicle technology (V2X) is often presented as a clear win for safety and traffic flow. Cities face harder questions. How many vehicles need a radio before a junction improves? What happens while only some are connected? What if the network is slow or loses messages? I built a tool to test those questions.

## What it does

V2X Crossroads simulates a signalized four-way intersection. Equipped vehicles, the signal, pedestrians and emergency vehicles exchange messages over a channel with latency, packet loss, range limits and blocked lines of sight.

- **Live 3D view:** compare V2X with a no-V2X baseline side by side, change the adoption rate, follow a car and watch messages being delivered or dropped.
- **Experiments:** six sets test baseline-vs-V2X, adoption, network quality, demand, occlusion and emergency priority. Each compares both arms on identical random seeds and reports 95% confidence intervals.

## Results

At 200 vehicles per hour per approach, over about 1,700 simulated 30-minute runs:

- Delay versus adoption: −0.44 ± 0.52 s at 25% (within noise), −0.76 ± 0.61 s at 50%, −1.05 ± 0.67 s at 75%, −1.88 ± 0.71 s at 100% adoption. The benefit grows with penetration. At 25%, almost nothing changes, which is the situation cities will live in for years.
- At full adoption, pedestrian strikes fell by about half (−13.7 ± 1.8 per run, roughly half the baseline's 29), and PET near-misses fell −10.4 ± 1.7 per run.
- Throughput did not rise, and extreme network latency made delay worse (+2.39 ± 1.56 s at 500 ms latency + 200 ms jitter).
- Emergency signal preemption did not shorten emergency trips, and it increased civilian delay (+8.24 ± 3.97 s versus the adaptive signal without it).

These are results from a simplified simulator, not predictions for a real city.

## How I built it

I used JavaScript, Three.js, Vite and Vitest. The simulation core runs without a browser, so the experiments and the live view share the same engine. It uses fixed 0.05-second steps, the Intelligent Driver Model for car-following, and seeded random streams so that runs can be reproduced. Charts are generated from the raw results, never hand-edited, and a test fails if the in-app results drift from the raw data.

**AI tools:** I used Devin, GitHub Copilot, and Claude while building this project.

## Challenges

My first results showed V2X adding delay. I traced this mainly to how vehicles yielded to pedestrians. I added predictive yielding, moved the yield point outside the crossing and kept queued vehicles from blocking it, then reran the experiments.

The baseline junction also saturates early, which limits how far the demand tests can go. My CPU could not handle more complex networks, and V2X messaging gets much slower to simulate as vehicles are added. The 60 FPS target for the 3D view is still unmeasured, because the check environment had no GPU.

## Accomplishments

I built one engine that drives both a live 3D view and repeatable experiments, and I report the unfavorable results alongside the favorable ones.

## What I learned

A single demo run can be misleading. Paired seeds and confidence intervals give a much stronger basis for a claim, and a surprising result is worth investigating.

## What's next

- Investigate why emergency preemption does not help.
- Calibrate the model against real traffic data.
- Extend it to several connected intersections and add cyclists.

## Limitations

One isolated intersection; simplified driver and vehicle dynamics; a fuel/CO2 proxy rather than an emissions model; a channel abstraction rather than a radio simulation; no calibration against field data. The benefit is conditional: it needs high adoption, fails under extreme latency, and emergency preemption does not help. Results are relative effects under stated assumptions, not predictions for any real city. Full list in the README.

## Built with

JavaScript, Three.js, Vite, Vitest, Node.js, GitHub Pages

## Links

- Live demo: https://deryokoya.github.io/V2X-Crossroads/
- Source code: https://github.com/deryokoya/V2X-Crossroads
- Demo video: https://youtu.be/oQ-pOeGhz5Q

Quick path for judges (60 seconds): open the demo, press **V** for baseline vs V2X side by side, click a car to follow it, then press **R** to see the adoption chart.

## Credits

Designed and built solo by DerYokoya. Built with Three.js, Vite and Vitest (all MIT-licensed open source).
