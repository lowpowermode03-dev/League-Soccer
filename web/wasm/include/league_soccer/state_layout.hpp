#ifndef LEAGUE_SOCCER_WASM_STATE_LAYOUT_HPP
#define LEAGUE_SOCCER_WASM_STATE_LAYOUT_HPP

#include <cstddef>
#include <cstdint>

// Shared ABI constants for the embind wrapper and the TypeScript client.
// All offsets are 32-bit word offsets unless a name explicitly says Bytes.
// Header integers are read with DataView; payload values are read as float32.
namespace league_soccer::wasm {

inline constexpr std::uint32_t kStateMagic = 0x4C534D31u;  // "LSM1"
inline constexpr std::uint32_t kStateSchemaVersion = 1u;
inline constexpr std::uint32_t kPlayersPerTeam = 11u;
inline constexpr std::uint32_t kPlayerCount = 22u;
inline constexpr std::uint32_t kMaxControllers = 2u;
inline constexpr std::uint32_t kSnapshotCount = 2u;
inline constexpr float kFixedDeltaSeconds = 0.01f;  // legacy simulation tick: 10 ms

inline constexpr std::uint32_t kHeaderWords = 16u;
inline constexpr std::uint32_t kBallWords = 16u;
inline constexpr std::uint32_t kPlayerWords = 24u;
inline constexpr std::uint32_t kSlotWords = kBallWords + kPlayerCount * kPlayerWords;  // 544
inline constexpr std::uint32_t kStateWordCount =
    kHeaderWords + kSnapshotCount * kSlotWords;  // 1104
inline constexpr std::uint32_t kStateByteCount = kStateWordCount * sizeof(float);  // 4416

inline constexpr std::uint32_t kInputWordsPerController = 16u;
inline constexpr std::uint32_t kMaxInputWordCount = kMaxControllers * kInputWordsPerController;

// The first 16 words are metadata. Words 0-3 and 8-15 contain integers and
// must be read with DataView.getUint32/getInt32(..., littleEndian=true).
// Words 4-7 are float32. Payload starts at word 16 (byte 64).
enum HeaderWord : std::uint32_t {
  HeaderMagic = 0,             // uint32
  HeaderSchemaVersion = 1,     // uint32
  HeaderTick = 2,              // uint32
  HeaderCurrentSlot = 3,       // uint32: 0 or 1; the other slot is previous
  HeaderCurrentTimeSeconds = 4,   // float32
  HeaderPreviousTimeSeconds = 5,  // float32
  HeaderFixedDeltaSeconds = 6,    // float32
  HeaderAccumulatorSeconds = 7,   // float32: leftover after fixed steps
  HeaderHomeScore = 8,         // int32
  HeaderAwayScore = 9,         // int32
  HeaderPhase = 10,            // int32: MatchPhase
  HeaderActivePlayerIndex = 11,   // int32: global 0..21, or -1
  HeaderControllerCount = 12,     // int32
  HeaderPossessionTeam = 13,      // int32: 0, 1, or -1
  HeaderSlotWordCount = 14,    // uint32: validation, always kSlotWords
  HeaderFlags = 15,            // uint32: MatchFlags
};

enum MatchPhase : std::int32_t {
  MatchPhasePreMatch = 0,
  MatchPhaseFirstHalf = 1,
  MatchPhaseHalfTime = 2,
  MatchPhaseSecondHalf = 3,
  MatchPhaseFullTime = 4,
  MatchPhaseFirstExtraTime = 5,
  MatchPhaseExtraTimeBreak = 6,
  MatchPhaseSecondExtraTime = 7,
  MatchPhasePenalties = 8,
  MatchPhaseFinal = 9,
};

enum MatchFlags : std::uint32_t {
  MatchFlagInPlay = 1u << 0,
  MatchFlagSetPiece = 1u << 1,
  MatchFlagGameOver = 1u << 2,
  MatchFlagPaused = 1u << 3,
};

// Slot layout: ball words [0,16), then 22 players at
// 16 + playerIndex * 24. playerIndex = teamId * 11 + playerSlot.
enum BallWord : std::uint32_t {
  BallPositionX = 0,
  BallPositionY = 1,
  BallPositionZ = 2,
  BallOrientationX = 3,
  BallOrientationY = 4,
  BallOrientationZ = 5,
  BallOrientationW = 6,
  BallVelocityX = 7,
  BallVelocityY = 8,
  BallVelocityZ = 9,
  BallAngularVelocityX = 10,
  BallAngularVelocityY = 11,
  BallAngularVelocityZ = 12,
  BallAnimationState = 13,
  BallActionState = 14,
  BallFlags = 15,
};

enum BallFlags : std::uint32_t {
  BallFlagInGoal = 1u << 0,
  BallFlagTouchingNet = 1u << 1,
  BallFlagOutOfPlay = 1u << 2,
};

enum PlayerWord : std::uint32_t {
  PlayerPositionX = 0,
  PlayerPositionY = 1,
  PlayerPositionZ = 2,
  PlayerOrientationX = 3,
  PlayerOrientationY = 4,
  PlayerOrientationZ = 5,
  PlayerOrientationW = 6,
  PlayerVelocityX = 7,
  PlayerVelocityY = 8,
  PlayerVelocityZ = 9,
  PlayerAnimationState = 10,
  PlayerPreviousAnimationState = 11,
  PlayerAnimationBlend = 12,       // [0,1]
  PlayerAnimationTimeSeconds = 13,
  PlayerActionState = 14,
  PlayerActionTimeSeconds = 15,
  PlayerTeamId = 16,               // 0 or 1
  PlayerSlot = 17,                 // 0..10
  PlayerActive = 18,               // 0 or 1
  PlayerControlled = 19,           // 0 or 1
  PlayerHasBall = 20,              // 0 or 1
  PlayerStamina = 21,              // [0,1]
  PlayerSpeed = 22,                // metres/second
  PlayerFlags = 23,
};

enum PlayerFlags : std::uint32_t {
  PlayerFlagGoalkeeper = 1u << 0,
  PlayerFlagSentOff = 1u << 1,
  PlayerFlagInjured = 1u << 2,
};

enum AnimationState : std::uint32_t {
  AnimationIdle = 0,
  AnimationJog = 1,
  AnimationSprint = 2,
  AnimationKick = 3,
  AnimationTackle = 4,
  AnimationGoalkeeperDive = 5,
  AnimationTrap = 6,
  AnimationHeader = 7,
  AnimationCelebrate = 8,
  AnimationDown = 9,
};

enum ActionState : std::uint32_t {
  ActionNone = 0,
  ActionMove = 1,
  ActionShortPass = 2,
  ActionThroughBall = 3,
  ActionShoot = 4,
  ActionLob = 5,
  ActionTackle = 6,
  ActionGoalkeeperDive = 7,
  ActionTrap = 8,
  ActionHeader = 9,
};

// playerInputs is a concatenation of 16-word controller records in the order
// declared by initMatch(config.controllers). Held buttons are [0,1]; Pressed
// fields are one-simulation-step edges and must be latched by the JS input
// layer until the next fixed step. SelectedPlayerSlot is -1 for automatic or
// 0..10 for an explicit slot. Power is [0,1].
enum InputWord : std::uint32_t {
  InputMoveX = 0,              // [-1,1]
  InputMoveY = 1,              // [-1,1]
  InputSprint = 2,             // [0,1], analog-capable
  InputPassHeld = 3,
  InputPassPressed = 4,
  InputThroughHeld = 5,
  InputThroughPressed = 6,
  InputShootHeld = 7,
  InputShootPressed = 8,
  InputLobHeld = 9,
  InputLobPressed = 10,
  InputTackleHeld = 11,
  InputTacklePressed = 12,
  InputSwitchPressed = 13,
  InputPower = 14,             // [0,1]
  InputSelectedPlayerSlot = 15,  // -1 or 0..10
};

inline constexpr bool IsPressedInputWord(std::uint32_t word) {
  return word == InputPassPressed || word == InputThroughPressed ||
         word == InputShootPressed || word == InputLobPressed ||
         word == InputTacklePressed || word == InputSwitchPressed;
}

// Simulation coordinates are metres, seconds and radians, with X along the
// pitch, Y across it, and Z up. The Three.js adapter must use the proper
// rotation (x,y,z)_sim -> (x,z,-y)_three for vectors and conjugate quaternions
// by that same basis rotation; component swapping alone is not sufficient.

inline constexpr std::uint32_t SlotOffsetWords(std::uint32_t slot) {
  return kHeaderWords + slot * kSlotWords;
}

inline constexpr std::uint32_t PlayerOffsetWords(std::uint32_t slot, std::uint32_t playerIndex) {
  return SlotOffsetWords(slot) + kBallWords + playerIndex * kPlayerWords;
}

static_assert(sizeof(float) == 4u, "The state ABI requires 32-bit float");
static_assert(kSlotWords == 544u, "Unexpected slot ABI size");
static_assert(kStateWordCount == 1104u, "Unexpected state ABI size");
static_assert(kStateByteCount == 4416u, "Unexpected state ABI byte size");
static_assert(SlotOffsetWords(1) == 560u, "Unexpected second-slot offset");
static_assert(PlayerOffsetWords(0, 21) == 536u, "Unexpected player offset");

}  // namespace league_soccer::wasm

#endif  // LEAGUE_SOCCER_WASM_STATE_LAYOUT_HPP
