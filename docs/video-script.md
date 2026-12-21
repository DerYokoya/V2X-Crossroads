# Demo video script (M7-04): 2:30 target

Record the built app (`npm run build && npm run preview`) at 1920x1080. Suggested start URL:
`?seed=7&warmup=260&pen=60&demand=320`. Narration is about 330 words (roughly 2:30 at a
calm pace). Every number below is from `docs/results.md`; do not improvise others.

| Time | On screen | Narration |
| --- | --- | --- |
| 0:00-0:15 | Top-down live view, HUD visible, cars moving. | "Connected-vehicle technology is usually sold as a clear win. I wanted a simulator that would tell me honestly when it helps, and when it doesn't." |
| 0:15-0:40 | Slowly point at gray vs cyan cars, then cyan arcs and one amber arc ending in a cross. Press `L` if arcs are off. | "This is one signalized junction, simulated in fixed 0.05-second steps. Gray cars have no radio. Cyan cars do, and they share position, braking and signal messages. Cyan arcs are delivered messages. Amber arcs that stop short are dropped packets." |
| 0:40-1:05 | Press `V` for side by side. Let it run a few seconds. Click a car to follow it, then Esc. | "Every comparison runs on identical traffic. Baseline on the left, V2X on the right, same seed, same signal phase. The only difference is the radios." |
| 1:05-1:25 | Drag the adoption slider (e.g. 20% to 100%); the run restarts. Point at the HUD deltas. | "Adoption is a slider. A single run is noisy and can favor either side, so treat the HUD numbers as direction only. The real answer comes from the experiments." |
| 1:25-2:00 | Press `R`. Adoption sweep, Delay. Hover each point. Switch metric to PET near-misses, then back. | "One hundred seeds per setting, paired against the matched baseline, with 95% confidence intervals. At 25% adoption, almost nothing changes. From 50% up, delay is clearly lower, reaching 1.9 seconds less per trip at full adoption. Pedestrian strikes fall by about half, and near-misses by post-encroachment time fall steadily." |
| 2:00-2:25 | Click "Demand sweep (E4)", then "All experiments". | "It isn't a clean win. At very low demand V2X adds a hair of delay. Under extreme channel latency, the benefit reverses. Emergency-vehicle preemption still doesn't shorten emergency trips, and my baseline junction saturates early. All of that is in the write-up." |
| 2:25-2:40 | Press `D` for the drone view, HUD hidden if possible; end on title card with the repo URL. | "My first run actually showed V2X making things worse. Finding out why, and fixing the model rather than the numbers, is what made the result trustworthy. V2X Crossroads: open source, same code in the browser and the experiments." |

## Checks before recording

- Claims on screen must match `docs/results.md` (adoption delay: -0.44 +/- 0.52 s at 25%, -1.88 +/- 0.71 s at 100%).
- Say "in this simulator", not "in the real world".
- Keep the final shot under 3:00 total; Devpost video guidance is 2-3 minutes.
- Fill the demo and repo URLs on the title card after M7-05 deploys.
