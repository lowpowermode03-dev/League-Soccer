# Web port — Phase 1: headless boundary and Wasm build contract

## Status

**Phase 1 scaffolding is present; the full League-Soccer match is not yet Wasm-buildable.**
See [`phase-2.md`](phase-2.md) for the subsequently implemented embind/TypeScript wrapper;
its portable contract tests do not change this full-match limitation. The repository's
current `Match` is a desktop game object, not a headless simulation.
It directly owns/loads scene nodes, models, animation assets, cameras, lights, sounds,
HUD widgets, replays, SDL controllers, and global services. Compiling `GAME_SOURCES`
with Emscripten would therefore either fail or secretly preserve the desktop coupling.

This phase adds:

- an explicit portable-source manifest and a full-match extraction manifest;
- a dependency tripwire that follows project includes and rejects desktop services;
- a small portable compile path for math, geometry, ball forces, rules, and assignment;
- native and Emscripten probe builds;
- the `initMatch` / `stepSimulation` / `getMatchState` embind contract;
- a versioned, double-buffered, zero-copy state-layout specification;
- a gated full-match CMake target for the canonical adapter, plus the Phase 2 wrapper boundary.

It does **not** add a simplified replacement match, Three.js code, or a claim that the
22-player legacy simulation already runs in a browser.

## 1. Audit findings

| Area | Evidence in the current tree | Port consequence |
|---|---|---|
| Match construction | `src/onthepitch/match.cpp` loads `fullbody.object`, `.anim` files, stadium/goals/lighting objects, crowd sounds, and GUI pages; `match.hpp` includes menu and scene types | Construction and presentation must be separated from simulation initialization |
| Ball | `ball.hpp` includes `Geometry`, `Sound`, and `Scene3D`; `ball.cpp` calls resource managers, audio, rumble, keyboard debug input, and `EnvironmentManager` | Keep prediction/integration/spin/Magnus/woodwork/net logic; emit events instead of calling presentation |
| Player movement | `HumanoidBase`/`Humanoid` own `Node`, mesh, skin, hair, and graphics data, but movement and touches also depend on animation root motion and metadata | A render-free animation **metrics** representation is required; deleting animation code would change gameplay |
| Shared types | `gamedefines.hpp` includes SDL for default key codes; root `utils.hpp` includes `Camera` | Split simulation enums/commands/constants from SDL input and camera projection |
| Team/player data | `PlayerData`, `TeamData`, and `SetPieceConfig` use SQLite/XML/filesystem loaders | Supply versioned in-memory DTOs through `initMatch`; persistence stays outside Wasm |
| Timing/threading | `Match` uses `EnvironmentManager`, scheduler state, atomics, mutexes, and render-thread `Get`/`Process`/`Put` buffers | Use an explicit fixed-step clock and single-writer snapshots; no wall-clock or render-thread dependency |
| AI | Controllers and `TeamAIController` contain the tactical simulation but include `main.hpp`, HID, data loaders, and scene-coupled player types | Preserve AI/controller logic while replacing global services and HID with plain inputs/providers |

The existing root targets `gf_mathlib` and `gf_ballphysicslib` are useful evidence that
small headless slices are possible, but they are not a headless `Match` implementation.
Likewise, `tests/integration/match_simulation_test.cpp` tests the standalone `MatchClock`,
not the full 22-player engine.

## 2. Folder isolation strategy

Do not copy a second engine into `web/`. The canonical simulation remains in C++ and is
shared by desktop and Wasm. New portable interfaces live under `src/simulation`; embind
lives under `web/wasm`; browser rendering will live under `web/client` in Phase 3.

```text
src/
├── simulation/
│   ├── CMakeLists.txt                 # present: portable/gated targets
│   ├── portable_sources.cmake         # present: reusable source allowlist
│   ├── match_sources.cmake            # present: extraction/exclusion manifest
│   ├── api/                           # extraction: config, input, events, core facade
│   └── adapters/                      # extraction: in-memory data/asset providers
├── onthepitch/                        # canonical simulation after splitting
├── desktop/onthepitch/                # extraction destination for removed presentation
├── scene/, systems/, menu/, hid/      # desktop only; never linked by Wasm
└── base/, utils/, data/               # split portable logic from desktop loaders

web/
├── wasm/
│   ├── CMakeLists.txt                 # present
│   ├── build.sh                       # present
│   ├── include/league_soccer/         # present: API + state ABI declarations
│   ├── src/portable_probe.cpp         # present: toolchain probe only
│   ├── src/engine_core.cpp            # Phase 2: portable clock/input/snapshot core
│   ├── src/match_engine.cpp           # Phase 2: JS/embind adapter
│   ├── src/embind.cpp                 # Phase 2: class registration
│   ├── ts/                            # Phase 2: TypeScript contract + zero-copy reader
│   ├── scripts/                       # present: dependency/native checks
│   └── tests/                         # portable + wrapper/reader contract tests
└── client/                            # Phase 3: Vite + TypeScript + Three.js
```

Isolation rules:

1. `web/wasm` may depend on `src/simulation` and the allowlisted canonical sources, never
   on SDL/OpenGL/OpenAL/SQLite/scene/menu/HID targets.
2. Portable code receives configuration, time, input, and asset bytes as values. It does
   not call `GetConfiguration`, `GetScene3D`, `GetMenuTask`, `EnvironmentManager`,
   `ResourceManagerPool`, `ObjectFactory`, `GetDB`, or wall-clock functions.
3. Audio, rumble, localization, HUD messages, camera changes, and replay capture become
   typed simulation events consumed by the desktop adapter or JS client.
4. Desktop-only methods moved out of mixed files remain available to the native game;
   the Wasm build must not use preprocessor flags to compile a different rule set.
5. Generated build products stay under ignored `web/wasm/build/` directories.

## 3. Exact source manifests

The authoritative, machine-read lists are:

- `src/simulation/portable_sources.cmake`
- `src/simulation/match_sources.cmake`

### 3.1 Reusable now

These translation units pass the portable dependency check and native smoke build:

```text
src/base/math/bluntmath.cpp
src/base/math/matrix3.cpp
src/base/math/matrix4.cpp
src/base/math/quaternion.cpp
src/base/math/vector3.cpp
src/base/geometry/aabb.cpp
src/base/geometry/line.cpp
src/base/geometry/plane.cpp
src/base/geometry/triangle.cpp
src/misc/hungarian.c
src/onthepitch/ballphysics.cpp
```

These header-only simulation helpers are also allowlisted:

```text
src/onthepitch/aitactics.hpp
src/onthepitch/gameplaytuning.hpp
src/onthepitch/humanspeed.hpp
src/onthepitch/matchclock.hpp
src/onthepitch/matchduration.hpp
src/onthepitch/pendingcautions.hpp
src/onthepitch/playercontrolsettings.hpp
src/onthepitch/setpiecerules.hpp
src/onthepitch/shotaim.hpp
src/onthepitch/sprinttap.hpp
src/onthepitch/velocitystate.hpp
```

`LEAGUE_SOCCER_PORTABLE=1` compiles out the umbrella header's desktop-only Boost,
threading, and filesystem includes. `base/log.hpp` then provides a small inline logger;
the desktop build retains its existing Boost.Signals2/logger path. `Vector3` now includes
`<ostream>` directly instead of receiving it transitively from `<fstream>`.

Dependency-free is not sufficient for inclusion: pitch-texture sampling, kit selection,
mesh utilities, and procedural pitch generation are deliberately not in this list.

### 3.2 Existing translation units requiring extraction

The following exact files contain required simulation code. They are **not** represented
as currently compilable Wasm sources; the full-match gate rejects their present dependency
closure. New files produced by splitting them must be added explicitly to
`match_sources.cmake`.

```text
src/gamedefines.cpp
src/utils.cpp
src/base/properties.cpp
src/base/utils.cpp
src/utils/xmlloader.cpp
src/utils/animation.cpp
src/utils/animationextensions/footballanimationextension.cpp

src/onthepitch/ball.cpp
src/onthepitch/match.cpp
src/onthepitch/referee.cpp
src/onthepitch/officials.cpp
src/onthepitch/team.cpp
src/onthepitch/teamAIcontroller.cpp
src/onthepitch/AIsupport/AIfunctions.cpp
src/onthepitch/AIsupport/mentalimage.cpp

src/onthepitch/player/playerbase.cpp
src/onthepitch/player/player.cpp
src/onthepitch/player/playerofficial.cpp
src/onthepitch/player/humanoid/animcollection.cpp
src/onthepitch/player/humanoid/humanoidbase.cpp
src/onthepitch/player/humanoid/humanoid.cpp
src/onthepitch/player/humanoid/humanoid_utils.cpp

src/onthepitch/player/controller/icontroller.cpp
src/onthepitch/player/controller/playercontroller.cpp
src/onthepitch/player/controller/humancontroller.cpp
src/onthepitch/player/controller/elizacontroller.cpp
src/onthepitch/player/controller/refereecontroller.cpp
src/onthepitch/player/controller/strategies/strategy.cpp
src/onthepitch/player/controller/strategies/special/celebration.cpp
src/onthepitch/player/controller/strategies/offtheball/default_def.cpp
src/onthepitch/player/controller/strategies/offtheball/default_mid.cpp
src/onthepitch/player/controller/strategies/offtheball/default_off.cpp
src/onthepitch/player/controller/strategies/offtheball/goalie_default.cpp
```

Required splits by group:

- **`gamedefines` / root `utils`:** move SDL key defaults, `GetVertexColors`, camera
  projection, and global configuration access out. Retain roles, commands, pitch dimensions,
  velocity helpers, quantization, and stat calculations needed by simulation.
- **Properties / base utils / XML:** retain in-memory maps, tokenization, vector parsing,
  and XML parsing. Move file/directory/ASE loading to desktop adapters.
- **Animation:** separate `Animation::Apply` and scene-node/model preparation from
  keyframe interpolation, root motion, incoming/outgoing movement, touch frames, foot,
  power, and selection metadata. Load simulation metrics from an `ArrayBuffer`; do not
  ship legacy model/texture loading into the core.
- **Ball:** retain `CalculatePrediction`, drag/friction/bounce, wind, spin/Magnus,
  ground rotation, posts/crossbar, and net response. Replace sound/rumble/debug input and
  render buffers with config, events, and snapshot output.
- **Humanoid / player:** retain spatial state, command/animation selection, movement,
  collisions, touches, fatigue, and action state. Move mesh/skin/hair/kit/node/graphics
  updates and captions to the desktop presenter. Export stable animation/action IDs.
- **Controllers / AI:** replace `IHIDevice` with the input records below. Preserve Eliza,
  off-the-ball strategies, mental images, team tactics, and Hungarian assignment.
- **Team / match / referee / officials:** retain possession, restarts, fouls, offside,
  score, phase, and collision rules. Move HUD, localization, camera, crowd audio, goal
  netting meshes, scene replay spatials, and controller rumble to event consumers.

### 3.3 Explicit exclusions

```text
src/main.cpp
src/gametask.cpp
src/data/playerdata.cpp       # SQLite/XML loader; replace with in-memory DTO adapter
src/data/teamdata.cpp         # SQLite/XML loader; replace with in-memory DTO adapter
src/data/matchdata.cpp        # currently owns TeamData loaders
src/data/setpiececonfig.cpp   # SQLite persistence; inject set-piece params instead
src/onthepitch/humangamer.cpp # SDL HID/rumble/scene objects
src/onthepitch/proceduralpitch.cpp
src/misc/perlin.cpp
```

Also excluded are `src/scene`, `src/systems`, `src/menu`, `src/hid`, `src/managers`,
`src/framework`, `src/loaders`, desktop replay/camera code, and SQLite persistence.
If a required simulation call site currently depends on one of these, that call site is
extraction work; it is not a reason to link the subsystem.

## 4. Build configuration and commands

### Files

- `web/wasm/CMakeLists.txt`: Emscripten/embind flags, output names, probe and gated match targets.
- `src/simulation/CMakeLists.txt`: `LeagueSoccer::portable` and gated
  `LeagueSoccer::match_simulation` targets; no desktop package discovery.
- `web/wasm/build.sh`: preflight, configure, build, and artifact reporting.
- `web/wasm/scripts/check_headless.py`: recursive include/symbol tripwire.
- `web/wasm/scripts/native_smoke.sh`: native compile/run without Emscripten or Boost.

### Validate the reusable slice now

```bash
./web/wasm/build.sh --native-check
```

This checks dependencies, compiles the allowlisted sources, and exercises vector/quaternion
math, line geometry, dry/wet ball forces, match-clock advancement, Hungarian assignment,
and state-layout size assertions.

### Validate Emscripten without implying a playable match

```bash
# After installing/activating emsdk in the current shell:
source /path/to/emsdk/emsdk_env.sh
./web/wasm/build.sh --probe
```

Output: `web/wasm/build/probe/Release/dist/league_soccer_portable_probe.js` and `.wasm`.
The probe exports only ball-force and match-clock test functions. It has no `initMatch`.

### Full match command (intentionally gated at this phase)

```bash
./web/wasm/build.sh --match
# or simply: ./web/wasm/build.sh
```

At the current tree this stops in `check_headless.py --mode match` with file/line and
include-chain diagnostics. The Phase 2 files `src/match_engine.cpp` and `src/embind.cpp`
now exist, but CMake additionally requires `src/simulation/api/canonical_match_simulation.cpp`
and the extracted canonical factory implementation. A probe, fake backend, or partial
extraction cannot satisfy them. See `phase-2.md` for the implemented wrapper boundary.

Important link settings in `web/wasm/CMakeLists.txt`:

```text
--bind --no-entry -fexceptions
-s WASM=1 -s MODULARIZE=1 -s EXPORT_ES6=1
-s EXPORT_NAME=createLeagueSoccerModule -s ENVIRONMENT=web,worker
-s ALLOW_MEMORY_GROWTH=1 -s INITIAL_MEMORY=134217728
-s MAXIMUM_MEMORY=2147483648 -s STACK_SIZE=8388608
-s FILESYSTEM=0 -s ERROR_ON_UNDEFINED_SYMBOLS=1
-s DISABLE_EXCEPTION_CATCHING=0
```

Debug builds enable Emscripten assertions and `-g`; Release disables assertions. The 8 MiB
stack is intentional because the native build documents deep AI/pitch call stacks. No
pthreads or cross-origin isolation requirement is introduced in Phase 1.

## 5. embind interface design

Authoritative declarations are in `web/wasm/include/league_soccer/match_engine.hpp`.
The requested three operations are class methods, allowing independent match instances and
clean destruction:

```cpp
void initMatch(emscripten::val config);
void stepSimulation(float deltaTimeSeconds, emscripten::val playerInputs);
emscripten::val getMatchState();  // Float32Array view, not a copied array
```

Phase 2 binding shape:

```cpp
EMSCRIPTEN_BINDINGS(league_soccer_match) {
  emscripten::class_<league_soccer::wasm::MatchEngine>("MatchEngine")
    .constructor<>()
    .function("initMatch", &league_soccer::wasm::MatchEngine::initMatch)
    .function("stepSimulation", &league_soccer::wasm::MatchEngine::stepSimulation)
    .function("getMatchState", &league_soccer::wasm::MatchEngine::getMatchState)
    .function("getControllerCount", &league_soccer::wasm::MatchEngine::getControllerCount)
    .function("isInitialized", &league_soccer::wasm::MatchEngine::isInitialized);
}
```

TypeScript contract implemented by `web/wasm/ts/league_soccer.ts` in Phase 2:

```ts
interface MatchEngine {
  initMatch(config: MatchConfig): void;
  stepSimulation(deltaTimeSeconds: number, playerInputs: Float32Array): void;
  getMatchState(): Float32Array;
  getControllerCount(): number;
  isInitialized(): boolean;
}
```

### Initialization data

`config` is read once, not per frame. It contains a seed, duration, weather, two team DTOs,
controller-to-team mappings, tactics/set pieces, and a versioned simulation-animation pack.
Team DTOs contain eleven active players, roles/formation positions, attributes, and optional
substitutes. Attribute/tactic maps use stable string keys from the existing game data.

```ts
interface MatchConfig {
  seed: number;
  durationMinutes: number;
  wind: [number, number, number]; // m/s^2 in simulation coordinates
  wetness: number;                // [0,1]
  home: TeamConfig;
  away: TeamConfig;
  controllers: Array<{ team: 0 | 1; playerSlot: number }>; // -1 = automatic
  animationPack: Uint8Array;      // versioned metrics, not render meshes/textures
}
```

The animation-pack binary schema and its offline converter are extraction deliverables;
legacy `.anim` paths must not be opened by the Wasm core. SQLite team/player loading and
set-piece persistence likewise remain outside this interface.

### Fixed-step behavior

- Legacy simulation tick: **10 ms** (`kFixedDeltaSeconds = 0.01`).
- `deltaTimeSeconds` is render-frame time, normally supplied by `requestAnimationFrame`.
- Cap total frame debt, including any earlier remainder, at 0.1 s and run at most ten fixed
  steps; discard excess debt rather than spiralling. Record the unconsumed leftover in the header.
  Phase 2 implements the accumulator with integer nanoseconds to avoid step-boundary drift.
- Use seeded randomness and no wall clock. Button `Pressed` fields are edges latched until
  consumed by a fixed step, so a short click cannot disappear between two sim ticks. Phase 2
  latches them in the wrapper as well as allowing the JS input layer to latch them.
- Validate finite delta, input length (`controllerCount * 16`), movement magnitude, button
  ranges, controller count, schema magic/version, and initialization state.
- Native/Wasm bit-for-bit determinism is a test goal, not an assumption; compare seeded
  trajectories and investigate floating-point/libm differences before promising replays.

## 6. Zero-copy state ABI

Authoritative constants and enums: `web/wasm/include/league_soccer/state_layout.hpp`.
Schema magic is `0x4C534D31` (`LSM1`), version `1`.

### Size and snapshots

```text
header                 16 words
ball                   16 words per snapshot
22 players             22 * 24 = 528 words per snapshot
one snapshot           544 words = 2176 bytes
two snapshots          1088 words
complete state         16 + 1088 = 1104 words = 4416 bytes
input                  16 words per controller, at most 2 controllers
```

The allocation contains the previous and current simulation snapshots. On each fixed step,
the new state is written into the older slot and `HeaderCurrentSlot` toggles; the former
current slot naturally becomes the previous state. No previous-frame JS copy is needed.
Initialization writes identical data to both slots.

For slot `s`, its payload starts at word `16 + s * 544`. The ball starts there; player `i`
starts at `slotBase + 16 + i * 24`, where `i = teamId * 11 + playerSlot`.

### Header words

Integer fields use a `DataView` over the **same** `ArrayBuffer`, little-endian. Time and
accumulator fields are float32.

| Word | Meaning |
|---:|---|
| 0 | uint32 magic |
| 1 | uint32 schema version |
| 2 | uint32 current tick |
| 3 | uint32 current slot (0/1); other slot is previous |
| 4 | float32 current simulation seconds |
| 5 | float32 previous simulation seconds |
| 6 | float32 fixed delta (0.01) |
| 7 | float32 unconsumed accumulator seconds |
| 8 / 9 | int32 home / away score |
| 10 | int32 match phase |
| 11 | int32 active global player index, or -1 |
| 12 | int32 controller count |
| 13 | int32 possession team (0/1/-1) |
| 14 | uint32 slot word count (validation: 544) |
| 15 | uint32 match flags: in-play, set-piece, game-over, paused |

### Ball and player payload

| Fields | Ball words | Player words (each of 22) |
|---|---:|---:|
| Position XYZ | 0–2 | 0–2 |
| Orientation quaternion XYZW | 3–6 | 3–6 |
| Velocity XYZ (m/s) | 7–9 | 7–9 |
| Angular velocity XYZ (rad/s) | 10–12 | — |
| Current animation state | 13 | 10 |
| Previous animation state | — | 11 |
| Animation blend [0,1] | — | 12 |
| Animation time seconds | — | 13 |
| Action state | 14 | 14 |
| Action time seconds | — | 15 |
| Team / slot / active / controlled / has-ball | — | 16–20 |
| Stamina [0,1] / scalar speed | — | 21–22 |
| Flags | 15 | 23 |

Animation enums cover idle, jog, sprint, kick, tackle, goalkeeper dive, trap, header,
celebration, and down. Action enums separately cover movement, short pass, through ball,
shot, lob, tackle, goalkeeper dive, trap, and header. Do not interpolate enum values.

### Input records

Each controller contributes 16 float32 words in config order:

```text
0 moveX, 1 moveY, 2 sprint,
3 passHeld, 4 passPressed,
5 throughHeld, 6 throughPressed,
7 shootHeld, 8 shootPressed,
9 lobHeld, 10 lobPressed,
11 tackleHeld, 12 tacklePressed,
13 switchPressed, 14 power, 15 selectedPlayerSlot
```

Movement components are [-1,1], sprint/power and held buttons are [0,1], pressed fields are
step edges, and selected slot is -1 (automatic) or 0–10. Keyboard and Gamepad API adapters
both produce this same representation in Phase 4.

### Reading and interpolation without copies

`getMatchState()` uses `emscripten::val(emscripten::typed_memory_view(kStateWordCount, data))`.
This creates a JS `Float32Array` **view** over Wasm memory; it does not copy/serialize the
state floats. It does create a small JS view object, so call it once and cache it rather
than once per player.

```ts
const header = new DataView(view.buffer, view.byteOffset, view.byteLength);
const currentSlot = header.getUint32(3 * 4, true);
const current = 16 + currentSlot * 544;
const previous = 16 + (1 - currentSlot) * 544;
const alpha = Math.min(1, Math.max(0,
  header.getFloat32(7 * 4, true) / header.getFloat32(6 * 4, true)));
// Lerp positions/velocities; slerp quaternions; select/blend animation by state fields.
// Phase 2's MatchStateView implements these reads and validates the header.
```

Memory rules are part of the ABI:

1. Acquire the view after `initMatch`; treat it as read-only.
2. Wasm memory growth detaches old JavaScript `ArrayBuffer` views. Reacquire whenever
   `view.buffer !== module.HEAPF32.buffer` (or the old view's byte length becomes zero).
3. Preallocate snapshot, input, prediction, mental-image, and event storage during init;
   steady-state `stepSimulation` must not grow the state allocation.
4. Do not retain a view across engine destruction or a reinitialization that reallocates it.
5. Validate magic, schema, slot count, and buffer byte length before reading payloads.

Simulation coordinates are metres/seconds/radians, X along the pitch, Y across, Z up.
Phase 3 maps vectors with `(x,y,z)_sim -> (x,z,-y)_three`. Quaternions must be conjugated
by that same proper basis rotation, not merely component-swapped.

## 7. Phase 1 verification and canonical-match entry criteria

Checks performed for this scaffold:

- portable dependency scan passes;
- native direct smoke compile/run passes;
- native CMake configure and `league_soccer_portable` build pass;
- probe CMake generation emits the intended embind/Emscripten link command;
- full-match configuration fails at the intended dependency gate.

An actual Emscripten `.wasm` link/run still needs to be performed on a machine with emsdk.

Before a real match module can be produced (see `phase-2.md` for current wrapper status):

1. Extraction is complete and `check_headless.py --mode match` passes without exclusions
   being weakened.
2. Existing desktop builds/tests still pass; presentation behavior remains in adapters.
3. A seeded native scenario covers 22 players, ball spin/collisions, AI, input edges, rules,
   and score/phase transitions; the same scenario has a Wasm comparison test.
4. `match_engine.cpp`, `embind.cpp`, and TypeScript declarations implement the contract above;
   this wrapper item is present, but the canonical factory adapter is still required.
5. Native contract tests cover fixed-step accumulation, snapshot toggling, invalid inputs,
   reinitialization, and reader renewal; actual Wasm interpolation/memory-growth/zero-copy
   identity tests still need to run against the canonical module.
6. Simulation events have a consumer design for audio/HUD/rumble before Phase 3 rendering.

Only then should the output be called `league_soccer.js/.wasm` and passed to the Three.js
client. Phases 3 and 4 (renderer, skeletal animation, controls, and HUD) have not been started.
