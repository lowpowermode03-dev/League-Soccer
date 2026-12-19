#ifndef LEAGUE_SOCCER_WASM_ENGINE_CORE_HPP
#define LEAGUE_SOCCER_WASM_ENGINE_CORE_HPP

#include <array>
#include <cstddef>
#include <cstdint>
#include <functional>
#include <memory>

#include "league_soccer/state_layout.hpp"
#include "simulation/api/match_simulation.hpp"

namespace league_soccer::wasm {

// Portable portion of the Phase 2 wrapper. It has no emscripten dependency,
// so native contract tests can exercise it with an explicitly fake backend.
class EngineCore {
 public:
  using Simulation = simulation::IMatchSimulation;
  using BackendFactory = std::function<std::unique_ptr<Simulation>()>;

  struct StepResult {
    std::uint32_t fixedSteps = 0;
    bool consumedInputEdges = false;
  };

  explicit EngineCore(BackendFactory factory);

  void initMatch(const simulation::MatchConfig& config);
  StepResult stepSimulation(float deltaTimeSeconds, float* playerInputs,
                            std::size_t inputWordCount);

  const float* stateData() const { return state_.data(); }
  std::uint32_t getControllerCount() const { return controllerCount_; }
  bool isInitialized() const { return initialized_; }

  static constexpr float kMaxFrameDeltaSeconds = 0.1f;
  static constexpr std::uint32_t kMaxFixedStepsPerCall = 10u;

 private:
  using StateStorage = std::array<float, kStateWordCount>;

  void writeHeader();
  void writeSnapshot(std::uint32_t slot, const simulation::MatchSnapshot& snapshot);
  void clearPressedEdges(std::array<float, kMaxInputWordCount>& inputs) const;
  void validateInputs(const float* inputs, std::size_t inputWordCount) const;

  BackendFactory factory_;
  std::unique_ptr<Simulation> simulation_;
  StateStorage state_{};
  std::array<float, kMaxInputWordCount> inputScratch_{};
  std::array<float, kMaxInputWordCount> latchedInputEdges_{};
  std::uint32_t controllerCount_ = 0;
  std::uint32_t currentSlot_ = 0;
  std::uint32_t tick_ = 0;
  double currentTimeSeconds_ = 0.0;
  double previousTimeSeconds_ = 0.0;
  std::uint64_t accumulatorNanoseconds_ = 0;
  bool initialized_ = false;
};

static_assert(simulation::kPlayerCount == kPlayerCount, "Facade/player ABI mismatch");
static_assert(simulation::kPlayersPerTeam == kPlayersPerTeam, "Facade/team ABI mismatch");
static_assert(simulation::kControllerInputWords == kInputWordsPerController,
              "Facade/input ABI mismatch");
static_assert(simulation::kMaxControllers == kMaxControllers, "Facade/controller ABI mismatch");

}  // namespace league_soccer::wasm

#endif  // LEAGUE_SOCCER_WASM_ENGINE_CORE_HPP
