# Visuals (M7-03)

All screenshots were regenerated on Dec 21 from the final build with the real simulation (seed 7, 60% adoption, 260 s into the run unless noted). The results panels (06–09, 13) and pipeline charts (11–12) use the final `results/final` data. The HUD counters in 02–05 are single-run numbers and can favor either arm; the HUD labels them "direction only". Nothing is mocked up or edited. Files are in `docs/images/`.

**Devpost gallery order (recommended).** Devpost accepts JPG, PNG and GIF (not SVG), so every item below is a PNG. Lead with 02 or 04, show the honest chart early, and end with the architecture.

| # | File | Size | Caption | Alt text |
| --- | --- | --- | --- | --- |
| 1 | `02-hud-top-down.png` | 1600×900 | **The live view.** Gray cars have no V2X radio, cyan cars do. Cyan arcs are delivered messages; amber arcs ending in a cross are dropped packets. The HUD shows the signal countdown, live counters, the V2X message feed and V2X-versus-baseline deltas. The counters are one run and noisy (in this one V2X has 5 pedestrian strikes to the baseline's 3); the 100-seed experiments in the results panels carry the claims. | Top-down view of a four-way junction at night with glowing cyan and gray cars, cyan and amber message arcs, and a heads-up display of counters and a message feed. |
| 2 | `04-link-arcs-orbit.png` | 1600×900 | **Orbit camera.** The same junction in 3D: corner buildings that block the radio, amber signal heads, crimson cars flagged in near-misses, and messages arcing between cars. HUD counters are single-run snapshots, not results. | Tilted 3D view of the junction with arcs of light between vehicles and dark corner buildings. |
| 3 | `03-split-baseline-vs-v2x.png` | 1600×900 | **Same traffic, two worlds.** Baseline on the left, V2X on the right, same seed and signal phase, one synchronized camera. HUD counters are single-run snapshots, not results. | Two side-by-side views of the same junction; the left shows only gray cars, the right shows cyan V2X cars with message arcs. |
| 4 | `06-results-adoption-delay.png` | 966×766 | **Headline result.** V2X minus baseline delay versus adoption, 100 seeds, mean with 95% CI. In this model, delay falls as adoption rises (−0.44 ± 0.52 s at 25%, within noise; −1.88 ± 0.71 s at 100%) and is clearly better than baseline from 50% up. | Chart of delay difference falling from 0 at 0% adoption to about −1.9 seconds at 100%, with a gray point at 25% and cyan points with error bars from 50% up. |
| 5 | `07-results-pet-near-misses.png` | 966×766 | **Safety improves.** Post-encroachment-time near-misses fall steadily as adoption rises: −1.3 ± 1.4 per run at 25% (within noise) to −10.4 ± 1.7 at 100%. | Chart showing near-miss counts decreasing with adoption: a gray point at 25% and cyan points at 50%, 75% and 100%, reaching about −10 at 100%. |
| 6 | `13-results-ped-strikes.png` | 966×766 | **Pedestrian strikes collapse.** Baseline vehicles cannot see pedestrians at all, so they strike them; equipped vehicles get PSMs and yield predictively. Strikes per run fall from −2.9 ± 1.7 at 25% adoption to −13.7 ± 1.8 at 100% — clearly better at every adoption level. | Chart of pedestrian strikes per run falling steadily with adoption, from about −3 at 25% to about −14 at 100%, all points clearly below zero. |
| 7 | `08-results-ttc-near-misses.png` | 966×766 | **TTC near-misses are mostly neutral.** Time-to-collision near-miss counts do not rise with adoption after the yield fixes. Only the 25% point is clearly better; from 50% up they are indistinguishable from baseline (+3 ± 30 at 100%). | Chart with a cyan point below zero at 25% and gray points with wide error bars spanning zero from 50% to 100%. |
| 8 | `05-follow-camera.png` | 1600×900 | **Ride along.** Click any car to follow it; the panel shows its type, radio status, route and speed. HUD counters are single-run snapshots, not results. | Chase-camera view behind a cyan car with a white selection ring and a "Following #95" readout. |
| 9 | `09-results-demand-sweep.png` | 966×766 | **Demand sweep.** V2X adds a hair of delay at 50 veh/h per approach, is within noise at 100 and 150, helps from 200, and the benefit is largest at 250 where the baseline junction is already struggling. | Chart of delay difference versus demand with error bars: a small amber point at 50, gray points at 100 and 150, and cyan points at 200 and 250 with the largest benefit at 250. |
| 10 | `10-drone-clean.png` | 1600×900 | **Cinematic drone mode** (HUD hidden). | Atmospheric view of the junction with fog fading the roads into darkness and glowing cars. |
| 11 | `01-architecture.png` | 1602×727 | **Architecture.** One headless simulation core feeds both the batch experiments and the browser app, so the demo uses the same code path as the results. | Diagram with a headless simulation core on the left feeding a batch experiments pipeline and a browser app on the right. |

## Also available

- `docs/images/11-headline-chart-repo.png`: the headline chart generated by the experiment pipeline (`results/final/charts/headline-benefit.svg`, paired delay difference vs penetration with a 95% CI band). It is plain (white background) but shows a dashed zero line, and its y-range follows the data. Use item 4 as the lead chart and keep this for the write-up or an appendix if you want the pipeline-native version.
- `docs/images/12-demand-delay-chart-repo.png`: pipeline-native demand chart.
- `docs/images/01-architecture.svg`: vector source of the architecture diagram.
- Other pipeline charts (E2 safety, E3, E4 safety, E5, E6) are SVGs in `results/final/charts/`; convert with a browser screenshot if you need PNGs.

## Thumbnail

Devpost wants a 3:2 thumbnail. Crop `04-link-arcs-orbit.png` or `02-hud-top-down.png` to 3:2 (for example 1350×900 centered on the junction).

## Regenerating

The screenshots were taken from `npm run build` output served with `vite preview`, with `speed=0.02` so the frame stays still, e.g. `?seed=7&warmup=260&pen=60&demand=320&speed=0.02`. The results cards are the in-app panel: add `&results=1` to open it, `&metric=<key>` to pick the chart (`avgDelaySeconds`, `petNearMisses`, `ttcNearMisses`, `pedStrikes`, …) and `&rtab=demand` for the demand sweep. Image 9 hides the HUD (`#hud-root`) after pressing **D**. Anyone can recreate these with the same URLs.
