#include <cstring>

#include <emscripten/bind.h>

#include "league_soccer/match_engine.hpp"

EMSCRIPTEN_BINDINGS(league_soccer_match) {
  emscripten::class_<league_soccer::wasm::MatchEngine>("MatchEngine")
      .constructor<>()
      .function("initMatch", &league_soccer::wasm::MatchEngine::initMatch)
      .function("stepSimulation", &league_soccer::wasm::MatchEngine::stepSimulation)
      .function("getMatchState", &league_soccer::wasm::MatchEngine::getMatchState)
      .function("getControllerCount", &league_soccer::wasm::MatchEngine::getControllerCount)
      .function("isInitialized", &league_soccer::wasm::MatchEngine::isInitialized);
}
