#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstdlib>

#include "base/geometry/line.hpp"
#include "base/math/quaternion.hpp"
#include "base/math/vector3.hpp"
#include "league_soccer/state_layout.hpp"
#include "misc/hungarian.h"
#include "onthepitch/ballphysics.hpp"
#include "onthepitch/matchclock.hpp"

namespace {

bool Near(float left, float right, float epsilon = 1e-4f) {
  return std::fabs(left - right) <= epsilon;
}

void TestMathAndGeometry() {
  const blunted::Vector3 cross = blunted::Vector3(1, 0, 0).GetCrossProduct(
      blunted::Vector3(0, 1, 0));
  assert(Near(cross.coords[2], 1.0f));

  blunted::Quaternion rotation;
  rotation.SetAngleAxis(blunted::pi * 0.5f, blunted::Vector3(0, 0, 1));
  assert(Near(rotation.GetMagnitude(), 1.0f));

  blunted::Line line(blunted::Vector3(0, 0, 0), blunted::Vector3(2, 0, 0));
  float along = 0.0f;
  const float distance = line.GetDistanceToPoint(blunted::Vector3(1, 1, 0), along);
  assert(Near(distance, 1.0f));
  assert(Near(along, 0.5f));
}

void TestBallPhysics() {
  BallPhysicsState dry{blunted::Vector3(0, 0, 0.11f), blunted::Vector3(12, 0, 0)};
  BallPhysicsState wet = dry;
  BallPhysicsConfig dryConfig;
  BallPhysicsConfig wetConfig;
  wetConfig.wetness = 1.0f;
  ApplyBallMotionForces(dry, dryConfig, 0.1f);
  ApplyBallMotionForces(wet, wetConfig, 0.1f);
  assert(dry.momentum.GetLength() < 12.0f);
  assert(wet.momentum.GetLength() > dry.momentum.GetLength());
}

void TestClockAndAssignment() {
  MatchClock clock;
  assert(clock.phase == e_MatchPhaseSimple_PreMatch);
  clock.startMatch();
  clock.tick(10);
  assert(clock.phase == e_MatchPhaseSimple_1stHalf);
  assert(clock.totalElapsed_ms() == 10);

  int costs[] = {1, 5, 4, 2};
  int** matrix = array_to_matrix(costs, 2, 2);
  hungarian_problem_t problem{};
  assert(hungarian_init(&problem, matrix, 2, 2, HUNGARIAN_MODE_MINIMIZE_COST) == 2);
  for (int row = 0; row < 2; ++row)
    std::free(matrix[row]);
  std::free(matrix);
  assert(hungarian_solve(&problem) == 3);
  assert(problem.assignment[0][0] == HUNGARIAN_ASSIGNED);
  assert(problem.assignment[1][1] == HUNGARIAN_ASSIGNED);
  hungarian_free(&problem);
}

}  // namespace

int main() {
  static_assert(league_soccer::wasm::kStateByteCount == 4416u);
  static_assert(league_soccer::wasm::kInputWordsPerController == 16u);
  TestMathAndGeometry();
  TestBallPhysics();
  TestClockAndAssignment();
  std::puts("Portable native smoke test passed.");
  return 0;
}
