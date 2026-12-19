# Phase 5 — benchmarks, browser profiling, and deployment packaging

**Status: compact-only measurements and static deployment configuration completed. No canonical/Wasm benchmark, hardware-GPU certification, or external deployment exists.**

## Repeatable compact benchmark

`web/client/scripts/benchmark.ts` runs a deterministic 20,000-step scenario and an independent
5,000-step repeat, hashes the flat state with SHA-256, and labels the output:

> **Compact TS demo — not canonical / not Wasm**

Run from `web/client`:

```bash
BENCHMARK_OUTPUT=artifacts/benchmark.json npm run benchmark
# Plain `npm run benchmark` prints JSON without writing a report file.
```

Latest executed result on Node **v22.22.3**:

| Metric | Result |
|---|---:|
| Fixed step | 0.01 s |
| Iterations | 20,000 |
| Elapsed | 582.269722 ms |
| Throughput | 34,348.34 steps/s |
| Mean step time | 0.029113486 ms |
| Simulated seconds/real second | 343.4834 |
| Independent repeat | 5,000 steps; exact state match |
| 20,000-step state SHA-256 | `ae8fc869ef7a33c3f620d79c2089b9af5159bd8c11f9b939eea059dc8a1f64f3` |
| 5,000-step determinism SHA-256 | `6f6668db71c8efc8e7e1806cf6d911ff5049f196855e6af82438cefe6a94e5ca` |

The pre-optimization run took 1,506.844717 ms (13,272.77 steps/s) and produced the same two
hashes. Direct snapshot writes, reusable controller intents, allocation-free header writes, and
inline player separation therefore preserved the exact compact scenario trajectory while
reducing this run's elapsed time. This is a single sandbox comparison, not a controlled
cross-machine performance guarantee.

These numbers measure TypeScript/Node compact simulation only. They are **not** canonical C++,
Wasm, browser rendering, native/Wasm equivalence, or 60 FPS evidence. Raw ignored output is
`web/client/artifacts/benchmark.json`.

## Repeatable browser profiler

`scripts/profile-browser.mjs` launches the same Chromium setup as the browser tests, waits for
the app, samples `window.__LEAGUE_SOCCER_DIAGNOSTICS__()`, captures the WebGL renderer string,
and writes an ignored JSON report. It records `canonicalMatchTested: false` and
`wasmTested: false` rather than implying otherwise.

```bash
# Start the production preview first: npm run preview -- --host 0.0.0.0
PROFILE_URL='http://127.0.0.1:4173/?quality=low&adaptive=0' \
  PROFILE_SECONDS=6 PROFILE_OUTPUT=artifacts/browser-profile-low.json npm run profile:browser

PROFILE_URL='http://127.0.0.1:4173/?quality=high&adaptive=0' \
  PROFILE_SECONDS=4 PROFILE_OUTPUT=artifacts/browser-profile-high.json npm run profile:browser
```

Final production-preview results, after engine and renderer optimizations:

| Metric | Low, 6 s | High, 4 s |
|---|---:|---:|
| WebGL renderer | SwiftShader software | SwiftShader software |
| Mean reported FPS | 14.9790 | 10.6361 |
| Reported FPS sample range | 7.6935–47.0321 | 3.6738–27.2740 |
| Mean measured JS frame work | 1.1044 ms | 1.7813 ms |
| Mean simulation rate | 67.3053 ticks/s | 29.7843 ticks/s |
| Last render calls | 47 | 47 |
| Last triangles | 16,628 | 16,628 |
| Last geometries / textures | 46 / 23 | 53 / 24 |
| Browser errors | None | None |

The samples are short and highly variable. Reported RAF FPS is not total frame GPU time; the
small JS work measurement must not be interpreted as proof that rendering is cheap. SwiftShader
software rasterization, headless scheduling, shadows/pixel ratio, and scene visibility dominate
or confound these results. No stable 60 FPS claim is made, and no hardware-GPU or canonical-Wasm
performance conclusion can be drawn.

Before vertex-color merging, the renderer reported 113 calls. Final profiler samples reported
47 calls with the same 16,628 triangles and 23 low-quality textures. A separate close-up visual
capture reported 36 calls because frustum culling changes the visible set; draw calls are
scene/view dependent. The merge reduced per-player draws/bone textures but did not eliminate
the software-renderer limitation.

Raw ignored reports are `artifacts/browser-profile-low.json` and
`artifacts/browser-profile-high.json`. Re-run on the target hardware/browser for meaningful
deployment measurements and record build type, viewport, quality, sample count, and GPU.

## Static deployment package

Repository-root `vercel.json` describes a static Vite deployment:

- Install: `npm --prefix web/client ci`.
- Build: `npm --prefix web/client run build` (also generates/validates the glTF).
- Output: `web/client/dist`.
- Immutable caching for hashed `/assets/`; bounded caching for models/Wasm.
- `application/wasm` and `nosniff` for Wasm paths.
- No catch-all rewrite that could turn a missing engine module into an HTML response.

The normal build does not invent or package a Wasm module. A real canonical module must first
be built and explicitly processed with `npm run package:wasm`; see `phase-4.md`.

**No Vercel project was created or selected and no external deployment occurred.** A connected
Vercel project search filtered to `League-Soccer` returned no projects. The user must choose or
create the intended Vercel project/target before deployment. Review the persistent compact-demo
label and canonical limitation before publishing.

Supabase is unnecessary for this static demo: it has no accounts, persistence, backend, or
secrets. No Supabase schema, credentials, or external state was added.

## Remaining acceptance work

1. Extract the canonical headless match and implement `CreateCanonicalMatchSimulation()` without
   bypassing the dependency gate.
2. Build a real Emscripten module in an environment with a working SDK; package that exact pair.
3. Run canonical browser/worker initialization, input, clock, state, memory aliasing/growth, and
   failure tests; compare seeded native and Wasm trajectories/state.
4. Benchmark canonical native/Wasm and the target browser on identified hardware. Keep compact
   measurements separate.
5. Select the Vercel project/target with the user, deploy, and smoke-test the deployed origin,
   asset MIME/cache behavior, and strict missing-Wasm behavior.
