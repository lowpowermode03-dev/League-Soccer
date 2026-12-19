#include "league_soccer/match_engine.hpp"

#include <emscripten/bind.h>

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <limits>
#include <map>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

#include "league_soccer/engine_core.hpp"
#include "simulation/api/match_simulation.hpp"

namespace league_soccer::wasm {
namespace {

using emscripten::val;
using simulation::MatchConfig;
using simulation::PlayerConfig;
using simulation::TeamConfig;

[[noreturn]] void Fail(const std::string& message) {
  throw std::invalid_argument(message);
}

std::string Tag(const val& value) {
  return val::global("Object")["prototype"]["toString"]
      .call<val>("call", value)
      .as<std::string>();
}

void RequireRecord(const val& value, const std::string& name) {
  if (value.isUndefined() || value.isNull() || Tag(value) != "[object Object]") {
    Fail(name + " must be a plain object");
  }
}

void RequireArray(const val& value, const std::string& name) {
  if (!value.isArray()) {
    Fail(name + " must be an Array");
  }
}

val Required(const val& object, const char* key, const std::string& owner) {
  val value = object[key];
  if (value.isUndefined() || value.isNull()) {
    Fail(owner + "." + key + " is required");
  }
  return value;
}

bool Present(const val& object, const char* key) {
  const val value = object[key];
  return !value.isUndefined() && !value.isNull();
}

double ReadDouble(const val& value, const std::string& name) {
  if (!value.isNumber()) {
    Fail(name + " must be a number");
  }
  const double result = value.as<double>();
  if (!std::isfinite(result)) {
    Fail(name + " must be finite");
  }
  return result;
}

float ReadFloat(const val& value, const std::string& name) {
  const double result = ReadDouble(value, name);
  if (result < -std::numeric_limits<float>::max() ||
      result > std::numeric_limits<float>::max()) {
    Fail(name + " is outside the float32 range");
  }
  return static_cast<float>(result);
}

std::int32_t ReadInt32(const val& value, const std::string& name) {
  const double result = ReadDouble(value, name);
  if (std::floor(result) != result ||
      result < static_cast<double>(std::numeric_limits<std::int32_t>::min()) ||
      result > static_cast<double>(std::numeric_limits<std::int32_t>::max())) {
    Fail(name + " must be a signed 32-bit integer");
  }
  return static_cast<std::int32_t>(result);
}

std::uint32_t ReadUint32(const val& value, const std::string& name) {
  const double result = ReadDouble(value, name);
  if (std::floor(result) != result || result < 0.0 ||
      result > static_cast<double>(std::numeric_limits<std::uint32_t>::max())) {
    Fail(name + " must be an unsigned 32-bit integer");
  }
  return static_cast<std::uint32_t>(result);
}

std::size_t ReadLength(const val& value, const std::string& name) {
  const double length = ReadDouble(value["length"], name);
  if (std::floor(length) != length || length < 0.0 ||
      length > static_cast<double>(std::numeric_limits<std::size_t>::max())) {
    Fail(name + " has an invalid length");
  }
  return static_cast<std::size_t>(length);
}

std::string ReadString(const val& value, const std::string& name) {
  if (!value.isString()) {
    Fail(name + " must be a string");
  }
  return value.as<std::string>();
}

bool ReadBool(const val& value, const std::string& name) {
  if (value.typeOf().as<std::string>() != "boolean") {
    Fail(name + " must be a boolean");
  }
  return value.as<bool>();
}

simulation::Vec3 ReadVec3(const val& value, const std::string& name) {
  RequireArray(value, name);
  if (ReadLength(value, name) != 3u) {
    Fail(name + " must contain exactly three numbers");
  }
  return simulation::Vec3{ReadFloat(value[0], name + "[0]"),
                          ReadFloat(value[1], name + "[1]"),
                          ReadFloat(value[2], name + "[2]")};
}

std::map<std::string, float> ReadMap(const val& value, const std::string& name) {
  RequireRecord(value, name);
  const val keys = val::global("Object").call<val>("keys", value);
  const std::size_t count = ReadLength(keys, name + " keys");
  std::map<std::string, float> result;
  for (std::size_t index = 0; index < count; ++index) {
    const std::string key = ReadString(keys[index], name + " key");
    result.emplace(key, ReadFloat(value[key], name + "." + key));
  }
  return result;
}

PlayerConfig ReadPlayer(const val& value, const std::string& name) {
  RequireRecord(value, name);
  PlayerConfig player;
  player.id = ReadString(Required(value, "id", name), name + ".id");
  player.role = ReadString(Required(value, "role", name), name + ".role");
  player.formationPosition =
      ReadVec3(Required(value, "formationPosition", name), name + ".formationPosition");
  if (Present(value, "attributes")) {
    player.attributes = ReadMap(value["attributes"], name + ".attributes");
  }
  if (Present(value, "goalkeeper")) {
    player.goalkeeper = ReadBool(value["goalkeeper"], name + ".goalkeeper");
  }
  return player;
}

TeamConfig ReadTeam(const val& value, const std::string& name) {
  RequireRecord(value, name);
  TeamConfig team;
  team.id = ReadString(Required(value, "id", name), name + ".id");

  const val players = Required(value, "players", name);
  RequireArray(players, name + ".players");
  if (ReadLength(players, name + ".players") != simulation::kPlayersPerTeam) {
    Fail(name + ".players must contain exactly 11 active players");
  }
  for (std::size_t index = 0; index < simulation::kPlayersPerTeam; ++index) {
    team.players[index] = ReadPlayer(players[index], name + ".players[" + std::to_string(index) + "]");
  }

  if (Present(value, "substitutes")) {
    const val substitutes = value["substitutes"];
    RequireArray(substitutes, name + ".substitutes");
    const std::size_t count = ReadLength(substitutes, name + ".substitutes");
    team.substitutes.reserve(count);
    for (std::size_t index = 0; index < count; ++index) {
      team.substitutes.push_back(
          ReadPlayer(substitutes[index], name + ".substitutes[" + std::to_string(index) + "]"));
    }
  }
  if (Present(value, "tactics")) {
    team.tactics = ReadMap(value["tactics"], name + ".tactics");
  }
  if (Present(value, "setPieces")) {
    team.setPieces = ReadMap(value["setPieces"], name + ".setPieces");
  }
  return team;
}

std::vector<simulation::ControllerConfig> ReadControllers(const val& value) {
  RequireArray(value, "config.controllers");
  const std::size_t count = ReadLength(value, "config.controllers");
  if (count > kMaxControllers) {
    Fail("config.controllers supports at most two entries");
  }
  std::vector<simulation::ControllerConfig> controllers;
  controllers.reserve(count);
  for (std::size_t index = 0; index < count; ++index) {
    const std::string name = "config.controllers[" + std::to_string(index) + "]";
    const val controller = value[index];
    RequireRecord(controller, name);
    simulation::ControllerConfig parsed;
    parsed.team = ReadInt32(Required(controller, "team", name), name + ".team");
    parsed.playerSlot =
        ReadInt32(Required(controller, "playerSlot", name), name + ".playerSlot");
    controllers.push_back(parsed);
  }
  return controllers;
}

std::vector<std::uint8_t> ReadAnimationPack(const val& value) {
  if (Tag(value) != "[object Uint8Array]") {
    Fail("config.animationPack must be a Uint8Array");
  }
  const std::size_t count = ReadLength(value, "config.animationPack");
  std::vector<std::uint8_t> result;
  result.reserve(count);
  for (std::size_t index = 0; index < count; ++index) {
    const double byte = ReadDouble(value[index], "config.animationPack[" + std::to_string(index) + "]");
    if (std::floor(byte) != byte || byte < 0.0 || byte > 255.0) {
      Fail("config.animationPack contains an invalid byte");
    }
    result.push_back(static_cast<std::uint8_t>(byte));
  }
  return result;
}

MatchConfig ParseConfig(const val& config) {
  RequireRecord(config, "config");
  MatchConfig result;
  result.seed = ReadUint32(Required(config, "seed", "config"), "config.seed");
  result.durationMinutes =
      ReadFloat(Required(config, "durationMinutes", "config"), "config.durationMinutes");
  result.wind = ReadVec3(Required(config, "wind", "config"), "config.wind");
  result.wetness = ReadFloat(Required(config, "wetness", "config"), "config.wetness");
  result.teams[0] = ReadTeam(Required(config, "home", "config"), "config.home");
  result.teams[1] = ReadTeam(Required(config, "away", "config"), "config.away");
  result.controllers = ReadControllers(Required(config, "controllers", "config"));
  result.animationPack =
      ReadAnimationPack(Required(config, "animationPack", "config"));
  return result;
}

bool IsPressedWord(std::uint32_t word) {
  return IsPressedInputWord(word);
}

}  // namespace

struct MatchEngine::Impl {
  explicit Impl(EngineCore::BackendFactory factory)
      : core(std::move(factory)), float32ArrayConstructor(val::global("Float32Array")) {}

  EngineCore core;
  std::array<float, kMaxInputWordCount> inputBuffer{};
  val float32ArrayConstructor;
};

MatchEngine::MatchEngine()
    : impl_(std::make_unique<Impl>([]() -> std::unique_ptr<simulation::IMatchSimulation> {
        return simulation::CreateCanonicalMatchSimulation();
      })) {}

MatchEngine::~MatchEngine() = default;

void MatchEngine::initMatch(emscripten::val config) {
  // Parse into a temporary DTO first. Invalid JS never reaches the canonical
  // backend, and configuration is not revisited in the render loop.
  impl_->core.initMatch(ParseConfig(config));
}

void MatchEngine::stepSimulation(float deltaTimeSeconds, emscripten::val playerInputs) {
  if (!impl_->core.isInitialized()) {
    throw std::logic_error("initMatch must succeed before stepSimulation");
  }
  if (!playerInputs.instanceof(impl_->float32ArrayConstructor)) {
    throw std::invalid_argument("playerInputs must be a Float32Array");
  }
  const std::size_t inputWordCount = ReadLength(playerInputs, "playerInputs");
  if (inputWordCount > kMaxInputWordCount) {
    throw std::invalid_argument("playerInputs exceeds the two-controller ABI");
  }
  for (std::size_t index = 0; index < inputWordCount; ++index) {
    impl_->inputBuffer[index] = ReadFloat(playerInputs[index], "playerInputs");
  }

  const auto result = impl_->core.stepSimulation(deltaTimeSeconds, impl_->inputBuffer.data(),
                                                  inputWordCount);
  if (result.consumedInputEdges) {
    // Only input edges are written back. Match state never makes this trip.
    for (std::size_t controller = 0; controller < impl_->core.getControllerCount(); ++controller) {
      const std::size_t base = controller * kInputWordsPerController;
      for (std::uint32_t word = 0; word < kInputWordsPerController; ++word) {
        if (IsPressedWord(word)) {
          playerInputs.set(base + word, impl_->inputBuffer[base + word]);
        }
      }
    }
  }
}

emscripten::val MatchEngine::getMatchState() {
  if (!impl_->core.isInitialized()) {
    throw std::logic_error("initMatch must succeed before getMatchState");
  }
  return emscripten::val(
      emscripten::typed_memory_view(kStateWordCount, impl_->core.stateData()));
}

std::uint32_t MatchEngine::getControllerCount() const {
  return impl_->core.getControllerCount();
}

bool MatchEngine::isInitialized() const {
  return impl_->core.isInitialized();
}

}  // namespace league_soccer::wasm
