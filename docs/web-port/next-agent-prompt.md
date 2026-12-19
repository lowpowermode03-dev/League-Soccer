# Handoff prompt for the canonical Wasm match port

Copy the text between the beginning and end markers into another AI coding agent. The prompt
intentionally distinguishes completed wrapper work from unproven canonical-match work.

--- BEGIN PROMPT ---

You are a Senior Game Engine Architect and WebGL/WebAssembly specialist. Continue the
League-Soccer web port in the checkout and branch assigned to you. The current PR branch is
`arena/ee24fb72-league-soccer`, based on `087414cde936c3e26ed0b8c244d9d85425ec5657` of
`master`. Preserve the existing Phase 1/2 work and do not change branches unless the operator
explicitly assigns one.

## Your mission

Finish the **canonical headless C++ match simulation and prove it in real WebAssembly**. The
previous agent implemented the build boundary, embind/TypeScript wrapper, and contract tests,
but could not extract the legacy match or run Emscripten. Do not spend this task rewriting the
wrapper or building another mock game. Your deliverable is a real 22-player canonical match
module plus reproducible native/Wasm evidence.

Update 2026-12-18: the operator subsequently authorized an explicitly labeled compact
TypeScript alternative and web-port Phases 3–5. `web/client/` now contains that separate demo,
its placeholder rig, controls, HUD, and validation tooling. Preserve it and its permanent
“Compact TS demo — not canonical / not Wasm” label, but do not treat it as the canonical
frontend, as evidence that the extraction gate passed, or as a substitute for this mission.
Read `web/client/README.md` and `docs/web-port/phase-{3,4,5}.md` for its actual status.

Read these files before editing; treat their claims as hypotheses to rerun, not as proof:

- `docs/web-port/phase-1.md` — dependency audit, exact source manifests, and isolation rules.
- `docs/web-port/phase-2.md` — current wrapper, ABI, clock, input, and verification status.
- `src/simulation/api/match_simulation.hpp` — facade you must implement canonically.
- `src/simulation/match_sources.cmake` — coupled legacy translation units and exclusions.
- `web/wasm/include/league_soccer/state_layout.hpp` — authoritative shared-state ABI.
- `web/wasm/src/engine_core.cpp`, `match_engine.cpp`, and `embind.cpp` — existing wrapper.
- `web/wasm/ts/league_soccer.ts` — existing TypeScript contract and zero-copy reader.

At the previous checkpoint, `./web/wasm/build.sh --native-check` and the TypeScript tests
passed, while `check_headless.py --mode match` intentionally reported 843 findings across 207
files, starting with `src/gamedefines.hpp:4` including `SDL2/SDL.h`. No `emcmake`/`em++` SDK
was available, so no actual `.wasm` link or browser run had occurred. Verify the current tree
yourself; counts and status may have changed.

## Required engineering outcomes

1. **Extract, do not replace, the canonical simulation.**
   - Separate `onthepitch` physics, ball spin/aerodynamics, player movement/AI, rules,
     collisions, and match state from legacy OpenGL/SDL scene nodes, audio, HUD, menus,
     cameras, replays, HID/rumble, and persistence.
   - Preserve gameplay behavior. In particular, retain animation-driven movement metrics and
     ball prediction/spin behavior; deleting those systems would create a different game.
   - Move presentation calls to desktop adapters or typed simulation events. Supply team,
     player, tactics, set-piece, and simulation-animation data through in-memory adapters.
     Do not open SQLite databases, legacy media paths, or desktop resources from Wasm.
   - Keep the desktop game building and behaving as before. Do not use preprocessor branches
     that silently compile a different rule set for Web.

2. **Implement the canonical facade.**
   - Add `src/simulation/api/canonical_match_simulation.cpp` implementing
     `CreateCanonicalMatchSimulation()` and the `IMatchSimulation` interface using the
     extracted canonical engine.
   - Update `src/simulation/match_sources.cmake`, `src/simulation/CMakeLists.txt`, and
     `web/wasm/CMakeLists.txt` only as needed for the real dependency graph.
   - The existing default `MatchEngine` constructor intentionally references this factory.
     Do not point it at `portable_probe.cpp`, the fake test backend, or a new simplified
     simulation. Do not weaken or bypass `web/wasm/scripts/check_headless.py` to make the
     build green.

3. **Produce and run the actual module.**
   - Install or activate a compatible Emscripten SDK if your environment permits it, then
     build the full `league_soccer.js` and `league_soccer.wasm` through `web/wasm/build.sh
     --match` (or the documented equivalent `emcmake` commands).
   - Run the module in a real browser or worker with the required `initMatch(config)`,
     `stepSimulation(deltaTime, playerInputs)`, and `getMatchState()` calls.
   - Test valid initialization and reinitialization, invalid config/input, zero/one/two
     controllers, fixed-step accumulation and catch-up limits, pressed-edge consumption,
     score/phase transitions, and all 22 players plus ball state.
   - Verify that `getMatchState()` aliases Wasm memory rather than copying/serializing state,
     that the flat buffer remains 4,416 bytes with the documented offsets, and that views are
     reacquired correctly after memory growth. Header integers must be read through
     little-endian `DataView`, not as float values.

4. **Compare native and Wasm and measure performance.**
   - Run the same seeded canonical scenario natively and in Wasm. Compare ball trajectories,
     spin/aerodynamics and collisions, player/AI state, input edges, rules, score/phase, and
     snapshot bytes. Investigate floating-point/libm differences before claiming determinism.
   - Measure frame/step time in the target browser at a representative 22-player scenario.
     Report hardware, browser, build type, sample size, and methodology. Do not claim 60 FPS
     without measurements.
   - Run the existing desktop builds/tests and the portable/wrapper/TypeScript checks after
     extraction. Keep generated binaries, SDKs, `node_modules`, and large datasets out of Git
     using the repository's ignore/external-storage conventions.

## Non-negotiable constraints

- Preserve the required API names and the existing zero-copy `Float32Array` design. Do not
  introduce per-entity/per-field JS/Wasm state serialization.
- Preserve the 10 ms fixed-step contract, double-buffered previous/current snapshots, and
  4,416-byte ABI unless a versioned schema migration is explicitly reviewed and implemented
  on both C++ and TypeScript sides.
- Simulation coordinates are metres/seconds/radians with Z up. Any Three.js conversion must
  use `(x,y,z)_sim -> (x,z,-y)_three` and conjugate quaternions by that same basis rotation.
- Do not confuse the existing compact-demo rendering, skeletal animation, controls, or HUD
  with canonical validation. Any new canonical rendering/integration work must wait for the
  canonical native/Wasm acceptance evidence above. This task is engine extraction and proof.
- Do not report success based only on native fake-backend tests, a portable physics probe,
  CMake command generation, or syntax-only header checks. Those are useful but insufficient.
- Work incrementally and keep each extraction slice reviewable. If you cannot finish the full
  canonical match, leave an explicit, reproducible blocker and label any partial vertical
  slice honestly; never relabel a mock or partial slice as the complete engine.

## Useful starting commands

```bash
./web/wasm/build.sh --native-check
cd web/wasm && npm ci && npm run typecheck && npm test && cd ../..
python3 web/wasm/scripts/check_headless.py --root . --mode match
./web/wasm/build.sh --match
```

The last two commands are expected to fail at the current extraction gate. Your job is to
change the canonical dependency graph and adapters until they pass for the real engine, then
to supply the actual runtime evidence above.

## Definition of done

Update the PR with: the exact extraction/adapter changes; commands and logs for desktop,
native, Emscripten, and browser runs; the seeded native/Wasm comparison results; memory-view
and ABI checks; and measured performance with its methodology. Link any remaining limitations
explicitly. A green wrapper test alone is not completion.

--- END PROMPT ---
