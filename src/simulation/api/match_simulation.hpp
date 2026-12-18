#ifndef LEAGUE_SOCCER_SIMULATION_API_MATCH_SIMULATION_HPP
#define LEAGUE_SOCCER_SIMULATION_API_MATCH_SIMULATION_HPP

#include <array>
#include <cstddef>
#include <cstdint>
#include <map>
#include <memory>
#include <string>
#include <vector>

// Platform-neutral boundary between the web wrapper and the canonical match
// simulation. This is an extraction interface, not a second game engine.
// Implementations must retain the legacy rules and receive all asset/data
// dependencies through MatchConfig; they must not open desktop resources.
namespace league_soccer::simulation {

inline constexpr std::size_t kPlayersPerTeam = 11;
inline constexpr std::size_t kPlayerCount = 22;
inline constexpr std::size_t kControllerInputWords = 16;
inline constexpr std::size_t kMaxControllers = 2;

struct Vec3 {
  float x = 0.0f;
  float y = 0.0f;
  float z = 0.0f;
};

struct Quaternion {
  float x = 0.0f;
  float y = 0.0f;
  float z = 0.0f;
  float w = 1.0f;
};

struct PlayerConfig {
  std::string id;
  std::string role;
  Vec3 formationPosition;
  std::map<std::string, float> attributes;
  bool goalkeeper = false;
};

struct TeamConfig {
  std::string id;
  std::array<PlayerConfig, kPlayersPerTeam> players{};
  std::vector<PlayerConfig> substitutes;
  std::map<std::string, float> tactics;
  std::map<std::string, float> setPieces;
};

struct ControllerConfig {
  std::int32_t team = 0;
  std::int32_t playerSlot = -1;  // -1 selects automatically
};

struct MatchConfig {
  std::uint32_t seed = 0;
  float durationMinutes = 90.0f;
  Vec3 wind;  // acceleration in m/s^2, simulation coordinates
  float wetness = 0.0f;
  std::array<TeamConfig, 2> teams{};
  std::vector<ControllerConfig> controllers;
  std::vector<std::uint8_t> animationPack;  // versioned metrics, never mesh paths
};

struct BallSnapshot {
  Vec3 position;
  Quaternion orientation;
  Vec3 velocity;
  Vec3 angularVelocity;
  std::uint32_t animationState = 0;
  std::uint32_t actionState = 0;
  std::uint32_t flags = 0;
};

struct PlayerSnapshot {
  Vec3 position;
  Quaternion orientation;
  Vec3 velocity;
  std::uint32_t animationState = 0;
  std::uint32_t previousAnimationState = 0;
  float animationBlend = 0.0f;
  float animationTimeSeconds = 0.0f;
  std::uint32_t actionState = 0;
  float actionTimeSeconds = 0.0f;
  bool active = true;
  bool controlled = false;
  bool hasBall = false;
  float stamina = 1.0f;
  float speed = 0.0f;
  std::uint32_t flags = 0;
};

struct MatchSnapshot {
  std::int32_t homeScore = 0;
  std::int32_t awayScore = 0;
  std::int32_t phase = 0;
  std::int32_t activePlayerIndex = -1;
  std::int32_t possessionTeam = -1;
  std::uint32_t flags = 0;
  BallSnapshot ball{};
  std::array<PlayerSnapshot, kPlayerCount> players{};
};

class IMatchSimulation {
 public:
  virtual ~IMatchSimulation() = default;

  // Called once for each initMatch. Implementations may allocate their match,
  // prediction, AI, and event storage here, but not in the render loop.
  virtual void initialize(const MatchConfig& config) = 0;

  // inputs points to controllerCount consecutive 16-word records using the
  // web/wasm InputWord layout. The wrapper consumes Pressed edges after the
  // first fixed step; implementations must treat the records as read-only.
  virtual void step(const float* inputs, std::size_t controllerCount) = 0;

  // The returned reference remains valid until the next step or destruction.
  // The wrapper copies it into the older snapshot slot immediately.
  virtual const MatchSnapshot& snapshot() const = 0;
};

// Defined by the extracted canonical adapter, not by the web wrapper. Keeping
// this factory unresolved until that adapter exists prevents a probe or fake
// backend from being shipped as league_soccer.js/.wasm.
std::unique_ptr<IMatchSimulation> CreateCanonicalMatchSimulation();

}  // namespace league_soccer::simulation

#endif  // LEAGUE_SOCCER_SIMULATION_API_MATCH_SIMULATION_HPP
