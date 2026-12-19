# League-Soccer web client

## Status and engine boundary

This is a runnable Vite/TypeScript/Three.js **compact alternative demo**, not the
canonical League-Soccer match and not a WebAssembly build. The persistent badge says:

> **Compact TS demo — not canonical / not Wasm**

The independent TypeScript simulation exists to exercise the Phase 2 flat-state ABI,
rendering, controls, and browser tooling while the canonical C++ extraction remains
unfinished. It does not implement the canonical `Match`, `Humanoid`, team AI, referee,
or `Ball::CalculatePrediction()` rules/physics. The full-match dependency gate and the
missing `CreateCanonicalMatchSimulation()` factory remain unchanged; see
`docs/web-port/phase-1.md`, `phase-2.md`, and `next-agent-prompt.md`.

The default URL uses the compact demo. To request a real module explicitly:

```text
/?engine=wasm&module=/wasm/league_soccer.js
```

The Wasm branch dynamically imports that module, awaits its ES-module factory, checks
for the embind `MatchEngine` class, and calls the same `initMatch` contract. A missing
module, invalid module, or rejected canonical config produces a visible error. **It
never falls back to the compact engine automatically.** The error screen's button is an
explicit user choice to open the labeled demo.

## Run

Node.js 22+ is recommended.

```bash
cd web/client
npm ci
npm run dev -- --host 0.0.0.0
```

Vite listens on `0.0.0.0` and permits the Arena preview host. The app uses relative
same-origin asset URLs; it does not call a browser-facing localhost backend.

```bash
npm run typecheck       # strict TypeScript
npm test                # Vitest engine/physics/coordinate tests
npm run test:coverage   # V8 coverage report (ignored)
npm run validate:model  # Khronos glTF validator
npm run test:browser    # real Chromium/Playwright integration tests
npm run benchmark       # compact fixed-step throughput + exact determinism check
npm run profile:browser # ignored, repeatable SwiftShader/browser diagnostics report
npm run build           # generate/validate model, typecheck, production bundle
npm run preview -- --host 0.0.0.0
```

`npm run test:all` runs the Node/asset/production checks. Browser tests are separate
because they need a browser binary. The test config uses the dev-only
`@sparticuz/chromium` npm package when `CHROMIUM_EXECUTABLE_PATH` is not set; this was
used because the normal Playwright CDN was unreachable in the sandbox. To use an
existing browser instead:

```bash
CHROMIUM_EXECUTABLE_PATH=/path/to/chrome npm run test:browser
# Or install Playwright's normal browser on a network that permits its CDN:
npm run test:browser:install
```

No browser binary, coverage output, benchmark report, or Wasm binary is committed.

## Controls

| Input | Action |
|---|---|
| WASD / arrows / left stick | Move relative to the controlled team's attacking direction |
| Shift / RB / R1 / left-stick click | Sprint |
| J / A / Cross | Short pass |
| K / X / Square | Through ball |
| Hold/release L / RT / R2 | Charge and shoot |
| I / LT / L2 | Lob |
| U / B / Circle | Tackle |
| Q / Y / Triangle | Switch active player |
| C | Broadcast, tactical, follow camera |
| P | Pause/resume the fixed simulation clock |

The shot-power HUD, stamina/active-player card, scoreboard, match phase, performance
telemetry, and canvas radar all read the same engine/input state as the 3D view. The browser
adapter currently uses keyboard plus the first connected standard gamepad. The engine ABI and
Node tests support zero/one/two controllers, but two-gamepad browser input is not implemented
or claimed.

## Rendering and ABI

- `src/engine/compactEngine.ts` implements the alternative fixed-step simulation and
  writes the existing 1,104-word/4,416-byte double-buffered layout. Header integers use
  little-endian `DataView`; payloads use shared `Float32Array` views.
- `src/engine/abi.ts` re-exports `web/wasm/ts/league_soccer.ts`; it does not duplicate
  the ABI constants or reader.
- `src/render/coordinates.ts` maps `(x,y,z)_sim` to `(x,z,-y)_three` and conjugates
  quaternions by that same basis rotation. Positions are interpolated and orientations
  slerped between the two engine snapshots; enum fields are selected, not lerped.
- `scripts/generate-placeholder.mjs` creates an original 66 KB rigged glTF with ten
  skeletal clips. It is a placeholder, not a canonical model/animation pack. The
  Khronos validator currently reports zero errors and zero warnings.
- `PlayerVisual` uses `GLTFLoader`, `SkeletonUtils`, and `AnimationMixer`. Four glTF
  primitives are merged into one skinned mesh per player; source material colors are
  baked into vertex colors, reducing four draws and four independent bone textures to
  one draw and one bone texture per player. A visible procedural-model notice is used
  only if the rendering asset itself cannot load; this never changes the engine.
- The stadium, pitch texture, crowd, goals, and radar are generated locally. No external
  font, model, texture, or backend request is required.

## Canonical Wasm packaging (only after a real build exists)

The normal build deliberately does not package a fake/probe module. After the canonical
C++ extraction and Emscripten link succeed, package the exact output pair:

```bash
npm run package:wasm -- --source /absolute/path/to/web/wasm/build/match/Release/dist
npm run build
```

The command requires non-empty `league_soccer.js` and `league_soccer.wasm`, checks the
Wasm magic header and `MatchEngine` registration, and copies them to ignored
`public/wasm/`. It rejects missing/probe/unrelated artifacts. Packaging is not proof of
canonical behavior: native/Wasm scenario comparison, browser memory-growth/zero-copy
checks, and performance validation are still required.

## Vercel and Supabase

The repository-root `vercel.json` builds only this static client with
`npm --prefix web/client ci` and `npm --prefix web/client run build`, publishing
`web/client/dist`. It adds long-term caching for hashed assets and `application/wasm`
for `/wasm/*.wasm`. It intentionally has no catch-all rewrite that could make a missing
engine module look like a valid JavaScript response.

No Vercel project is created by this source change. In the Vercel dashboard, create or
select the intended project explicitly, connect `lowpowermode03-dev/League-Soccer`, and
use the repository root with the supplied build settings. Deploy only after reviewing
the compact-demo label and the canonical limitation.

Supabase is not needed by this static demo: there is no account, persistence, backend,
or secret in the client. No Supabase schema, credentials, or external state is added.

## Validation scope

The repeatable checks cover the compact engine's ABI, fixed-step debt cap, pressed-edge
latching, malformed inputs, exact repeatability for identical JS input streams, goal/out
restarts, phase transitions, coordinate conversion, real glTF loading, keyboard controls,
camera/pause behavior, simulated standard gamepad input, engine reinitialization,
zero/two-controller handling, and the strict Wasm failure path. They do **not** establish
canonical gameplay, native-versus-Wasm determinism, real Wasm memory growth, or 60 FPS.
Node throughput and headless software-WebGL FPS are reported separately and must not be
presented as canonical-engine or hardware-GPU measurements.

### Executed evidence — 2026-12-18

All results below are for this checkout's **compact TypeScript demo**, not the canonical C++
or Wasm engine. Exact commands and detailed status are in `docs/web-port/phase-3.md`,
`phase-4.md`, and `phase-5.md`.

| Check | Executed result |
|---|---|
| `npm run typecheck` | Passed; strict TypeScript, no diagnostics |
| `npm test` | 2 files, **11/11 tests passed** |
| `npm run test:browser` | **5/5 passed**, one worker, 23.2 s, against Vite dev |
| `PLAYWRIGHT_BASE_URL=http://127.0.0.1:4173 npm run test:browser` | **5/5 passed**, one worker, 19.6 s, against the production `dist` preview |
| `npm run validate:model` / prebuild | Khronos validator: **0 errors, 0 warnings, 0 infos, 0 hints**; 10 animations, 336 vertices |
| `npm run build` | Passed without chunk-size warnings; renderer/core/addons split retained |
| `npm run test:coverage` | **45.07% statements, 76.44% branches, 79.22% functions** in the source-scoped Node report |
| `npm run benchmark` (Node v22.22.3) | 20,000 steps in **582.269722 ms**, **34,348.34 steps/s**, 0.029113486 ms/step; independent 5,000-step run exactly matched |
| Benchmark hashes | 20,000-step `ae8fc869ef7a33c3f620d79c2089b9af5159bd8c11f9b939eea059dc8a1f64f3`; 5,000-step `6f6668db71c8efc8e7e1806cf6d911ff5049f196855e6af82438cefe6a94e5ca` |

The optimized engine retained both pre-optimization SHA-256 hashes exactly. This is evidence
of unchanged compact scenario behavior and repeatability within Node, not native/Wasm
equivalence. Throughput is a single sandbox sample, not a stable cross-machine guarantee.

The final low-quality, adaptive-disabled, six-second production-preview profile used headless
Chromium with **SwiftShader software WebGL**. Mean reported FPS was **14.9790** (reported
samples ranged 7.6935–47.0321), mean measured JS frame work **1.1044 ms**, mean simulation
**67.3053 ticks/s**, and the last diagnostics reported **47 calls, 16,628 triangles, 46
geometries, 23 textures**, with no browser errors. The four-second high-quality profile had
mean reported FPS **10.6361**, mean JS frame work **1.7813 ms**, mean simulation
**29.7843 ticks/s**, and the same final draw/triangle counts with 53 geometries/24 textures.
These short samples are highly variable and do not establish a 60 FPS target or hardware-GPU
performance. The earlier unoptimized renderer reported 113 calls; vertex-color merging reduced
that to 47 in these final samples. A separate close-up capture reported 36 calls because
frustum culling changes the visible set; calls are scene/view dependent, not a fixed total.

Raw ignored reports are `artifacts/benchmark.json`, `artifacts/browser-profile-low.json`, and
`artifacts/browser-profile-high.json`. Re-run rather than treating them as portable claims:

```bash
BENCHMARK_OUTPUT=artifacts/benchmark.json npm run benchmark
PROFILE_URL='http://127.0.0.1:4173/?quality=low&adaptive=0' \
  PROFILE_SECONDS=6 PROFILE_OUTPUT=artifacts/browser-profile-low.json npm run profile:browser
```

Plain `npm run benchmark` prints the same JSON without writing a file; `BENCHMARK_OUTPUT`
explicitly selects the saved report path.

`?quality=low|medium|high` fixes quality unless `?adaptive=1` explicitly re-enables adaptation;
`?adaptive=0` always disables automatic quality changes. Diagnostics are available at
`window.__LEAGUE_SOCCER_DIAGNOSTICS__()` for reproducible local
profiling. The profiler records the actual WebGL renderer string and explicitly flags
`softwareRenderer`, `canonicalMatchTested: false`, and `wasmTested: false`.
