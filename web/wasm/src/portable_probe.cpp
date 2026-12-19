#include <emscripten/bind.h>

#include "league_soccer/state_layout.hpp"
#include "onthepitch/ballphysics.hpp"
#include "onthepitch/matchclock.hpp"

namespace {

float ProbeBallSpeedAfterOneTick(float initialSpeed) {
  BallPhysicsState state{blunted::Vector3(0.0f, 0.0f, 0.11f),
                         blunted::Vector3(initialSpeed, 0.0f, 0.0f)};
  const BallPhysicsConfig config;
  ApplyBallMotionForces(state, config, league_soccer::wasm::kFixedDeltaSeconds);
  return state.momentum.GetLength();
}

int ProbeMatchPhaseAfterTenMs() {
  MatchClock clock;
  clock.startMatch();
  clock.tick(10);
  return static_cast<int>(clock.phase);
}

}  // namespace

EMSCRIPTEN_BINDINGS(league_soccer_portable_probe) {
  emscripten::function("probeBallSpeedAfterOneTick", &ProbeBallSpeedAfterOneTick);
  emscripten::function("probeMatchPhaseAfterTenMs", &ProbeMatchPhaseAfterTenMs);
}
