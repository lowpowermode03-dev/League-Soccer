# Phase 3 — compact web alternative, rendering, input, and HUD

**Status: implemented and exercised for the explicitly labeled compact alternative only.**
This phase does not complete or validate the canonical C++ match simulation.

## Engine boundary

The client defaults to an independent TypeScript simulation and always displays:

> **Compact TS demo — not canonical / not Wasm**

It exercises the Phase 2 shared-state ABI, presentation, controls, and tooling while the
canonical `Match`/`Humanoid` extraction and `CreateCanonicalMatchSimulation()` factory remain
unresolved. It is not a transliteration of the canonical match, team AI, referee, humanoid
animation movement, or `Ball::CalculatePrediction()` behavior.

`?engine=wasm&module=/wasm/league_soccer.js` follows a separate strict loader. It dynamically
imports a real ES-module factory, checks the embind `MatchEngine` class, and uses the same
initialization contract. Missing/invalid modules and rejected initialization show an error and
stop the loop. There is **no automatic compact fallback**. The error screen offers a button
that only opens the compact demo after an explicit click.

See `web/client/src/engine/loadEngine.ts`, `compactEngine.ts`, `../phase-1.md`, `../phase-2.md`,
and `next-agent-prompt.md` for the boundary and remaining canonical work.

## Implemented client

- Vite 6, strict TypeScript, Three.js, and a root `index.html` with responsive styling.
- Fixed 10 ms simulation steps, bounded 100 ms/ten-step debt, latched pressed edges, pause,
  double-buffered snapshots, interpolation/slerp, and the existing 4,416-byte ABI.
- 22-player compact demo configuration, basic movement/passing/shooting/tackling/possession,
  score/restart/phase handling, and zero/one/two-controller input layouts.
- Keyboard and standard-gamepad mapping for movement, sprint, pass, through ball, charged
  shot, lob, tackle, player switch, camera, and pause. The browser adapter currently combines
  keyboard with the first connected standard gamepad; the engine ABI independently supports
  zero/one/two controllers and has Node coverage. Browser tests simulate one standard pad rather
  than claiming physical-device or two-pad coverage.
- Three.js stadium, pitch, crowd, goals, broadcast/tactical/follow cameras, selection indicator,
  radar canvas, scoreboard, active-player/stamina card, charge meter, control help, phase, pause,
  camera, quality, and diagnostics HUD.
- Simulation-to-render conversion is exactly `(x,y,z)_sim -> (x,z,-y)_three`; quaternions are
  conjugated by the same basis rotation. Enum/action fields are selected rather than lerped.
- `?quality=low|medium|high` fixes a quality level unless `?adaptive=1` explicitly re-enables
  adaptation; `?adaptive=0` always disables adaptive changes.
  `window.__LEAGUE_SOCCER_DIAGNOSTICS__()` exposes tick, engine label, score/phase, FPS/frame
  work, camera, quality, pause, model notice, and renderer.info counters for local profiling.

## Real glTF and skeletal animation

`web/client/scripts/generate-placeholder.mjs` deterministically creates
`public/models/compact-player.gltf`, an original 66,850-byte rigged asset with ten skeletal
clips. It is a placeholder created for this demo, not a canonical League-Soccer asset or
animation pack. `validate-model.mjs` runs the Khronos glTF validator; the latest runs reported
**0 errors, 0 warnings, 0 infos, and 0 hints**, with 10 animations and 336 vertices.

`PlayerVisual` uses `GLTFLoader`, `SkeletonUtils.clone`, and a real `AnimationMixer` per player.
The four source primitives are merged after cloning. Their material colors are baked into
vertex colors so each player uses one skinned draw/material and one bone texture instead of
four of each. The source glTF remains validator-clean. If the rendering asset itself fails,
the UI can show a labeled procedural-model notice; that does not switch or relabel the engine.

Stadium/pitch/crowd/goal/radar graphics are generated locally. There are no external font,
model, texture, backend, account, or persistence requirements.

## Steady-state optimization

After the initial working version, profiling motivated removal of avoidable per-tick temporary
objects. Snapshot fields are now written directly to the flat buffer, controller intent records
are reused, header writes use class methods rather than closures allocated per call, and player
separation computes distance/direction inline. Controller lookup uses bounded loops over at most
two controllers.

These changes preserved both benchmark SHA-256 hashes exactly; see `phase-5.md`. They improve
compact-demo efficiency but say nothing about canonical C++ or Wasm throughput.

## Run and verify

```bash
cd web/client
npm ci
npm run dev -- --host 0.0.0.0
# Open the Vite URL. The default is the labeled compact demo.

npm run typecheck
npm test
npm run validate:model
npm run build
npm run preview -- --host 0.0.0.0
```

Executed on 2026-12-18 after the final source changes:

- Strict typecheck passed.
- Node suite: **2 files, 11/11 tests passed**.
- Browser suite against Vite dev: **5/5 passed**, one worker, 23.2 s.
- Browser suite against production preview on port 4173: **5/5 passed**, one worker, 19.6 s.
- Production build passed without chunk-size warnings after generating and validating the model.
- Final build sizes: HTML 5.17 kB, CSS 9.43 kB, app 62.09 kB, Three core 224.26 kB,
  renderer 324.45 kB, addons 49.20 kB (before gzip).

The five browser scenarios verify the label/rigged glTF/two live canvases, keyboard shot charge
plus camera and pause/resume, simulated standard-gamepad input, fixed explicit quality with
adaptive disabled or not explicitly re-enabled, and visible strict-Wasm failure with
explicit-only fallback. A separate visual capture after vertex-color merging showed the
team/skin/short/boot colors and no console/page errors; that capture is diagnostic, not a
pixel-regression golden test.

## Limits

- No real canonical `.wasm` exists in this work; `?engine=wasm` intentionally fails visibly.
- No physical gamepad, two-gamepad browser scenario, mobile/touch device, Safari/Firefox, or
  hardware-GPU certification was performed. Chromium with SwiftShader is the executed browser
  environment; the current browser adapter reads only the first connected gamepad.
- Compact AI/rules/physics are intentionally simplified and must not be used as canonical
  behavioral evidence.
- Browser tests are functional smoke/integration coverage, not exhaustive gameplay, visual,
  accessibility, or cross-browser validation.
