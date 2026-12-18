# AGENTS.md

Project: V2X Crossroads, an agent-based V2X intersection simulator (UrbanForge Hackathon, deadline Dec 28, 2026, 3:00 PM EST).
The issue list lives in `ISSUES.md`. Work in milestone order. Do not start M2 until the M1 checklist passes.

## Commits
- NEVER run `git commit`, `git add`, or `git push`. The user stages and commits.
- When a task is done, print ready-to-paste commands and stop. Always give BOTH the `git add` and the `git commit`, in this order, in one code block:
  ```
  git add path/to/file1 path/to/file2
  git commit -m "Short summary" -m "Details: what changed and why"
  ```
- `git add` lists the exact files changed for that task, by path. Never `git add .` or `git add -A`. Include `ISSUES.md` when a status circle changed, and `package.json` / `package-lock.json` when dependencies changed. Never list `node_modules` or `dist`.
- Reference issue IDs in the summary, e.g. `M1-03: fixed-timestep engine loop`.
- One logical change per commit. If the work spans several, give one `git add` + `git commit` pair per change, and no file appears in more than one pair.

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