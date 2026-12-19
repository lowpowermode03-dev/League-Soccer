# League-Soccer Wasm boundary

**Current status: Phase 2 wrapper/contract implemented; canonical full match still gated.**
The reusable math/geometry/ball-force slice and the portable wrapper core build natively.
The legacy 22-player `Match` has not yet been extracted behind the simulation facade, so
this directory does not produce a playable `league_soccer.wasm` yet. The probe and the
fake-backend contract tests are not substitutes for that engine.

The authoritative audit is [`docs/web-port/phase-1.md`](../../docs/web-port/phase-1.md);
the wrapper, ABI, and verification details are in
[`docs/web-port/phase-2.md`](../../docs/web-port/phase-2.md).

## Commands

```bash
# No Emscripten required: dependency checks + native portable/wrapper tests
./web/wasm/build.sh --native-check

# TypeScript declarations and zero-copy reader tests (Node.js + npm)
cd web/wasm
npm ci
npm run typecheck
npm test

# With emsdk activated: validate the Wasm/embind toolchain only
source /path/to/emsdk/emsdk_env.sh
./web/wasm/build.sh --probe

# Full match: intentionally stops at the extraction/adapter gate
./web/wasm/build.sh --match
```

Use `--debug`, `--release`, or `--clean` as needed. `LS_WASM_JOBS` controls build
parallelism. Generated C++/TypeScript products remain under ignored `web/wasm/build/`;
`node_modules/` is also ignored.

## Phase 2 files

- `src/engine_core.cpp`, `include/league_soccer/engine_core.hpp`: portable fixed-step
  clock, bounded input validation/latching, double-buffered state writer, and backend
  facade ownership. Native tests inject a fake backend explicitly.
- `src/match_engine.cpp`, `src/embind.cpp`: strict JS config/input adapter and the
  `MatchEngine` embind class. `getMatchState()` returns a typed memory view, not a copy.
- `include/league_soccer/state_layout.hpp`: authoritative 4,416-byte ABI and input words.
- `../../src/simulation/api/match_simulation.hpp`: platform-neutral DTO/snapshot/step
  interface. `CreateCanonicalMatchSimulation()` must be implemented by the extracted
  canonical adapter; no fake implementation is shipped.
- `ts/league_soccer.ts`, `types/league_soccer.d.ts`: TypeScript config/module contracts,
  constants/enums, `MatchStateView`, and `MatchSession`.
- `tests/engine_core_test.cpp`, `tests/state_view.test.mjs`: native wrapper and compiled
  TypeScript reader tests.

## Required API and memory rules

```ts
const session = createMatchSession(module);
session.initMatch(config);
session.stepSimulation(deltaSeconds, createInputBuffer(session.getControllerCount()));
const flatState = session.getMatchState(); // Float32Array, 1,104 words
const reader = session.state;
const ball = reader.ball();                // zero-copy 16-word subview
const player = reader.player(0);           // zero-copy 24-word subview
```

`MatchEngine` itself exports `initMatch(config)`, `stepSimulation(deltaTime, playerInputs)`,
and `getMatchState()` through embind. `MatchSession` is an optional convenience owner that
refreshes cached views at those boundaries.

- Header integers are read with little-endian `DataView`; payload values are float32.
- The current slot is header word 3; the other slot is previous. Do not read header word 3
  through `Float32Array` because its integer bits would be reinterpreted as a float.
- Treat all state views as read-only. Reacquire after memory growth, reinitialization that
  moves the allocation, or engine destruction; `MatchStateView.refresh()` handles heap
  buffer replacement/detachment at API boundaries.
- Input contains at most two 16-word controller records. Pressed edges are latched until a
  fixed step and cleared in the caller's input array when consumed. Held buttons and analog
  values remain caller-owned.
- The simulation uses 10 ms fixed steps and caps total frame debt at 100 ms. No wall-clock,
  SDL, scene, audio, SQLite, or legacy media-path dependency is allowed in the core.

Do not bypass the full-match gate with SDL/OpenGL compatibility ports or mistake the
portable probe/fake backend for `initMatch` support. Canonical Phase 3 integration starts only
after the canonical adapter passes native/Wasm scenario comparisons and supplies the required
simulation data.

Update 2026-12-18: the operator explicitly authorized a separate, permanently labeled
**Compact TS demo — not canonical / not Wasm** under `web/client/` while this gate remains
unresolved. That alternative exercises the ABI and presentation tooling; it does not satisfy
or relax any canonical integration criterion above.
