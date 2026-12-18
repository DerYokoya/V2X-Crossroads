# AGENTS.md

Project: V2X Crossroads, an agent-based V2X intersection simulator (UrbanForge Hackathon, deadline Dec 28, 2026, 3:00 PM EST).
The issue list lives in `ISSUES.md`. Work in milestone order. Do not start M2 until the M1 checklist passes.

## Commits
- NEVER run `git commit`, `git add`, or `git push`. The user commits.
- When a task is done, print a ready-to-paste command and stop:
  `git commit -m "Short summary" -m "Details: what changed and why"`
- Reference issue IDs in the summary, e.g. `M1-03: fixed-timestep engine loop`.
- One logical change per commit message. If the work spans several, give one command per change.

## Issue status
- In `ISSUES.md`, put a status circle before the issue ID:
  - 🟢 M1-03 = done (all acceptance criteria met and tested)
  - 🟡 M1-04 = partially done (add a one-line note of what remains)
  - no circle = not started
- Update the circle only after verifying the acceptance criteria. If unsure, use 🟡.

## Architecture rules
- `/src/sim`, `/agents`, `/v2x`, `/policy`, `/metrics` must not import Three.js or touch the DOM. They run in Node.
- No `Math.random()` or wall-clock time inside `/sim`. Use the seeded RNG streams (demand, behavior, network).
- The renderer only reads world state and never changes it.
- Simulation timestep is fixed at 0.05 s.
- Results must not be tuned to favor V2X. Report whatever the experiments show.

## Before saying "done"
- `npm test` passes, including the determinism test.
- Same seed gives identical output.