#include "league_soccer/engine_core.hpp"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <limits>
#include <map>
#include <stdexcept>
#include <string>

namespace league_soccer::wasm {
namespace {

using simulation::MatchConfig;
using simulation::MatchSnapshot;

constexpr std::uint64_t kNanosecondsPerSecond = 1000000000ULL;
constexpr std::uint64_t kFixedStepNanoseconds = 10000000ULL;
constexpr std::uint64_t kMaxAccumulatorNanoseconds = 100000000ULL;
constexpr double kFixedStepSeconds = 0.01;

float CheckedFloat(float value, const char* field) {
  if (!std::isfinite(value)) {
    throw std::runtime_error(std::string("Non-finite simulation snapshot field: ") + field);
  }
  return value;
}

void StoreFloat(float* state, std::uint32_t word, float value) {
  state[word] = value;
}

void StoreUint32(float* state, std::uint32_t word, std::uint32_t value) {
  static_assert(sizeof(value) == sizeof(float), "Header word size mismatch");
  std::memcpy(state + word, &value, sizeof(value));
}

void StoreInt32(float* state, std::uint32_t word, std::int32_t value) {
  static_assert(sizeof(value) == sizeof(float), "Header word size mismatch");
  std::memcpy(state + word, &value, sizeof(value));
}

void ValidatePlayerConfig(const simulation::PlayerConfig& player) {
  if (!std::isfinite(player.formationPosition.x) ||
      !std::isfinite(player.formationPosition.y) ||
      !std::isfinite(player.formationPosition.z)) {
    throw std::invalid_argument("Player formationPosition must be finite");
  }
  for (const auto& attribute : player.attributes) {
    if (!std::isfinite(attribute.second)) {
      throw std::invalid_argument("Player attributes must be finite");
    }
  }
}

void ValidateMap(const std::map<std::string, float>& values, const char* field) {
  for (const auto& value : values) {
    if (!std::isfinite(value.second)) {
      throw std::invalid_argument(std::string(field) + " must be finite");
    }
  }
}

void ValidateConfig(const MatchConfig& config) {
  if (!std::isfinite(config.durationMinutes) || config.durationMinutes <= 0.0f) {
    throw std::invalid_argument("durationMinutes must be finite and greater than zero");
  }
  if (!std::isfinite(config.wetness) || config.wetness < 0.0f || config.wetness > 1.0f) {
    throw std::invalid_argument("wetness must be in [0,1]");
  }
  if (!std::isfinite(config.wind.x) || !std::isfinite(config.wind.y) ||
      !std::isfinite(config.wind.z)) {
    throw std::invalid_argument("wind must contain finite values");
  }
  for (const auto& team : config.teams) {
    for (const auto& player : team.players) {
      ValidatePlayerConfig(player);
    }
    for (const auto& player : team.substitutes) {
      ValidatePlayerConfig(player);
    }
    ValidateMap(team.tactics, "Team tactics");
    ValidateMap(team.setPieces, "Team setPieces");
  }
  if (config.controllers.size() > kMaxControllers) {
    throw std::invalid_argument("At most two controllers are supported");
  }
  for (const auto& controller : config.controllers) {
    if (controller.team != 0 && controller.team != 1) {
      throw std::invalid_argument("Controller team must be 0 or 1");
    }
    if (controller.playerSlot < -1 || controller.playerSlot >= 11) {
      throw std::invalid_argument("Controller playerSlot must be -1 or 0..10");
    }
  }
}

void ValidateSnapshot(const MatchSnapshot& snapshot) {
  if (snapshot.activePlayerIndex < -1 ||
      snapshot.activePlayerIndex >= static_cast<std::int32_t>(kPlayerCount)) {
    throw std::runtime_error("Snapshot activePlayerIndex is outside -1..21");
  }
  if (snapshot.possessionTeam < -1 || snapshot.possessionTeam > 1) {
    throw std::runtime_error("Snapshot possessionTeam is outside -1..1");
  }

  const auto checkVec3 = [](const simulation::Vec3& value, const char* field) {
    CheckedFloat(value.x, field);
    CheckedFloat(value.y, field);
    CheckedFloat(value.z, field);
  };
  const auto checkQuaternion = [](const simulation::Quaternion& value, const char* field) {
    CheckedFloat(value.x, field);
    CheckedFloat(value.y, field);
    CheckedFloat(value.z, field);
    CheckedFloat(value.w, field);
  };

  checkVec3(snapshot.ball.position, "ball.position");
  checkQuaternion(snapshot.ball.orientation, "ball.orientation");
  checkVec3(snapshot.ball.velocity, "ball.velocity");
  checkVec3(snapshot.ball.angularVelocity, "ball.angularVelocity");
  for (std::size_t index = 0; index < snapshot.players.size(); ++index) {
    const auto& player = snapshot.players[index];
    checkVec3(player.position, "player.position");
    checkQuaternion(player.orientation, "player.orientation");
    checkVec3(player.velocity, "player.velocity");
    CheckedFloat(player.animationBlend, "player.animationBlend");
    CheckedFloat(player.animationTimeSeconds, "player.animationTimeSeconds");
    CheckedFloat(player.actionTimeSeconds, "player.actionTimeSeconds");
    CheckedFloat(player.stamina, "player.stamina");
    CheckedFloat(player.speed, "player.speed");
  }
}

bool IsPressedWord(std::uint32_t word) {
  return IsPressedInputWord(word);
}

}  // namespace

EngineCore::EngineCore(BackendFactory factory) : factory_(std::move(factory)) {
  if (!factory_) {
    throw std::invalid_argument("EngineCore requires a simulation backend factory");
  }
}

void EngineCore::initMatch(const MatchConfig& config) {
  ValidateConfig(config);
  initialized_ = false;

  auto candidate = factory_();
  if (!candidate) {
    throw std::runtime_error("The simulation backend factory returned null");
  }
  candidate->initialize(config);
  ValidateSnapshot(candidate->snapshot());

  simulation_ = std::move(candidate);
  controllerCount_ = static_cast<std::uint32_t>(config.controllers.size());
  currentSlot_ = 0;
  tick_ = 0;
  currentTimeSeconds_ = 0.0;
  previousTimeSeconds_ = 0.0;
  accumulatorNanoseconds_ = 0;
  inputScratch_.fill(0.0f);
  latchedInputEdges_.fill(0.0f);
  state_.fill(0.0f);

  // Initialization publishes identical snapshots so interpolation is stable
  // before the first fixed step. No JS copy of the previous frame is needed.
  writeSnapshot(0, simulation_->snapshot());
  writeSnapshot(1, simulation_->snapshot());
  writeHeader();
  initialized_ = true;
}

EngineCore::StepResult EngineCore::stepSimulation(float deltaTimeSeconds, float* playerInputs,
                                                   std::size_t inputWordCount) {
  if (!initialized_ || !simulation_) {
    throw std::logic_error("initMatch must succeed before stepSimulation");
  }
  if (!std::isfinite(deltaTimeSeconds) || deltaTimeSeconds < 0.0f) {
    throw std::invalid_argument("deltaTimeSeconds must be finite and non-negative");
  }
  if (inputWordCount > kMaxInputWordCount) {
    throw std::invalid_argument("Input buffer exceeds the two-controller ABI");
  }
  if (inputWordCount != static_cast<std::size_t>(controllerCount_) * kInputWordsPerController) {
    throw std::invalid_argument("Input length must equal controllerCount * 16");
  }
  if (inputWordCount != 0 && playerInputs == nullptr) {
    throw std::invalid_argument("A non-empty input buffer requires a valid pointer");
  }
  validateInputs(playerInputs, inputWordCount);

  // Cap total frame debt, including an earlier fractional-step remainder.
  // This bounds work to ten 10 ms steps even after a suspended tab resumes.
  const double clampedDelta = std::min(static_cast<double>(deltaTimeSeconds),
                                       static_cast<double>(kMaxFrameDeltaSeconds));
  const auto deltaNanoseconds = static_cast<std::uint64_t>(
      std::llround(clampedDelta * static_cast<double>(kNanosecondsPerSecond)));
  const std::uint64_t boundedDelta =
      std::min(deltaNanoseconds, kMaxAccumulatorNanoseconds);
  if (boundedDelta >= kMaxAccumulatorNanoseconds - accumulatorNanoseconds_) {
    accumulatorNanoseconds_ = kMaxAccumulatorNanoseconds;
  } else {
    accumulatorNanoseconds_ += boundedDelta;
  }

  if (inputWordCount != 0) {
    std::copy(playerInputs, playerInputs + inputWordCount, inputScratch_.begin());
  }
  // Pressed edges are latched by the wrapper as well as by the JS input
  // adapter. Thus a render frame with no fixed step cannot drop a short click.
  for (std::size_t controller = 0; controller < controllerCount_; ++controller) {
    const std::size_t base = controller * kInputWordsPerController;
    for (std::uint32_t word = 0; word < kInputWordsPerController; ++word) {
      if (IsPressedWord(word)) {
        inputScratch_[base + word] =
            std::max(inputScratch_[base + word], latchedInputEdges_[base + word]);
      }
    }
  }

  StepResult result;
  while (accumulatorNanoseconds_ >= kFixedStepNanoseconds &&
         result.fixedSteps < kMaxFixedStepsPerCall) {
    simulation_->step(inputScratch_.data(), controllerCount_);
    accumulatorNanoseconds_ -= kFixedStepNanoseconds;
    ++result.fixedSteps;
    ++tick_;
    previousTimeSeconds_ = static_cast<double>(tick_ - 1u) * kFixedStepSeconds;
    currentTimeSeconds_ = static_cast<double>(tick_) * kFixedStepSeconds;

    const std::uint32_t nextSlot = 1u - currentSlot_;
    ValidateSnapshot(simulation_->snapshot());
    writeSnapshot(nextSlot, simulation_->snapshot());
    currentSlot_ = nextSlot;

    if (result.fixedSteps == 1u) {
      // A pressed edge belongs to exactly one simulation step, even when this
      // render call executes several fixed steps.
      clearPressedEdges(inputScratch_);
      latchedInputEdges_.fill(0.0f);
      result.consumedInputEdges = true;
    }
    writeHeader();
  }

  // The accumulator cap normally makes this unreachable; retain the guard so
  // future clock changes cannot reintroduce an unbounded catch-up loop.
  if (result.fixedSteps == kMaxFixedStepsPerCall &&
      accumulatorNanoseconds_ >= kFixedStepNanoseconds) {
    accumulatorNanoseconds_ = 0;
  }

  if (result.fixedSteps == 0u) {
    for (std::size_t controller = 0; controller < controllerCount_; ++controller) {
      const std::size_t base = controller * kInputWordsPerController;
      for (std::uint32_t word = 0; word < kInputWordsPerController; ++word) {
        if (IsPressedWord(word)) {
          latchedInputEdges_[base + word] = inputScratch_[base + word];
        }
      }
    }
  } else {
    // Return consumed edges to the caller's reusable input array. The embind
    // adapter mirrors only these words back to JavaScript, not match state.
    for (std::size_t controller = 0; controller < controllerCount_; ++controller) {
      const std::size_t base = controller * kInputWordsPerController;
      for (std::uint32_t word = 0; word < kInputWordsPerController; ++word) {
        if (IsPressedWord(word)) {
          playerInputs[base + word] = inputScratch_[base + word];
        }
      }
    }
  }
  writeHeader();
  return result;
}

void EngineCore::validateInputs(const float* inputs, std::size_t inputWordCount) const {
  for (std::size_t controller = 0; controller < controllerCount_; ++controller) {
    const std::size_t base = controller * kInputWordsPerController;
    for (std::uint32_t word = 0; word < kInputWordsPerController; ++word) {
      if (!std::isfinite(inputs[base + word])) {
        throw std::invalid_argument("Input words must be finite");
      }
    }

    const float moveX = inputs[base + InputMoveX];
    const float moveY = inputs[base + InputMoveY];
    if (moveX < -1.0f || moveX > 1.0f || moveY < -1.0f || moveY > 1.0f ||
        moveX * moveX + moveY * moveY > 1.0001f) {
      throw std::invalid_argument("Movement must be a unit-bounded analog vector");
    }

    const std::uint32_t rangedWords[] = {InputSprint,      InputPassHeld, InputThroughHeld,
                                         InputShootHeld,   InputLobHeld,  InputTackleHeld,
                                         InputPower};
    for (const std::uint32_t word : rangedWords) {
      const float value = inputs[base + word];
      if (value < 0.0f || value > 1.0f) {
        throw std::invalid_argument("Held, sprint, and power inputs must be in [0,1]");
      }
    }
    for (std::uint32_t word = 0; word < kInputWordsPerController; ++word) {
      if (IsPressedWord(word)) {
        const float value = inputs[base + word];
        if (value != 0.0f && value != 1.0f) {
          throw std::invalid_argument("Pressed inputs must be exactly 0 or 1");
        }
      }
    }
    const float selected = inputs[base + InputSelectedPlayerSlot];
    if (selected < -1.0f || selected > 10.0f || std::floor(selected) != selected) {
      throw std::invalid_argument("Selected player slot must be -1 or an integer 0..10");
    }
  }
  (void)inputWordCount;  // Length is checked by stepSimulation before this call.
}

void EngineCore::clearPressedEdges(
    std::array<float, kMaxInputWordCount>& inputs) const {
  for (std::size_t controller = 0; controller < controllerCount_; ++controller) {
    const std::size_t base = controller * kInputWordsPerController;
    for (std::uint32_t word = 0; word < kInputWordsPerController; ++word) {
      if (IsPressedWord(word)) {
        inputs[base + word] = 0.0f;
      }
    }
  }
}

void EngineCore::writeHeader() {
  float* state = state_.data();
  const MatchSnapshot& snapshot = simulation_->snapshot();
  StoreUint32(state, HeaderMagic, kStateMagic);
  StoreUint32(state, HeaderSchemaVersion, kStateSchemaVersion);
  StoreUint32(state, HeaderTick, tick_);
  StoreUint32(state, HeaderCurrentSlot, currentSlot_);
  StoreFloat(state, HeaderCurrentTimeSeconds, static_cast<float>(currentTimeSeconds_));
  StoreFloat(state, HeaderPreviousTimeSeconds, static_cast<float>(previousTimeSeconds_));
  StoreFloat(state, HeaderFixedDeltaSeconds, kFixedDeltaSeconds);
  StoreFloat(state, HeaderAccumulatorSeconds,
             static_cast<float>(static_cast<double>(accumulatorNanoseconds_) /
                                static_cast<double>(kNanosecondsPerSecond)));
  StoreInt32(state, HeaderHomeScore, snapshot.homeScore);
  StoreInt32(state, HeaderAwayScore, snapshot.awayScore);
  StoreInt32(state, HeaderPhase, snapshot.phase);
  StoreInt32(state, HeaderActivePlayerIndex, snapshot.activePlayerIndex);
  StoreInt32(state, HeaderControllerCount, static_cast<std::int32_t>(controllerCount_));
  StoreInt32(state, HeaderPossessionTeam, snapshot.possessionTeam);
  StoreUint32(state, HeaderSlotWordCount, kSlotWords);
  StoreUint32(state, HeaderFlags, snapshot.flags);
}

void EngineCore::writeSnapshot(std::uint32_t slot, const MatchSnapshot& snapshot) {
  if (slot >= kSnapshotCount) {
    throw std::out_of_range("Snapshot slot must be 0 or 1");
  }
  const std::uint32_t base = SlotOffsetWords(slot);
  const auto put = [this](std::uint32_t word, float value, const char* field) {
    state_[word] = CheckedFloat(value, field);
  };
  const auto putVec3 = [&put](std::uint32_t word, const simulation::Vec3& value,
                              const char* field) {
    put(word, value.x, field);
    put(word + 1u, value.y, field);
    put(word + 2u, value.z, field);
  };
  const auto putQuaternion = [&put](std::uint32_t word, const simulation::Quaternion& value,
                                    const char* field) {
    put(word, value.x, field);
    put(word + 1u, value.y, field);
    put(word + 2u, value.z, field);
    put(word + 3u, value.w, field);
  };

  putVec3(base + BallPositionX, snapshot.ball.position, "ball.position");
  putQuaternion(base + BallOrientationX, snapshot.ball.orientation, "ball.orientation");
  putVec3(base + BallVelocityX, snapshot.ball.velocity, "ball.velocity");
  putVec3(base + BallAngularVelocityX, snapshot.ball.angularVelocity, "ball.angularVelocity");
  put(base + BallAnimationState, static_cast<float>(snapshot.ball.animationState),
      "ball.animationState");
  put(base + BallActionState, static_cast<float>(snapshot.ball.actionState), "ball.actionState");
  put(base + BallFlags, static_cast<float>(snapshot.ball.flags), "ball.flags");

  for (std::size_t index = 0; index < kPlayerCount; ++index) {
    const auto& player = snapshot.players[index];
    const std::uint32_t playerBase = base + kBallWords +
                                     static_cast<std::uint32_t>(index) * kPlayerWords;
    putVec3(playerBase + PlayerPositionX, player.position, "player.position");
    putQuaternion(playerBase + PlayerOrientationX, player.orientation, "player.orientation");
    putVec3(playerBase + PlayerVelocityX, player.velocity, "player.velocity");
    put(playerBase + PlayerAnimationState, static_cast<float>(player.animationState),
        "player.animationState");
    put(playerBase + PlayerPreviousAnimationState,
        static_cast<float>(player.previousAnimationState), "player.previousAnimationState");
    put(playerBase + PlayerAnimationBlend, player.animationBlend, "player.animationBlend");
    put(playerBase + PlayerAnimationTimeSeconds, player.animationTimeSeconds,
        "player.animationTimeSeconds");
    put(playerBase + PlayerActionState, static_cast<float>(player.actionState),
        "player.actionState");
    put(playerBase + PlayerActionTimeSeconds, player.actionTimeSeconds,
        "player.actionTimeSeconds");
    put(playerBase + PlayerTeamId, static_cast<float>(index / kPlayersPerTeam), "player.teamId");
    put(playerBase + PlayerSlot, static_cast<float>(index % kPlayersPerTeam), "player.slot");
    put(playerBase + PlayerActive, player.active ? 1.0f : 0.0f, "player.active");
    put(playerBase + PlayerControlled, player.controlled ? 1.0f : 0.0f, "player.controlled");
    put(playerBase + PlayerHasBall, player.hasBall ? 1.0f : 0.0f, "player.hasBall");
    put(playerBase + PlayerStamina, player.stamina, "player.stamina");
    put(playerBase + PlayerSpeed, player.speed, "player.speed");
    put(playerBase + PlayerFlags, static_cast<float>(player.flags), "player.flags");
  }
}

}  // namespace league_soccer::wasm
