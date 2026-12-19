#ifndef LEAGUE_SOCCER_WASM_MATCH_ENGINE_HPP
#define LEAGUE_SOCCER_WASM_MATCH_ENGINE_HPP

#include <cstring>

#include <emscripten/val.h>

#include <cstdint>
#include <memory>

#include "league_soccer/state_layout.hpp"

namespace league_soccer::wasm {

// Embind adapter for the portable EngineCore. The default constructor selects
// the extracted canonical simulation factory; it never selects a probe/fake
// backend. The full-match CMake target remains dependency-gated until that
// factory and its canonical implementation are available.
class MatchEngine {
 public:
  MatchEngine();
  ~MatchEngine();

  MatchEngine(const MatchEngine&) = delete;
  MatchEngine& operator=(const MatchEngine&) = delete;

  // Reads a plain JS configuration object once. Team/player DTOs, tactics,
  // set pieces and simulation animation metrics are supplied in memory; the
  // core must not open SQLite databases or legacy media paths.
  void initMatch(emscripten::val config);

  // deltaTimeSeconds is render-frame time. The implementation accumulates it
  // and runs deterministic 10 ms fixed steps, capped at 100 ms of frame debt.
  // playerInputs is a Float32Array using InputWord records above. Pressed
  // edges are latched until a fixed step and cleared in this array on use.
  void stepSimulation(float deltaTimeSeconds, emscripten::val playerInputs);

  // Returns a Float32Array view over kStateWordCount floats in Wasm memory.
  // No state floats are copied or serialized. The view must be treated as
  // read-only and reacquired whenever Wasm memory growth detaches its buffer.
  emscripten::val getMatchState();

  std::uint32_t getControllerCount() const;
  bool isInitialized() const;

 private:
  struct Impl;
  std::unique_ptr<Impl> impl_;
};

}  // namespace league_soccer::wasm

#endif  // LEAGUE_SOCCER_WASM_MATCH_ENGINE_HPP
