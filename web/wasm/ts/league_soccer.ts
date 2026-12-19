/**
 * Phase 2 TypeScript contract for the League-Soccer Wasm boundary.
 *
 * The C++ header web/wasm/include/league_soccer/state_layout.hpp is the
 * authoritative ABI. These constants must be kept in sync with that header.
 * No function in this file copies match state into per-entity JS objects.
 */

export const STATE_MAGIC = 0x4c534d31;
export const STATE_SCHEMA_VERSION = 1;
export const PLAYERS_PER_TEAM = 11;
export const PLAYER_COUNT = 22;
export const MAX_CONTROLLERS = 2;
export const SNAPSHOT_COUNT = 2;
export const FIXED_DELTA_SECONDS = 0.01;
export const MAX_FRAME_DELTA_SECONDS = 0.1;
export const MAX_FIXED_STEPS_PER_CALL = 10;

export const HEADER_WORDS = 16;
export const BALL_WORDS = 16;
export const PLAYER_WORDS = 24;
export const SLOT_WORDS = BALL_WORDS + PLAYER_COUNT * PLAYER_WORDS;
export const STATE_WORD_COUNT = HEADER_WORDS + SNAPSHOT_COUNT * SLOT_WORDS;
export const STATE_BYTE_COUNT = STATE_WORD_COUNT * Float32Array.BYTES_PER_ELEMENT;
export const INPUT_WORDS_PER_CONTROLLER = 16;
export const MAX_INPUT_WORD_COUNT = MAX_CONTROLLERS * INPUT_WORDS_PER_CONTROLLER;

export const HeaderWord = {
  Magic: 0,
  SchemaVersion: 1,
  Tick: 2,
  CurrentSlot: 3,
  CurrentTimeSeconds: 4,
  PreviousTimeSeconds: 5,
  FixedDeltaSeconds: 6,
  AccumulatorSeconds: 7,
  HomeScore: 8,
  AwayScore: 9,
  Phase: 10,
  ActivePlayerIndex: 11,
  ControllerCount: 12,
  PossessionTeam: 13,
  SlotWordCount: 14,
  Flags: 15,
} as const;

export const BallWord = {
  PositionX: 0,
  PositionY: 1,
  PositionZ: 2,
  OrientationX: 3,
  OrientationY: 4,
  OrientationZ: 5,
  OrientationW: 6,
  VelocityX: 7,
  VelocityY: 8,
  VelocityZ: 9,
  AngularVelocityX: 10,
  AngularVelocityY: 11,
  AngularVelocityZ: 12,
  AnimationState: 13,
  ActionState: 14,
  Flags: 15,
} as const;

export const PlayerWord = {
  PositionX: 0,
  PositionY: 1,
  PositionZ: 2,
  OrientationX: 3,
  OrientationY: 4,
  OrientationZ: 5,
  OrientationW: 6,
  VelocityX: 7,
  VelocityY: 8,
  VelocityZ: 9,
  AnimationState: 10,
  PreviousAnimationState: 11,
  AnimationBlend: 12,
  AnimationTimeSeconds: 13,
  ActionState: 14,
  ActionTimeSeconds: 15,
  TeamId: 16,
  Slot: 17,
  Active: 18,
  Controlled: 19,
  HasBall: 20,
  Stamina: 21,
  Speed: 22,
  Flags: 23,
} as const;

export const InputWord = {
  MoveX: 0,
  MoveY: 1,
  Sprint: 2,
  PassHeld: 3,
  PassPressed: 4,
  ThroughHeld: 5,
  ThroughPressed: 6,
  ShootHeld: 7,
  ShootPressed: 8,
  LobHeld: 9,
  LobPressed: 10,
  TackleHeld: 11,
  TacklePressed: 12,
  SwitchPressed: 13,
  Power: 14,
  SelectedPlayerSlot: 15,
} as const;

export enum MatchPhase {
  PreMatch = 0,
  FirstHalf = 1,
  HalfTime = 2,
  SecondHalf = 3,
  FullTime = 4,
  FirstExtraTime = 5,
  ExtraTimeBreak = 6,
  SecondExtraTime = 7,
  Penalties = 8,
  Final = 9,
}

export enum AnimationState {
  Idle = 0,
  Jog = 1,
  Sprint = 2,
  Kick = 3,
  Tackle = 4,
  GoalkeeperDive = 5,
  Trap = 6,
  Header = 7,
  Celebrate = 8,
  Down = 9,
}

export enum ActionState {
  None = 0,
  Move = 1,
  ShortPass = 2,
  ThroughBall = 3,
  Shoot = 4,
  Lob = 5,
  Tackle = 6,
  GoalkeeperDive = 7,
  Trap = 8,
  Header = 9,
}

export enum MatchFlags {
  InPlay = 1 << 0,
  SetPiece = 1 << 1,
  GameOver = 1 << 2,
  Paused = 1 << 3,
}

export enum BallFlags {
  InGoal = 1 << 0,
  TouchingNet = 1 << 1,
  OutOfPlay = 1 << 2,
}

export enum PlayerFlags {
  Goalkeeper = 1 << 0,
  SentOff = 1 << 1,
  Injured = 1 << 2,
}

export type TeamId = 0 | 1;
export type Vec3Tuple = [number, number, number];

export interface PlayerConfig {
  id: string;
  role: string;
  formationPosition: Vec3Tuple;
  attributes?: Readonly<Record<string, number>>;
  goalkeeper?: boolean;
}

export interface TeamConfig {
  id: string;
  /** Exactly eleven active players; substitutes are optional. */
  players: PlayerConfig[];
  substitutes?: PlayerConfig[];
  tactics?: Readonly<Record<string, number>>;
  setPieces?: Readonly<Record<string, number>>;
}

export interface ControllerConfig {
  team: TeamId;
  /** -1 selects automatically; otherwise an explicit slot from 0 to 10. */
  playerSlot: number;
}

export interface MatchConfig {
  seed: number;
  durationMinutes: number;
  /** Wind acceleration in m/s^2, in simulation coordinates. */
  wind: Vec3Tuple;
  wetness: number;
  home: TeamConfig;
  away: TeamConfig;
  controllers: ControllerConfig[];
  /** Versioned simulation metrics, not render meshes or legacy file paths. */
  animationPack: Uint8Array;
}

/** The structural type implemented by the embind class. */
export interface MatchEngine {
  initMatch(config: MatchConfig): void;
  stepSimulation(deltaTimeSeconds: number, playerInputs: Float32Array): void;
  getMatchState(): Float32Array;
  getControllerCount(): number;
  isInitialized(): boolean;
  /** Embind destruction; do not use the engine or its views afterwards. */
  delete(): void;
}

export interface MatchEngineConstructor {
  new (): MatchEngine;
}

export interface LeagueSoccerModule {
  MatchEngine: MatchEngineConstructor;
}

export type CreateLeagueSoccerModule = (options?: object) => Promise<LeagueSoccerModule>;

export function slotOffsetWords(slot: number): number {
  if (!Number.isInteger(slot) || slot < 0 || slot >= SNAPSHOT_COUNT) {
    throw new RangeError("slot must be 0 or 1");
  }
  return HEADER_WORDS + slot * SLOT_WORDS;
}

export function playerOffsetWords(slot: number, playerIndex: number): number {
  if (!Number.isInteger(playerIndex) || playerIndex < 0 || playerIndex >= PLAYER_COUNT) {
    throw new RangeError("playerIndex must be an integer from 0 to 21");
  }
  return slotOffsetWords(slot) + BALL_WORDS + playerIndex * PLAYER_WORDS;
}

export function createInputBuffer(controllerCount: number): Float32Array {
  if (!Number.isInteger(controllerCount) || controllerCount < 0 || controllerCount > MAX_CONTROLLERS) {
    throw new RangeError("controllerCount must be an integer from 0 to 2");
  }
  const inputs = new Float32Array(controllerCount * INPUT_WORDS_PER_CONTROLLER);
  for (let controller = 0; controller < controllerCount; controller += 1) {
    inputs[controller * INPUT_WORDS_PER_CONTROLLER + InputWord.SelectedPlayerSlot] = -1;
  }
  return inputs;
}

export function isPressedInputWord(word: number): boolean {
  return word === InputWord.PassPressed || word === InputWord.ThroughPressed ||
    word === InputWord.ShootPressed || word === InputWord.LobPressed ||
    word === InputWord.TacklePressed || word === InputWord.SwitchPressed;
}

/**
 * A cached, zero-copy reader for the flat state allocation.
 *
 * Call refresh() after initMatch/stepSimulation, or whenever a view may have
 * been detached by Wasm memory growth. Header integers deliberately use
 * DataView; reading them through Float32Array would reinterpret their bits.
 */
export class MatchStateView {
  private state: Float32Array | null = null;
  private integers: DataView | null = null;

  constructor(private readonly engine: MatchEngine) {}

  refresh(): Float32Array {
    const next = this.engine.getMatchState();
    if (next.byteLength !== STATE_BYTE_COUNT || next.length !== STATE_WORD_COUNT) {
      throw new RangeError(`Expected ${STATE_BYTE_COUNT} state bytes, got ${next.byteLength}`);
    }

    const previous = this.state;
    if (previous === null || previous.byteLength === 0 || previous.buffer !== next.buffer ||
        previous.byteOffset !== next.byteOffset || previous.length !== next.length) {
      this.state = next;
      this.integers = new DataView(next.buffer, next.byteOffset, next.byteLength);
    }
    this.validateHeader();
    return this.state as Float32Array;
  }

  clear(): void {
    this.state = null;
    this.integers = null;
  }

  get floats(): Float32Array {
    this.ensureView();
    return this.state as Float32Array;
  }

  get header(): DataView {
    this.ensureView();
    return this.integers as DataView;
  }

  get tick(): number {
    return this.uint32(HeaderWord.Tick);
  }

  get currentSlot(): number {
    return this.uint32(HeaderWord.CurrentSlot);
  }

  get previousSlot(): number {
    return 1 - this.currentSlot;
  }

  get currentTimeSeconds(): number {
    return this.float32(HeaderWord.CurrentTimeSeconds);
  }

  get previousTimeSeconds(): number {
    return this.float32(HeaderWord.PreviousTimeSeconds);
  }

  get fixedDeltaSeconds(): number {
    return this.float32(HeaderWord.FixedDeltaSeconds);
  }

  get accumulatorSeconds(): number {
    return this.float32(HeaderWord.AccumulatorSeconds);
  }

  get interpolationAlpha(): number {
    const delta = this.fixedDeltaSeconds;
    if (!(delta > 0)) {
      return 0;
    }
    return Math.min(1, Math.max(0, this.accumulatorSeconds / delta));
  }

  get homeScore(): number {
    return this.int32(HeaderWord.HomeScore);
  }

  get awayScore(): number {
    return this.int32(HeaderWord.AwayScore);
  }

  get phase(): MatchPhase {
    return this.int32(HeaderWord.Phase) as MatchPhase;
  }

  get activePlayerIndex(): number {
    return this.int32(HeaderWord.ActivePlayerIndex);
  }

  get controllerCount(): number {
    return this.int32(HeaderWord.ControllerCount);
  }

  get possessionTeam(): number {
    return this.int32(HeaderWord.PossessionTeam);
  }

  get flags(): number {
    return this.uint32(HeaderWord.Flags);
  }

  ballOffset(slot: number = this.currentSlot): number {
    return slotOffsetWords(slot);
  }

  playerOffset(playerIndex: number, slot: number = this.currentSlot): number {
    return playerOffsetWords(slot, playerIndex);
  }

  /** Zero-copy 16-word ball view; do not retain it across memory growth. */
  ball(slot: number = this.currentSlot): Float32Array {
    const offset = this.ballOffset(slot);
    return this.floats.subarray(offset, offset + BALL_WORDS);
  }

  /** Zero-copy 24-word player view; do not retain it across memory growth. */
  player(playerIndex: number, slot: number = this.currentSlot): Float32Array {
    const offset = this.playerOffset(playerIndex, slot);
    return this.floats.subarray(offset, offset + PLAYER_WORDS);
  }

  private ensureView(): void {
    if (this.state === null || this.state.byteLength === 0) {
      this.refresh();
    }
  }

  private validateHeader(): void {
    const view = this.integers as DataView;
    if (view.getUint32(HeaderWord.Magic * 4, true) !== STATE_MAGIC) {
      throw new Error("Invalid League-Soccer state magic");
    }
    if (view.getUint32(HeaderWord.SchemaVersion * 4, true) !== STATE_SCHEMA_VERSION) {
      throw new Error("Unsupported League-Soccer state schema");
    }
    if (view.getUint32(HeaderWord.SlotWordCount * 4, true) !== SLOT_WORDS) {
      throw new Error("Invalid League-Soccer slot size");
    }
    const slot = view.getUint32(HeaderWord.CurrentSlot * 4, true);
    if (slot >= SNAPSHOT_COUNT) {
      throw new Error("Invalid League-Soccer current slot");
    }
  }

  private uint32(word: number): number {
    return this.header.getUint32(word * Float32Array.BYTES_PER_ELEMENT, true);
  }

  private int32(word: number): number {
    return this.header.getInt32(word * Float32Array.BYTES_PER_ELEMENT, true);
  }

  private float32(word: number): number {
    return this.header.getFloat32(word * Float32Array.BYTES_PER_ELEMENT, true);
  }
}

/** Convenience owner that refreshes the cached view at API boundaries. */
export class MatchSession implements MatchEngine {
  readonly state: MatchStateView;

  constructor(private readonly engine: MatchEngine) {
    this.state = new MatchStateView(engine);
  }

  initMatch(config: MatchConfig): void {
    this.engine.initMatch(config);
    this.state.refresh();
  }

  stepSimulation(deltaTimeSeconds: number, playerInputs: Float32Array): void {
    this.engine.stepSimulation(deltaTimeSeconds, playerInputs);
    this.state.refresh();
  }

  getMatchState(): Float32Array {
    return this.state.refresh();
  }

  getControllerCount(): number {
    return this.engine.getControllerCount();
  }

  isInitialized(): boolean {
    return this.engine.isInitialized();
  }

  delete(): void {
    this.state.clear();
    this.engine.delete();
  }
}

export function createMatchSession(module: LeagueSoccerModule): MatchSession {
  return new MatchSession(new module.MatchEngine());
}
