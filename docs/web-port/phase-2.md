# Web port — Phase 2: embind wrapper and shared-state TypeScript contract

## Status

**The Phase 2 boundary is implemented and tested natively. The canonical 22-player match
module is still intentionally not buildable.** Phase 1 established that the legacy `Match`,
`Ball`, and `Humanoid` objects are coupled to desktop presentation and resource loaders.
Phase 2 does not hide that fact behind a simplified replacement simulation.

This phase adds:

- a platform-neutral simulation facade and explicit canonical factory boundary;
- a portable `EngineCore` owning fixed-step timing, input validation/latching, and the
  double-buffered state allocation;
- the `MatchEngine` embind adapter and required three method names;
- strict, one-time JavaScript configuration conversion and bounded per-frame input conversion;
- TypeScript DTO/module declarations, ABI constants/enums, and a zero-copy state reader;
- native fake-backend contract tests and compiled TypeScript reader tests.

The fake backend exists only in `web/wasm/tests/engine_core_test.cpp`. It is never linked
into the probe or full-match target and must not be described as match-engine validation.

## 1. File map

| File | Responsibility |
|---|---|
| `src/simulation/api/match_simulation.hpp` | Plain C++ config DTOs, ball/player/match snapshots, `IMatchSimulation`, and `CreateCanonicalMatchSimulation()` declaration |
| `web/wasm/include/league_soccer/engine_core.hpp` | Portable wrapper interface; no emscripten include |
| `web/wasm/src/engine_core.cpp` | Clock, input checks/edges, snapshot serialization into the shared C++ buffer, header encoding |
| `web/wasm/include/league_soccer/match_engine.hpp` | Embind-facing `MatchEngine` declaration |
| `web/wasm/src/match_engine.cpp` | JS config parser, bounded `Float32Array` input adapter, typed-memory state return |
| `web/wasm/src/embind.cpp` | `EMSCRIPTEN_BINDINGS(league_soccer_match)` class registration |
| `web/wasm/include/league_soccer/state_layout.hpp` | Authoritative word/byte offsets and enums |
| `web/wasm/ts/league_soccer.ts` | TypeScript contracts and runtime `MatchStateView`/`MatchSession` |
| `web/wasm/types/league_soccer.d.ts` | Default ES-module factory declaration plus exported contract types |
| `web/wasm/tests/engine_core_test.cpp` | Native wrapper tests with an explicitly fake backend |
| `web/wasm/tests/state_view.test.mjs` | Tests compiled TypeScript reader/session behavior |

`src/simulation/match_sources.cmake` still lists the canonical legacy translation units that
require extraction. The new facade is an interface, not evidence that those files compile.

## 2. Simulation facade

The canonical adapter will implement:

```cpp
class IMatchSimulation {
 public:
  virtual void initialize(const MatchConfig& config) = 0;
  virtual void step(const float* inputs, std::size_t controllerCount) = 0;
  virtual const MatchSnapshot& snapshot() const = 0;
};
```

`MatchConfig` carries the seed, duration, wind, wetness, two eleven-player team DTOs,
optional substitutes/tactics/set-piece maps, at most two controller mappings, and a
versioned `animationPack` byte vector. These are values supplied during initialization;
the interface has no SQLite, XML-file, scene, model, audio, or legacy media-path parameter.
The animation pack is simulation metrics, not a render mesh.

`MatchSnapshot` carries ball position/quaternion/linear and angular velocity, all 22
players' position/quaternion/velocity/animation/action/metadata, score, phase, possession,
active player, and flags. The wrapper derives each player's team and slot from its global
index (`team = index / 11`, `slot = index % 11`) so the ABI cannot silently permute players.

`CreateCanonicalMatchSimulation()` is deliberately unresolved until
`src/simulation/api/canonical_match_simulation.cpp` and the extracted canonical
implementation exist. CMake checks for that adapter after the dependency gate and includes
it when present. A null factory result, missing initialization, or invalid snapshot throws
instead of publishing a partial match.

## 3. Embind API

`web/wasm/src/embind.cpp` registers:

```cpp
emscripten::class_<league_soccer::wasm::MatchEngine>("MatchEngine")
  .constructor<>()
  .function("initMatch", &league_soccer::wasm::MatchEngine::initMatch)
  .function("stepSimulation", &league_soccer::wasm::MatchEngine::stepSimulation)
  .function("getMatchState", &league_soccer::wasm::MatchEngine::getMatchState);
```

The registered class is `league_soccer::wasm::MatchEngine`, named `MatchEngine` in
JavaScript, with a default constructor and these methods:

```ts
interface MatchEngine {
  initMatch(config: MatchConfig): void;
  stepSimulation(deltaTimeSeconds: number, playerInputs: Float32Array): void;
  getMatchState(): Float32Array;
  getControllerCount(): number;
  isInitialized(): boolean;
  delete(): void; // embind destruction
}
```

The default C++ constructor selects `CreateCanonicalMatchSimulation()`, never the portable
probe or test fake. `initMatch` parses a temporary DTO before calling the backend, so
malformed JavaScript does not reach canonical initialization. Reinitialization resets the
clock, edges, snapshots, and controller count while retaining the wrapper's state array.

`getMatchState()` explicitly wraps `typed_memory_view(kStateWordCount, stateData())` in
`emscripten::val`. This produces a `Float32Array` aliasing Wasm memory; it does not create a
JS object per ball/player or serialize state fields. The caller must treat the view as
read-only even though the underlying Wasm memory is technically writable.

## 4. Configuration and input validation

The TypeScript `MatchConfig` mirrors the C++ DTO. Active `players` arrays must contain
exactly eleven entries per team. Player IDs/roles and formation positions are supplied as
values; attribute/tactic/set-piece maps use stable string keys and finite float32 values.
`animationPack` must be a `Uint8Array`. Controllers require `team: 0 | 1` and a `playerSlot`
of `-1` or an integer from 0 through 10.

`stepSimulation` requires an actual `Float32Array` whose length is exactly
`controllerCount * 16` (zero length is valid for zero controllers), with a hard maximum of
32 words. Every word must be finite. Movement components are in `[-1,1]` and their squared
magnitude may not exceed one (with a small floating-point tolerance). Sprint, held buttons,
and power are in `[0,1]`; pressed fields are exactly 0 or 1; selected slot is `-1` or an
integer 0–10. Invalid input throws before the backend advances.

The adapter reuses a 32-word C++ input array and caches the JS `Float32Array` constructor.
Only this small input buffer crosses the boundary per frame. Match state never makes the
reverse trip as serialized fields.

### Pressed-edge ownership

The six pressed words are pass, through-ball, shoot, lob, tackle, and player switch. The
wrapper keeps a latched copy until at least one fixed step runs. On the first fixed step it
clears those words in its scratch record, so a render call executing several fixed steps
cannot repeat a click. It then clears the corresponding words in the caller's reusable
`Float32Array`.

If a render call executes no fixed step, the edge remains latched—even if JavaScript cleared
its copy too early. JS input adapters should still retain edges until the next simulation
step, and must not reuse a destroyed engine's input/state views. Held buttons are not edges
and remain under caller control.

## 5. Fixed-step clock

- Legacy simulation step: **10 ms** (`0.01` seconds).
- `deltaTimeSeconds` is render-frame time and must be finite and non-negative.
- The implementation converts the clamped delta to integer nanoseconds and maintains an
  integer accumulator, avoiding cumulative floating-point step-boundary drift.
- Total frame debt, including an earlier remainder, is capped at **100 ms**. A call executes
  at most **ten** fixed steps; excess debt is discarded rather than spiralling after a
  suspended tab resumes.
- The unconsumed remainder is published in header word 7 as float32 seconds.
- Tick and current/previous times are derived from the fixed-step count, not wall-clock time.
- The backend is responsible for deterministic seeded simulation. Native/Wasm bit-for-bit
  determinism remains a test goal, not a claim made by this wrapper.

## 6. State writing and TypeScript reading

The allocation remains **1,104 float32 words / 4,416 bytes**:

```text
16 header words + 2 * (16 ball words + 22 * 24 player words)
```

Initialization writes identical data to both slots. Each fixed step writes the new backend
snapshot into the older slot and toggles header word 3. The other slot therefore remains the
previous snapshot for interpolation without a JS pre-overwrite copy.

Header words 0–3 and 8–15 contain integer bit patterns written with `memcpy`; words 4–7 are
float32. Payload values, including enum/metadata fields, are float32 numbers. In particular,
**do not use `view[3]` to read the current slot**. Use a `DataView` over the same buffer with
`littleEndian = true`.

`MatchStateView` provides:

- `refresh()` to acquire/validate the latest flat view and renew it when the heap buffer,
  byte offset, length, or detached state changes;
- `floats` and `header` for the shared `Float32Array` and little-endian `DataView`;
- tick, slot, time, accumulator, score, phase, possession, active-player, and flag getters;
- `interpolationAlpha`, clamped to `[0,1]` from accumulator/fixed-delta;
- `ballOffset`, `playerOffset`, `ball()`, and `player()`; the latter two return zero-copy
  `subarray` views of 16 and 24 words respectively.

`MatchSession` optionally owns an embind engine and refreshes this reader after `initMatch`
and `stepSimulation`. `getMatchState()` refreshes on demand. `delete()` clears the reader
before destroying the embind object. Direct users of raw `MatchEngine` must perform the same
renewal themselves. No view may be retained after engine destruction.

Example (the generated module and TS runtime are separate artifacts):

```ts
import createLeagueSoccerModule from "./league_soccer.js";
import { createInputBuffer, createMatchSession } from "./ts/league_soccer.js";

const module = await createLeagueSoccerModule();
const session = createMatchSession(module);
session.initMatch(config);
const inputs = createInputBuffer(session.getControllerCount());
session.stepSimulation(1 / 60, inputs);
const flat = session.getMatchState(); // 1,104 words, zero-copy
const currentBall = session.state.ball(); // 16-word zero-copy subview
```

Simulation coordinates remain metres/seconds/radians, Z up. Phase 3 must conjugate
quaternions by the proper `(x,y,z)_sim -> (x,z,-y)_three` basis rotation; swapping quaternion
components alone is incorrect. Enum fields must not be interpolated as numbers.

## 7. Verification performed

The following checks were run on the Phase 2 tree:

- `./web/wasm/build.sh --native-check` — portable dependency scan, wrapper dependency scan,
  portable native smoke test, and fake-backend engine-core contract tests passed.
- Fresh native CMake configure/build of `league_soccer_portable` and
  `league_soccer_engine_core` — passed.
- `npm ci`, `npm run typecheck`, and `npm test` in `web/wasm` — TypeScript strict typecheck
  and all six reader/session tests passed, including heap replacement and detached views.
- The embind adapter received a syntax-only check against downloaded Emscripten headers using
  a temporary GCC compatibility shim. This caught and verified the explicit `val` wrapper
  around `typed_memory_view`; it was **not** an Emscripten compile/link/run.
- Shell/Python syntax and Git whitespace checks are run before delivery.

The native tests cover initial dual snapshots, exact player offsets, integer header encoding,
fixed-step remainders, slot toggling, previous-state retention, edge latching/consumption,
the ten-step cap, invalid delta/input, two controllers, and reinitialization. They do not
cover canonical AI, rules, ball spin/collisions, or 22-player gameplay because the fake
backend deliberately does not implement them.

## 8. Remaining canonical gate and original Phase 3 entry criteria

**Update 2026-12-18:** the operator subsequently authorized the separate compact TypeScript
alternative documented in `phase-3.md` through `phase-5.md`. Its label is always **Compact TS
demo — not canonical / not Wasm**. The criteria below remain mandatory for canonical frontend
integration; the compact alternative does not satisfy, bypass, or relax them.

No `emcmake`/`em++` SDK is installed in the environment. No actual `.wasm` link, browser
execution, canonical match scenario, or 60 FPS measurement has occurred. The full-match
command still stops at the legacy dependency tripwire; after that is fixed it also requires
the canonical factory adapter.

Before canonical Phase 3 rendering:

1. Complete the Phase 1 extraction without weakening forbidden-dependency checks.
2. Implement `CreateCanonicalMatchSimulation()` using the canonical rules/AI/physics, with
   in-memory data/animation-metric adapters and typed presentation events.
3. Keep desktop behavior building and passing its existing tests.
4. Run the same seeded 22-player scenario natively and in Wasm; compare ball spin/collisions,
   AI, input edges, score/phase transitions, and snapshot bytes; investigate libm/FP differences.
5. Run the actual embind module in a browser/worker, verify config errors, reinitialization,
   memory-growth renewal, and zero-copy state identity, then measure frame time.
6. Only then connect the canonical Three.js renderer, skeletal animation, controls, and HUD in
   Phases 3 and 4. Phase 2 included no canonical frontend or replacement match engine; the later
   compact alternative is explicitly separate and is not canonical acceptance evidence.
