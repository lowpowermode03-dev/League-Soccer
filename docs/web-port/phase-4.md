# Phase 4 — tests, model/ABI validation, and Wasm packaging boundary

**Status: compact-demo checks and packaging mechanics implemented; canonical validation remains blocked.**

## Automated coverage

### Node / Vitest

`web/client/tests/compactEngine.test.ts` and `physicsAndCoordinates.test.ts` cover:

- 1,104-word/4,416-byte state layout, magic/schema/header integers, identical initial slots,
  all 22 player team/slot fields, and ball state.
- Fixed-step accumulation, the 100 ms/ten-step debt cap, pressed-edge latching/consumption,
  malformed/non-finite/unit-bounded input rejection, and deletion behavior.
- Exact repeatability for identical JavaScript input streams.
- Goal/out restart behavior, match phase transitions, vectors, quaternions, and the render basis.
- Reinitialization of both snapshots, zero controllers, two controllers, and active-player
  header behavior.

Latest result: **2 files, 11/11 tests passed**. These tests establish properties of the compact
alternative only; they do not execute the canonical C++ facade.

### Real Chromium / Playwright

Five integration scenarios run against either Vite dev or a production preview:

1. Compact label, rigged glTF notice, two live canvases, advancing ticks, and no browser errors.
2. Keyboard movement/shot charging, camera change, paused tick stability, and resume.
3. A simulated standard gamepad mapping axes/buttons through the same input ABI and charge HUD.
4. Explicit high quality remaining fixed, including with `?adaptive=0`.
5. `?engine=wasm` showing a visible error, no diagnostics substitution, and compact startup only
   after an explicit button click.

Latest result: **5/5 passed against dev (23.2 s)** and **5/5 passed against the production `dist`
preview (19.6 s)**, one worker each. `PLAYWRIGHT_BASE_URL` selects the target. The test config
uses `CHROMIUM_EXECUTABLE_PATH` when supplied, otherwise the dev-only `@sparticuz/chromium`
package. The sandbox's normal Playwright CDN route failed, so Sparticuz Chromium plus extracted
Amazon Linux libraries was used successfully; no browser binary is committed.

This is not physical-gamepad, cross-browser, mobile, accessibility, or hardware-GPU coverage.

### Source-scoped V8 coverage

Latest `npm run test:coverage`: **45.07% statements, 76.44% branches, 79.22% functions,
45.07% lines** across included client source. `compactEngine.ts` itself reported 88.97%
statements, 75.78% branches, and 94.11% functions. Browser-only input/render/UI paths are not
merged into this Node report, so the aggregate is not a claim that those paths are untested;
their executed smoke coverage is listed above. Coverage HTML is ignored.

## Model validation

Every production prebuild regenerates the deterministic placeholder and runs the Khronos
validator. Latest result: **0 errors/warnings/infos/hints**, 10 animations, 336 vertices,
66,850 bytes. This validates glTF structure, not visual fidelity or canonical animation
behavior. The vertex-color draw merge happens at runtime after loading and does not modify the
validated source asset.

## ABI contract

The client re-exports the Phase 2 `web/wasm/ts/league_soccer.ts` definitions rather than
inventing a second layout. The current contract remains:

- 16 header words, 16 ball words, 24 words/player, 22 players.
- 544 words/slot, two slots, 1,104 words/4,416 bytes.
- Slot offset `16 + slot * 544`; slot 1 begins at word 560.
- Sixteen input words/controller, maximum two controllers.
- Header integers read as little-endian `DataView` values, never as floats.
- Fixed step 0.01 s, maximum 0.1 s/ten steps of debt, and latched pressed edges.

No real Wasm memory aliasing/growth test has occurred because no real module was built. Compact
buffer tests must not be presented as proof of Wasm zero-copy behavior.

## Canonical Wasm packaging mechanics

`npm run package:wasm -- --source /absolute/path/to/dist` requires non-empty
`league_soccer.js` and `league_soccer.wasm`, checks the Wasm magic header and `MatchEngine`
registration, rejects probe/unrelated artifacts, and copies the exact pair into ignored
`web/client/public/wasm/`. The no-argument/missing-artifact path was rejected as intended.
A `/tmp` fixture pair tested copy/compare mechanics successfully; **that fixture was not an
engine and was not loaded as canonical validation**.

After a genuine canonical Emscripten build exists:

```bash
cd web/client
npm run package:wasm -- --source /absolute/path/to/web/wasm/build/match/Release/dist
npm run build
```

Packaging alone still does not prove canonical behavior. Native/Wasm scenario comparison,
browser initialization, memory-growth/view reacquisition, zero-copy checks, and performance
validation remain required.

## Current canonical blockers

- Full-match dependency scan last reported **843 findings across 207 files**.
- `CreateCanonicalMatchSimulation()` is not implemented by an extracted canonical engine.
- No Emscripten SDK/toolchain was available; no real `.wasm` link or browser execution occurred.
- The earlier `./emsdk install latest` route failed. The inspected npm `emsdk@0.4.0` is only a
  downloader using the same blocked Google Storage base, not a bundled alternative toolchain;
  registry/published-version evidence did not provide a viable new route.
- `web/wasm/scripts/check_headless.py` and the canonical factory gate must not be weakened or
  bypassed with the compact engine, a probe, or a fake backend.

Use `next-agent-prompt.md` for the canonical extraction mission and acceptance evidence.
