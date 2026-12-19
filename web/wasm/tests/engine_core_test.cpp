#include <array>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <iostream>
#include <limits>
#include <memory>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

#include "league_soccer/engine_core.hpp"

namespace {

using league_soccer::simulation::IMatchSimulation;
using league_soccer::simulation::MatchConfig;
using league_soccer::simulation::MatchSnapshot;
using league_soccer::wasm::EngineCore;

void Check(bool condition, const std::string& message) {
  if (!condition) {
    throw std::runtime_error(message);
  }
}

void Near(float actual, float expected, const std::string& message, float epsilon = 1e-5f) {
  Check(std::fabs(actual - expected) <= epsilon,
        message + ": expected " + std::to_string(expected) + ", got " + std::to_string(actual));
}

template <typename T>
T HeaderWord(const float* state, std::uint32_t word) {
  T value{};
  static_assert(sizeof(T) == sizeof(float), "Unexpected header word type");
  std::memcpy(&value, state + word, sizeof(value));
  return value;
}

MatchConfig MakeConfig(std::size_t controllerCount = 1) {
  MatchConfig config;
  config.seed = 42;
  config.durationMinutes = 90.0f;
  config.wind = {0.0f, 0.0f, 0.0f};
  config.wetness = 0.25f;
  for (std::size_t team = 0; team < 2; ++team) {
    config.teams[team].id = team == 0 ? "home" : "away";
    for (std::size_t player = 0; player < league_soccer::simulation::kPlayersPerTeam; ++player) {
      auto& dto = config.teams[team].players[player];
      dto.id = std::to_string(team) + ":" + std::to_string(player);
      dto.role = player == 0 ? "GK" : "DEF";
      dto.goalkeeper = player == 0;
    }
  }
  for (std::size_t index = 0; index < controllerCount; ++index) {
    config.controllers.push_back({static_cast<std::int32_t>(index % 2), -1});
  }
  config.animationPack = {1, 0, 0, 0};
  return config;
}

MatchSnapshot MakeSnapshot() {
  MatchSnapshot snapshot;
  snapshot.phase = league_soccer::wasm::MatchPhaseFirstHalf;
  snapshot.activePlayerIndex = 0;
  snapshot.possessionTeam = 0;
  snapshot.flags = league_soccer::wasm::MatchFlagInPlay;
  snapshot.ball.position = {1.0f, 2.0f, 0.11f};
  snapshot.ball.velocity = {3.0f, 4.0f, 0.0f};
  snapshot.ball.angularVelocity = {0.0f, 0.0f, 5.0f};
  for (std::size_t index = 0; index < snapshot.players.size(); ++index) {
    auto& player = snapshot.players[index];
    player.position = {static_cast<float>(index), 1.0f, 0.0f};
    player.velocity = {0.5f, 0.0f, 0.0f};
    player.animationState = league_soccer::wasm::AnimationJog;
    player.previousAnimationState = league_soccer::wasm::AnimationIdle;
    player.animationBlend = 0.5f;
    player.stamina = 0.75f;
    player.speed = 0.5f;
    player.controlled = index == 0;
    player.hasBall = index == 0;
  }
  return snapshot;
}

class FakeSimulation final : public IMatchSimulation {
 public:
  void initialize(const MatchConfig& config) override {
    this->config = config;
    state = MakeSnapshot();
    steps = 0;
    passEdges.clear();
  }

  void step(const float* inputs, std::size_t controllerCount) override {
    Check(controllerCount == config.controllers.size(), "Fake received wrong controller count");
    ++steps;
    if (controllerCount != 0) {
      passEdges.push_back(inputs[league_soccer::wasm::InputPassPressed]);
    }
    state.ball.position.x += 1.0f;
    state.ball.velocity.x += 0.25f;
    for (auto& player : state.players) {
      player.position.x += 0.1f;
    }
  }

  const MatchSnapshot& snapshot() const override { return state; }

  MatchConfig config;
  MatchSnapshot state = MakeSnapshot();
  std::size_t steps = 0;
  std::vector<float> passEdges;
};

struct Fixture {
  Fixture() : core([this]() -> std::unique_ptr<IMatchSimulation> {
    auto candidate = std::make_unique<FakeSimulation>();
    observed = candidate.get();
    return candidate;
  }) {}

  EngineCore core;
  FakeSimulation* observed = nullptr;
};

std::array<float, league_soccer::wasm::kMaxInputWordCount> MakeInputs(std::size_t controllers) {
  std::array<float, league_soccer::wasm::kMaxInputWordCount> inputs{};
  for (std::size_t controller = 0; controller < controllers; ++controller) {
    inputs[controller * league_soccer::wasm::kInputWordsPerController +
           league_soccer::wasm::InputSelectedPlayerSlot] = -1.0f;
  }
  return inputs;
}

template <typename Exception, typename Callback>
void ExpectThrow(Callback&& callback, const std::string& message) {
  bool threw = false;
  try {
    callback();
  } catch (const Exception&) {
    threw = true;
  }
  Check(threw, message);
}

void TestInitializationAndLayout() {
  Fixture fixture;
  Check(!fixture.core.isInitialized(), "Engine starts uninitialized");
  fixture.core.initMatch(MakeConfig());
  Check(fixture.core.isInitialized(), "Engine initializes");
  Check(fixture.core.getControllerCount() == 1, "Controller count is published");
  Check(fixture.observed != nullptr && fixture.observed->steps == 0,
        "Initialization does not advance the simulation");

  const float* state = fixture.core.stateData();
  Check(HeaderWord<std::uint32_t>(state, league_soccer::wasm::HeaderMagic) ==
            league_soccer::wasm::kStateMagic,
        "Magic is encoded as an integer header word");
  Check(HeaderWord<std::uint32_t>(state, league_soccer::wasm::HeaderSchemaVersion) == 1,
        "Schema version is published");
  Check(HeaderWord<std::uint32_t>(state, league_soccer::wasm::HeaderTick) == 0,
        "Initial tick is zero");
  Check(HeaderWord<std::uint32_t>(state, league_soccer::wasm::HeaderCurrentSlot) == 0,
        "Initial current slot is zero");
  Check(HeaderWord<std::uint32_t>(state, league_soccer::wasm::HeaderSlotWordCount) ==
            league_soccer::wasm::kSlotWords,
        "Slot size is published");
  Check(HeaderWord<std::int32_t>(state, league_soccer::wasm::HeaderControllerCount) == 1,
        "Header controller count is signed integer data");
  Near(state[league_soccer::wasm::HeaderFixedDeltaSeconds], 0.01f, "Fixed delta");

  const std::uint32_t firstPlayer = league_soccer::wasm::PlayerOffsetWords(0, 0);
  const std::uint32_t lastPlayer = league_soccer::wasm::PlayerOffsetWords(0, 21);
  Check(firstPlayer == 32u && lastPlayer == 536u, "Player offsets match the ABI");
  Near(state[league_soccer::wasm::SlotOffsetWords(0) + league_soccer::wasm::BallPositionX],
       1.0f, "Initial ball position");
  Near(state[lastPlayer + league_soccer::wasm::PlayerPositionX], 21.0f,
       "Last player is present");
  Near(state[lastPlayer + league_soccer::wasm::PlayerTeamId], 1.0f, "Last player team");
  Near(state[lastPlayer + league_soccer::wasm::PlayerSlot], 10.0f, "Last player slot");
  for (std::uint32_t word = 0; word < league_soccer::wasm::kSlotWords; ++word) {
    Near(state[league_soccer::wasm::SlotOffsetWords(0) + word],
         state[league_soccer::wasm::SlotOffsetWords(1) + word],
         "Initial snapshots are identical");
  }
}

void TestFixedStepsSnapshotsAndEdges() {
  Fixture fixture;
  fixture.core.initMatch(MakeConfig());
  auto inputs = MakeInputs(1);
  const std::size_t words = league_soccer::wasm::kInputWordsPerController;
  const float* state = fixture.core.stateData();

  inputs[league_soccer::wasm::InputPassPressed] = 1.0f;
  auto result = fixture.core.stepSimulation(0.005f, inputs.data(), words);
  Check(result.fixedSteps == 0 && !result.consumedInputEdges,
        "A fractional step does no work");
  Near(inputs[league_soccer::wasm::InputPassPressed], 1.0f,
       "An unconsumed edge remains latched");
  Check(fixture.observed->steps == 0, "Backend is not called before a full step");

  // Even if JS clears its copy too early, the wrapper retains the edge until
  // the next actual fixed step.
  inputs[league_soccer::wasm::InputPassPressed] = 0.0f;
  result = fixture.core.stepSimulation(0.005f, inputs.data(), words);
  Check(result.fixedSteps == 1 && result.consumedInputEdges, "One fixed step runs");
  Check(fixture.observed->steps == 1 && fixture.observed->passEdges.at(0) == 1.0f,
        "The latched edge reaches exactly one backend step");
  Near(inputs[league_soccer::wasm::InputPassPressed], 0.0f, "Consumed edge is cleared");
  Check(HeaderWord<std::uint32_t>(state, league_soccer::wasm::HeaderTick) == 1,
        "Tick advances");
  Check(HeaderWord<std::uint32_t>(state, league_soccer::wasm::HeaderCurrentSlot) == 1,
        "Current slot toggles");
  Near(state[league_soccer::wasm::HeaderCurrentTimeSeconds], 0.01f, "Current time");
  Near(state[league_soccer::wasm::HeaderPreviousTimeSeconds], 0.0f, "Previous time");
  Near(state[league_soccer::wasm::SlotOffsetWords(1) + league_soccer::wasm::BallPositionX],
       2.0f, "New snapshot is written to the older slot");
  Near(state[league_soccer::wasm::SlotOffsetWords(0) + league_soccer::wasm::BallPositionX],
       1.0f, "Previous snapshot remains available");

  inputs[league_soccer::wasm::InputPassPressed] = 1.0f;
  result = fixture.core.stepSimulation(0.025f, inputs.data(), words);
  Check(result.fixedSteps == 2, "Two fixed steps run from 25 ms");
  Check(fixture.observed->passEdges.at(1) == 1.0f &&
            fixture.observed->passEdges.at(2) == 0.0f,
        "An edge is not repeated on the second fixed step");
  Check(HeaderWord<std::uint32_t>(state, league_soccer::wasm::HeaderTick) == 3,
        "Tick includes both fixed steps");
  Near(state[league_soccer::wasm::HeaderAccumulatorSeconds], 0.005f,
       "Fractional remainder is published");

  result = fixture.core.stepSimulation(1.0f, inputs.data(), words);
  Check(result.fixedSteps == EngineCore::kMaxFixedStepsPerCall,
        "A suspended frame is capped at ten steps");
  Check(fixture.observed->steps == 13, "Catch-up does not spiral");
  Near(state[league_soccer::wasm::HeaderAccumulatorSeconds], 0.0f,
       "Capped frame debt is discarded");
}

void TestZeroControllers() {
  Fixture fixture;
  fixture.core.initMatch(MakeConfig(0));
  Check(fixture.core.getControllerCount() == 0, "Zero-controller config is accepted");
  auto inputs = MakeInputs(0);
  const auto result = fixture.core.stepSimulation(0.01f, inputs.data(), 0);
  Check(result.fixedSteps == 1 && fixture.observed->steps == 1,
        "Zero-controller match advances with an empty input buffer");
  ExpectThrow<std::invalid_argument>([&]() {
    fixture.core.stepSimulation(0.01f, inputs.data(), 1);
  }, "Zero-controller match rejects non-empty input");
  ExpectThrow<std::invalid_argument>([&]() {
    fixture.core.initMatch(MakeConfig(3));
  }, "More than two controllers are rejected");
}

void TestValidationAndReinitialization() {
  Fixture fixture;
  ExpectThrow<std::logic_error>([&]() {
    auto inputs = MakeInputs(1);
    fixture.core.stepSimulation(0.01f, inputs.data(), league_soccer::wasm::kInputWordsPerController);
  }, "Stepping before initialization throws");

  fixture.core.initMatch(MakeConfig());
  auto invalidConfig = MakeConfig();
  invalidConfig.teams[0].players[0].formationPosition.x =
      std::numeric_limits<float>::quiet_NaN();
  ExpectThrow<std::invalid_argument>([&]() {
    fixture.core.initMatch(invalidConfig);
  }, "Non-finite native config values throw");
  auto inputs = MakeInputs(1);
  const std::size_t words = league_soccer::wasm::kInputWordsPerController;
  ExpectThrow<std::invalid_argument>([&]() {
    fixture.core.stepSimulation(-0.01f, inputs.data(), words);
  }, "Negative delta throws");
  ExpectThrow<std::invalid_argument>([&]() {
    fixture.core.stepSimulation(std::numeric_limits<float>::quiet_NaN(), inputs.data(), words);
  }, "NaN delta throws");
  ExpectThrow<std::invalid_argument>([&]() {
    fixture.core.stepSimulation(0.01f, inputs.data(), words - 1);
  }, "Wrong input length throws");

  inputs[league_soccer::wasm::InputMoveX] = 1.0f;
  inputs[league_soccer::wasm::InputMoveY] = 1.0f;
  ExpectThrow<std::invalid_argument>([&]() {
    fixture.core.stepSimulation(0.01f, inputs.data(), words);
  }, "Non-unit movement throws");
  inputs = MakeInputs(1);
  inputs[league_soccer::wasm::InputShootPressed] = 0.5f;
  ExpectThrow<std::invalid_argument>([&]() {
    fixture.core.stepSimulation(0.01f, inputs.data(), words);
  }, "Fractional pressed edge throws");
  inputs = MakeInputs(1);
  inputs[league_soccer::wasm::InputSelectedPlayerSlot] = 1.5f;
  ExpectThrow<std::invalid_argument>([&]() {
    fixture.core.stepSimulation(0.01f, inputs.data(), words);
  }, "Fractional player selection throws");

  const float* allocation = fixture.core.stateData();
  fixture.core.initMatch(MakeConfig(2));
  Check(fixture.core.stateData() == allocation, "Reinitialization keeps the state allocation");
  Check(fixture.core.getControllerCount() == 2, "Reinitialization updates controllers");
  Check(HeaderWord<std::uint32_t>(allocation, league_soccer::wasm::HeaderTick) == 0,
        "Reinitialization resets the clock");
  auto twoInputs = MakeInputs(2);
  const auto result = fixture.core.stepSimulation(
      0.01f, twoInputs.data(), 2 * league_soccer::wasm::kInputWordsPerController);
  Check(result.fixedSteps == 1, "Two-controller input is accepted");
}

}  // namespace

int main() {
  try {
    TestInitializationAndLayout();
    TestFixedStepsSnapshotsAndEdges();
    TestZeroControllers();
    TestValidationAndReinitialization();
    std::cout << "Phase 2 engine-core contract tests passed (fake backend only).\n";
    return 0;
  } catch (const std::exception& error) {
    std::cerr << "Phase 2 engine-core contract test failed: " << error.what() << '\n';
    return 1;
  }
}
