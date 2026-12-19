import {
  ActionState,
  AnimationState,
  BallFlags,
  BallWord,
  FIXED_DELTA_SECONDS,
  HeaderWord,
  INPUT_WORDS_PER_CONTROLLER,
  InputWord,
  MatchFlags,
  MatchPhase,
  MatchSession,
  MAX_CONTROLLERS,
  MAX_FRAME_DELTA_SECONDS,
  MAX_FIXED_STEPS_PER_CALL,
  PLAYER_COUNT,
  PLAYERS_PER_TEAM,
  PlayerFlags,
  PlayerWord,
  SLOT_WORDS,
  STATE_MAGIC,
  STATE_SCHEMA_VERSION,
  STATE_WORD_COUNT,
  isPressedInputWord,
  playerOffsetWords,
  slotOffsetWords,
  type MatchConfig,
  type MatchEngine,
  type TeamId,
} from "./abi";
import { clamp, integrateQuaternion, mulberry32, normalize2, normalizeQuaternion, quaternionFromYaw, type Quat, type Vec3 } from "./math";

export const COMPACT_ENGINE_LABEL = "Compact TS demo — not canonical / not Wasm";
export const PITCH = Object.freeze({
  halfLength: 55,
  halfWidth: 36,
  fullHalfLength: 60,
  fullHalfWidth: 40,
  goalDepth: 2.55,
  goalHeight: 2.5,
  goalHalfWidth: 3.7,
  ballRadius: 0.11,
});

interface Player {
  position: Vec3;
  velocity: Vec3;
  orientation: Quat;
  formation: Vec3;
  team: TeamId;
  slot: number;
  role: string;
  goalkeeper: boolean;
  pace: number;
  passing: number;
  shooting: number;
  stamina: number;
  animation: AnimationState;
  previousAnimation: AnimationState;
  animationBlend: number;
  animationTime: number;
  action: ActionState;
  actionTime: number;
  actionCooldown: number;
  celebrateTimer: number;
}

interface Ball {
  position: Vec3;
  velocity: Vec3;
  angularVelocity: Vec3;
  orientation: Quat;
  flags: number;
}

interface ControllerState {
  team: TeamId;
  requestedSlot: number;
  activeSlot: number;
  shootCharging: boolean;
  shootPower: number;
  selectionCooldown: number;
}

interface ControllerIntent {
  moveX: number;
  moveY: number;
  sprint: number;
  pass: boolean;
  through: boolean;
  shootPressed: boolean;
  shootHeld: boolean;
  shootReleased: boolean;
  lob: boolean;
  tackle: boolean;
  switchPlayer: boolean;
  power: number;
  selectedSlot: number;
}

const FIXED_STEP_NS = 10_000_000;
const MAX_ACCUMULATOR_NS = 100_000_000;
const PLAYER_RADIUS = 0.36;
const CONTROL_RADIUS = 0.92;

function vec(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

function copyVec(value: Vec3): Vec3 {
  return { x: value.x, y: value.y, z: value.z };
}

function distance2d(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function finite(value: number): boolean {
  return Number.isFinite(value);
}

function attribute(player: MatchConfig["home"]["players"][number], name: string, fallback: number): number {
  const value = player.attributes?.[name];
  return value === undefined ? fallback : clamp(value, 0, 100);
}

function makePlayer(config: MatchConfig["home"]["players"][number], team: TeamId, slot: number): Player {
  const formation = config.formationPosition;
  return {
    position: vec(formation[0], formation[1], formation[2]),
    velocity: vec(),
    orientation: quaternionFromYaw(team === 0 ? 0 : Math.PI),
    formation: vec(formation[0], formation[1], formation[2]),
    team,
    slot,
    role: config.role,
    goalkeeper: config.goalkeeper === true || slot === 0,
    pace: attribute(config, "pace", 80),
    passing: attribute(config, "passing", 76),
    shooting: attribute(config, "shooting", 74),
    stamina: 1,
    animation: AnimationState.Idle,
    previousAnimation: AnimationState.Idle,
    animationBlend: 1,
    animationTime: 0,
    action: ActionState.None,
    actionTime: 0,
    actionCooldown: 0,
    celebrateTimer: 0,
  };
}

function createIntent(): ControllerIntent {
  return {
    moveX: 0, moveY: 0, sprint: 0, pass: false, through: false,
    shootPressed: false, shootHeld: false, shootReleased: false,
    lob: false, tackle: false, switchPlayer: false, power: 0, selectedSlot: -1,
  };
}

function readIntent(inputs: Float32Array, controller: number, previousHeld: boolean, target: ControllerIntent): void {
  const base = controller * INPUT_WORDS_PER_CONTROLLER;
  const held = inputs[base + InputWord.ShootHeld] >= 0.5;
  target.moveX = inputs[base + InputWord.MoveX];
  target.moveY = inputs[base + InputWord.MoveY];
  target.sprint = inputs[base + InputWord.Sprint];
  target.pass = inputs[base + InputWord.PassPressed] === 1;
  target.through = inputs[base + InputWord.ThroughPressed] === 1;
  target.shootPressed = inputs[base + InputWord.ShootPressed] === 1;
  target.shootHeld = held;
  target.shootReleased = previousHeld && !held;
  target.lob = inputs[base + InputWord.LobPressed] === 1;
  target.tackle = inputs[base + InputWord.TacklePressed] === 1;
  target.switchPlayer = inputs[base + InputWord.SwitchPressed] === 1;
  target.power = inputs[base + InputWord.Power];
  target.selectedSlot = inputs[base + InputWord.SelectedPlayerSlot];
}

/**
 * Independent compact alternative used to exercise the web presentation and
 * ABI. It is deliberately not a port of google-research/football or the
 * canonical League-Soccer Match/Humanoid simulation.
 */
export class CompactEngine implements MatchEngine {
  private readonly buffer = new ArrayBuffer(STATE_WORD_COUNT * Float32Array.BYTES_PER_ELEMENT);
  private readonly floats = new Float32Array(this.buffer);
  private readonly integers = new DataView(this.buffer);
  private readonly inputScratch = new Float32Array(MAX_CONTROLLERS * INPUT_WORDS_PER_CONTROLLER);
  private readonly latchedEdges = new Float32Array(MAX_CONTROLLERS * INPUT_WORDS_PER_CONTROLLER);
  private readonly previousShootHeld = [false, false];
  private readonly intents = [createIntent(), createIntent()];

  private players: Player[] = [];
  private ball: Ball = { position: vec(0, 0, PITCH.ballRadius), velocity: vec(), angularVelocity: vec(), orientation: { x: 0, y: 0, z: 0, w: 1 }, flags: 0 };
  private controllers: ControllerState[] = [];
  private config: MatchConfig | null = null;
  private random: () => number = mulberry32(1);
  private initialized = false;
  private deleted = false;
  private currentSlot = 0;
  private tick = 0;
  private accumulatorNs = 0;
  private currentTime = 0;
  private previousTime = 0;
  private matchTime = 0;
  private homeScore = 0;
  private awayScore = 0;
  private phase = MatchPhase.FirstHalf;
  private owner = -1;
  private lastKicker = -1;
  private kickLock = 0;
  private restartTimer = 0;
  private restartKind: "none" | "goal" | "out" | "halftime" = "none";
  private restartTeam: TeamId = 0;
  private restartPosition = vec(0, 0, PITCH.ballRadius);
  private lastScorer = -1;

  initMatch(config: MatchConfig): void {
    this.assertNotDeleted();
    this.validateConfig(config);
    this.initialized = false;
    this.config = config;
    this.random = mulberry32(config.seed >>> 0);
    this.players = [
      ...config.home.players.map((player, slot) => makePlayer(player, 0, slot)),
      ...config.away.players.map((player, slot) => makePlayer(player, 1, slot)),
    ];
    this.controllers = config.controllers.map((controller) => ({
      team: controller.team,
      requestedSlot: controller.playerSlot,
      activeSlot: controller.playerSlot,
      shootCharging: false,
      shootPower: 0,
      selectionCooldown: 0,
    }));
    this.ball = { position: vec(0, 0, PITCH.ballRadius), velocity: vec(), angularVelocity: vec(), orientation: { x: 0, y: 0, z: 0, w: 1 }, flags: 0 };
    this.currentSlot = 0;
    this.tick = 0;
    this.accumulatorNs = 0;
    this.currentTime = 0;
    this.previousTime = 0;
    this.matchTime = 0;
    this.homeScore = 0;
    this.awayScore = 0;
    this.phase = MatchPhase.FirstHalf;
    this.owner = -1;
    this.lastKicker = -1;
    this.kickLock = 0;
    this.restartTimer = 0;
    this.restartKind = "none";
    this.restartTeam = 0;
    this.restartPosition = vec(0, 0, PITCH.ballRadius);
    this.lastScorer = -1;
    this.inputScratch.fill(0);
    this.latchedEdges.fill(0);
    this.previousShootHeld.fill(false);
    this.floats.fill(0);
    for (let controller = 0; controller < this.controllers.length; controller += 1) {
      this.controllers[controller].activeSlot = this.chooseInitialSlot(this.controllers[controller]);
    }
    this.writeSnapshot(0);
    this.writeSnapshot(1);
    this.writeHeader();
    this.initialized = true;
  }

  stepSimulation(deltaTimeSeconds: number, playerInputs: Float32Array): void {
    this.assertNotDeleted();
    if (!this.initialized || this.config === null) {
      throw new Error("initMatch must succeed before stepSimulation");
    }
    if (!finite(deltaTimeSeconds) || deltaTimeSeconds < 0) {
      throw new RangeError("deltaTimeSeconds must be finite and non-negative");
    }
    const expectedWords = this.controllers.length * INPUT_WORDS_PER_CONTROLLER;
    if (playerInputs.length !== expectedWords) {
      throw new RangeError(`Input length must equal controllerCount * 16 (expected ${expectedWords})`);
    }
    this.validateInputs(playerInputs);

    const clampedDelta = Math.min(deltaTimeSeconds, MAX_FRAME_DELTA_SECONDS);
    const deltaNs = Math.round(clampedDelta * 1_000_000_000);
    this.accumulatorNs = Math.min(MAX_ACCUMULATOR_NS, this.accumulatorNs + deltaNs);
    this.inputScratch.set(playerInputs);
    for (let index = 0; index < this.latchedEdges.length; index += 1) {
      if (isPressedInputWord(index % INPUT_WORDS_PER_CONTROLLER)) {
        this.inputScratch[index] = Math.max(this.inputScratch[index], this.latchedEdges[index]);
      }
    }

    let fixedSteps = 0;
    while (this.accumulatorNs >= FIXED_STEP_NS && fixedSteps < MAX_FIXED_STEPS_PER_CALL) {
      this.fixedStep(this.inputScratch);
      this.accumulatorNs -= FIXED_STEP_NS;
      fixedSteps += 1;
      this.tick += 1;
      this.previousTime = (this.tick - 1) * FIXED_DELTA_SECONDS;
      this.currentTime = this.tick * FIXED_DELTA_SECONDS;
      this.currentSlot = 1 - this.currentSlot;
      this.writeSnapshot(this.currentSlot);
      if (fixedSteps === 1) {
        this.clearPressedEdges(this.inputScratch);
        this.latchedEdges.fill(0);
      }
      this.writeHeader();
    }
    if (fixedSteps === MAX_FIXED_STEPS_PER_CALL && this.accumulatorNs >= FIXED_STEP_NS) {
      this.accumulatorNs = 0;
    }
    if (fixedSteps === 0) {
      for (let index = 0; index < this.latchedEdges.length; index += 1) {
        if (isPressedInputWord(index % INPUT_WORDS_PER_CONTROLLER)) {
          this.latchedEdges[index] = this.inputScratch[index];
        }
      }
    } else {
      // Match the native wrapper: consumed edge words are mirrored back as 0.
      for (let index = 0; index < playerInputs.length; index += 1) {
        if (isPressedInputWord(index % INPUT_WORDS_PER_CONTROLLER)) {
          playerInputs[index] = this.inputScratch[index];
        }
      }
    }
    this.writeHeader();
  }

  getMatchState(): Float32Array {
    this.assertNotDeleted();
    if (!this.initialized) {
      throw new Error("Match is not initialized");
    }
    return this.floats;
  }

  getControllerCount(): number {
    return this.controllers.length;
  }

  isInitialized(): boolean {
    return this.initialized;
  }

  delete(): void {
    this.initialized = false;
    this.deleted = true;
    this.players = [];
    this.controllers = [];
    this.config = null;
  }

  private fixedStep(inputs: Float32Array): void {
    const dt = FIXED_DELTA_SECONDS;
    this.kickLock = Math.max(0, this.kickLock - dt);
    this.updatePhase(dt);
    const intents = this.intents;
    for (let index = 0; index < this.controllers.length; index += 1) {
      readIntent(inputs, index, this.previousShootHeld[index], intents[index]);
      this.previousShootHeld[index] = intents[index].shootHeld;
    }
    this.updateControllers(dt, intents);
    this.handleControllerActions(intents);

    const chasers = this.findChasers();
    for (let index = 0; index < this.players.length; index += 1) {
      const player = this.players[index];
      player.actionCooldown = Math.max(0, player.actionCooldown - dt);
      player.celebrateTimer = Math.max(0, player.celebrateTimer - dt);
      const controlledBy = this.controllerIndexForPlayer(player);
      const desired = controlledBy >= 0
        ? this.humanVelocity(player, intents[controlledBy])
        : this.aiVelocity(index, chasers);
      this.integratePlayer(player, desired, dt);
      this.updatePlayerAnimation(player, dt);
    }
    this.separatePlayers();
    this.updateBall(dt);
    if (this.restartTimer <= 0) {
      this.updatePossession();
    }
    this.updateRestart(dt);
  }

  private updatePhase(dt: number): void {
    if (this.phase === MatchPhase.FullTime || this.phase === MatchPhase.HalfTime) {
      return;
    }
    if (this.phase !== MatchPhase.FirstHalf && this.phase !== MatchPhase.SecondHalf) {
      return;
    }
    this.matchTime += dt;
    const duration = (this.config?.durationMinutes ?? 2) * 60;
    const half = duration * 0.5;
    if (this.phase === MatchPhase.FirstHalf && this.matchTime >= half) {
      this.matchTime = half;
      this.phase = MatchPhase.HalfTime;
      this.restartKind = "halftime";
      this.restartTimer = 3;
      this.restartTeam = 1;
      this.owner = -1;
      this.ball.velocity = vec();
    } else if (this.phase === MatchPhase.SecondHalf && this.matchTime >= duration) {
      this.matchTime = duration;
      this.phase = MatchPhase.FullTime;
      this.owner = -1;
      this.ball.velocity = vec();
    }
  }

  private updateControllers(dt: number, intents: ControllerIntent[]): void {
    for (let index = 0; index < this.controllers.length; index += 1) {
      const controller = this.controllers[index];
      const intent = intents[index];
      controller.selectionCooldown = Math.max(0, controller.selectionCooldown - dt);
      if (intent.selectedSlot >= 0) {
        controller.activeSlot = intent.selectedSlot;
        controller.requestedSlot = intent.selectedSlot;
      } else if (intent.switchPlayer) {
        controller.activeSlot = this.chooseNextSlot(controller, controller.activeSlot);
        controller.selectionCooldown = 0.35;
      } else if (controller.selectionCooldown <= 0) {
        if (this.owner >= 0 && this.players[this.owner].team === controller.team) {
          controller.activeSlot = this.players[this.owner].slot;
        } else if (controller.activeSlot < 0 || controller.selectionCooldown <= 0 && this.owner < 0 && distance2d(this.players[controller.team * 11 + controller.activeSlot].position, this.ball.position) > 9) {
          controller.activeSlot = this.chooseNextSlot(controller, -1);
          controller.selectionCooldown = 0.8;
        }
      }
      controller.activeSlot = clamp(controller.activeSlot, 0, PLAYERS_PER_TEAM - 1);

      const playerIndex = controller.team * PLAYERS_PER_TEAM + controller.activeSlot;
      const hasBall = this.owner === playerIndex;
      if (intent.shootPressed) {
        controller.shootCharging = true;
        controller.shootPower = Math.max(0.12, intent.power);
      }
      if (controller.shootCharging && intent.shootHeld) {
        controller.shootPower = Math.min(1, controller.shootPower + dt / 1.1);
      }
      if (controller.shootCharging && (!intent.shootHeld || intent.shootReleased)) {
        if (hasBall && this.restartTimer <= 0) {
          this.shoot(playerIndex, controller.shootPower, false);
        }
        controller.shootCharging = false;
        controller.shootPower = 0;
      }
    }
  }

  private handleControllerActions(intents: ControllerIntent[]): void {
    for (let index = 0; index < this.controllers.length; index += 1) {
      const controller = this.controllers[index];
      const intent = intents[index];
      const playerIndex = controller.team * PLAYERS_PER_TEAM + controller.activeSlot;
      if (this.restartTimer > 0 || this.phase === MatchPhase.FullTime) continue;
      if (intent.tackle) {
        this.setAction(playerIndex, ActionState.Tackle);
        this.attemptTackle(playerIndex);
      }
      if (this.owner !== playerIndex) continue;
      if (intent.pass) this.pass(playerIndex, false);
      else if (intent.through) this.pass(playerIndex, true);
      else if (intent.lob) this.lob(playerIndex, Math.max(0.25, intent.power));
    }
  }

  private humanVelocity(player: Player, intent: ControllerIntent): Vec3 {
    const attack = player.team === 0 ? 1 : -1;
    const direction = normalize2(attack * intent.moveY, -attack * intent.moveX);
    const sprinting = intent.sprint > 0.1 && player.stamina > 0.04 && direction.length > 0.1;
    const maxSpeed = (5.1 + player.pace * 0.018) * (sprinting ? 1.48 : 1) *
      (player.action === ActionState.Tackle ? 0.55 : 1);
    // Analog movement remains proportional; digital keyboard input is full speed.
    const analogScale = Math.min(1, direction.length);
    const finalSpeed = direction.length > 0 ? maxSpeed * analogScale * (sprinting ? 1 : 0.82 + 0.18 * intent.sprint) : 0;
    if (sprinting) player.stamina = Math.max(0, player.stamina - FIXED_DELTA_SECONDS * 0.018);
    else player.stamina = Math.min(1, player.stamina + FIXED_DELTA_SECONDS * 0.01);
    return vec(direction.x * finalSpeed, direction.y * finalSpeed, 0);
  }

  private aiVelocity(index: number, chasers: [number, number]): Vec3 {
    const player = this.players[index];
    const attack = player.team === 0 ? 1 : -1;
    const ownGoalX = player.team === 0 ? -PITCH.halfLength : PITCH.halfLength;
    const opponentGoalX = -ownGoalX;
    let target = copyVec(player.formation);
    let maxSpeed = 4.7 + player.pace * 0.014;

    if (player.goalkeeper) {
      target.x = player.team === 0
        ? -52 + clamp((this.ball.position.x + 52) * 0.08, 0, 5)
        : 52 - clamp((52 - this.ball.position.x) * 0.08, 0, 5);
      target.y = clamp(this.ball.position.y * 0.22, -3.25, 3.25);
      maxSpeed = 5.8;
      if (distance2d(player.position, this.ball.position) < 4 && this.ball.position.z > 0.45 && player.action === ActionState.None) {
        this.setAction(index, ActionState.GoalkeeperDive);
      }
    } else if (this.owner === index) {
      target.x = opponentGoalX;
      target.y = clamp(player.position.y * 0.75 + Math.sin(this.matchTime * 0.7 + player.slot) * 3, -12, 12);
      maxSpeed = 5.7 + player.pace * 0.012;
      this.considerAiKick(index);
    } else {
      const possession = this.owner >= 0 ? this.players[this.owner].team : -1;
      const teamShape = possession === player.team ? attack * 5 : -attack * 4;
      target.x += clamp(this.ball.position.x * 0.42, -20, 20) + teamShape;
      target.y = target.y * 0.88 + this.ball.position.y * 0.16;
      if (chasers[player.team] === index && (possession !== player.team || this.owner < 0)) {
        target = vec(
          this.ball.position.x + this.ball.velocity.x * 0.16,
          this.ball.position.y + this.ball.velocity.y * 0.16,
          0,
        );
        maxSpeed *= 1.34;
      } else if (possession === player.team && this.owner >= 0) {
        const owner = this.players[this.owner];
        if (distance2d(player.position, owner.position) < 15) {
          target.x += attack * 4;
          target.y += player.slot % 2 === 0 ? 3 : -3;
        }
      }
    }

    // Lightweight local separation keeps the compact formation readable.
    let separationX = 0;
    let separationY = 0;
    for (const other of this.players) {
      if (other === player || other.team !== player.team) continue;
      const dx = player.position.x - other.position.x;
      const dy = player.position.y - other.position.y;
      const distance = Math.hypot(dx, dy);
      if (distance > 0.001 && distance < 2.2) {
        separationX += dx / distance * (2.2 - distance) * 0.8;
        separationY += dy / distance * (2.2 - distance) * 0.8;
      }
    }
    target.x = clamp(target.x + separationX, -57, 57);
    target.y = clamp(target.y + separationY, -38, 38);
    const direction = normalize2(target.x - player.position.x, target.y - player.position.y);
    const speed = Math.min(maxSpeed, direction.length * 1.7);
    player.stamina = Math.min(1, player.stamina + FIXED_DELTA_SECONDS * 0.008);
    return vec(direction.x * speed, direction.y * speed, 0);
  }

  private integratePlayer(player: Player, desired: Vec3, dt: number): void {
    const acceleration = player.goalkeeper ? 18 : 13;
    const maxChange = acceleration * dt;
    player.velocity.x += clamp(desired.x - player.velocity.x, -maxChange, maxChange);
    player.velocity.y += clamp(desired.y - player.velocity.y, -maxChange, maxChange);
    player.position.x = clamp(player.position.x + player.velocity.x * dt, -58, 58);
    player.position.y = clamp(player.position.y + player.velocity.y * dt, -38, 38);
    player.position.z = 0;
    const speed = Math.hypot(player.velocity.x, player.velocity.y);
    if (speed > 0.15 && player.action !== ActionState.Tackle) {
      const target = quaternionFromYaw(Math.atan2(player.velocity.y, player.velocity.x));
      player.orientation = normalizeQuaternion({
        x: player.orientation.x + (target.x - player.orientation.x) * 0.18,
        y: player.orientation.y + (target.y - player.orientation.y) * 0.18,
        z: player.orientation.z + (target.z - player.orientation.z) * 0.18,
        w: player.orientation.w + (target.w - player.orientation.w) * 0.18,
      });
    }
  }

  private updatePlayerAnimation(player: Player, dt: number): void {
    player.actionTime += dt;
    if (player.action !== ActionState.None && player.actionTime > 0.48) {
      player.action = ActionState.None;
      player.actionTime = 0;
    }
    let next = player.animation;
    if (player.celebrateTimer > 0) next = AnimationState.Celebrate;
    else if (player.action !== ActionState.None) {
      next = player.action === ActionState.Tackle ? AnimationState.Tackle
        : player.action === ActionState.GoalkeeperDive ? AnimationState.GoalkeeperDive
        : player.action === ActionState.Trap ? AnimationState.Trap
        : player.action === ActionState.Header ? AnimationState.Header
        : AnimationState.Kick;
    } else {
      const speed = Math.hypot(player.velocity.x, player.velocity.y);
      next = speed > 6.7 ? AnimationState.Sprint : speed > 0.35 ? AnimationState.Jog : AnimationState.Idle;
    }
    if (next !== player.animation) {
      player.previousAnimation = player.animation;
      player.animation = next;
      player.animationBlend = 0;
      player.animationTime = 0;
    }
    player.animationBlend = Math.min(1, player.animationBlend + dt * 5.5);
    player.animationTime += dt * (next === AnimationState.Sprint ? 1.5 : next === AnimationState.Jog ? 1.15 : 1);
  }

  private separatePlayers(): void {
    for (let left = 0; left < this.players.length; left += 1) {
      for (let right = left + 1; right < this.players.length; right += 1) {
        const a = this.players[left];
        const b = this.players[right];
        const dx = b.position.x - a.position.x;
        const dy = b.position.y - a.position.y;
        const distance = Math.hypot(dx, dy);
        const minimum = PLAYER_RADIUS * 2;
        if (distance > 1e-8 && distance < minimum) {
          const push = (minimum - distance) * 0.5 / distance;
          a.position.x -= dx * push;
          a.position.y -= dy * push;
          b.position.x += dx * push;
          b.position.y += dy * push;
        } else if (distance <= 1e-8) {
          b.position.y += 0.01;
        }
      }
    }
  }

  private updateBall(dt: number): void {
    if (this.owner >= 0 && this.kickLock <= 0 && this.restartTimer <= 0) {
      const player = this.players[this.owner];
      const facing = Math.atan2(2 * (player.orientation.w * player.orientation.z + player.orientation.x * player.orientation.y),
        1 - 2 * (player.orientation.y * player.orientation.y + player.orientation.z * player.orientation.z));
      const speed = Math.hypot(player.velocity.x, player.velocity.y);
      const dir = speed > 0.2 ? normalize2(player.velocity.x, player.velocity.y) : { x: Math.cos(facing), y: Math.sin(facing), length: 1 };
      const targetX = player.position.x + dir.x * 0.62;
      const targetY = player.position.y + dir.y * 0.62;
      const oldX = this.ball.position.x;
      const oldY = this.ball.position.y;
      this.ball.position.x += (targetX - this.ball.position.x) * Math.min(1, dt * 18);
      this.ball.position.y += (targetY - this.ball.position.y) * Math.min(1, dt * 18);
      this.ball.position.z = PITCH.ballRadius;
      this.ball.velocity.x = (this.ball.position.x - oldX) / dt;
      this.ball.velocity.y = (this.ball.position.y - oldY) / dt;
      this.ball.velocity.z = 0;
      this.ball.angularVelocity.x = this.ball.velocity.y / PITCH.ballRadius;
      this.ball.angularVelocity.y = -this.ball.velocity.x / PITCH.ballRadius;
      this.ball.angularVelocity.z *= Math.exp(-2 * dt);
      this.ball.orientation = integrateQuaternion(this.ball.orientation, this.ball.angularVelocity, dt);
      this.ball.flags = 0;
      return;
    }

    const previous = copyVec(this.ball.position);
    const wind = this.config?.wind ?? [0, 0, 0];
    const drag = Math.exp(-(0.1 + (this.config?.wetness ?? 0) * 0.08) * dt);
    this.ball.velocity.x = (this.ball.velocity.x + wind[0] * dt) * drag;
    this.ball.velocity.y = (this.ball.velocity.y + wind[1] * dt) * drag;
    this.ball.velocity.z += (-9.81 + wind[2]) * dt;
    // A small Magnus approximation makes spin visible without claiming the
    // canonical Ball::CalculatePrediction aerodynamic model.
    this.ball.velocity.x += (this.ball.angularVelocity.y * this.ball.velocity.z - this.ball.angularVelocity.z * this.ball.velocity.y) * 0.00035 * dt;
    this.ball.velocity.y += (this.ball.angularVelocity.z * this.ball.velocity.x - this.ball.angularVelocity.x * this.ball.velocity.z) * 0.00035 * dt;
    this.ball.position.x += this.ball.velocity.x * dt;
    this.ball.position.y += this.ball.velocity.y * dt;
    this.ball.position.z += this.ball.velocity.z * dt;
    this.ball.orientation = integrateQuaternion(this.ball.orientation, this.ball.angularVelocity, dt);
    const spinDecay = Math.exp(-0.45 * dt);
    this.ball.angularVelocity.x *= spinDecay;
    this.ball.angularVelocity.y *= spinDecay;
    this.ball.angularVelocity.z *= spinDecay;

    if (this.ball.position.z < PITCH.ballRadius) {
      this.ball.position.z = PITCH.ballRadius;
      if (this.ball.velocity.z < -0.65) {
        this.ball.velocity.z = -this.ball.velocity.z * 0.56;
      } else {
        this.ball.velocity.z = 0;
      }
      const friction = Math.exp(-(1.25 + (this.config?.wetness ?? 0) * 1.8) * dt);
      this.ball.velocity.x *= friction;
      this.ball.velocity.y *= friction;
      this.ball.angularVelocity.x *= 0.985;
      this.ball.angularVelocity.y *= 0.985;
    }
    if (this.restartTimer > 0 || this.phase === MatchPhase.FullTime) return;
    if (this.checkGoal(previous)) return;
    this.collideBallWithPlayers();
    if (Math.abs(this.ball.position.x) > PITCH.halfLength + 0.25 || Math.abs(this.ball.position.y) > PITCH.halfWidth + 0.2) {
      this.ball.flags |= BallFlags.OutOfPlay;
      this.owner = -1;
      this.restartKind = "out";
      this.restartTimer = 1.15;
      this.restartPosition = vec(
        clamp(this.ball.position.x, -54, 54),
        clamp(this.ball.position.y, -35, 35),
        PITCH.ballRadius,
      );
      this.ball.velocity = vec();
    }
  }

  private checkGoal(previous: Vec3): boolean {
    const rightCross = previous.x <= PITCH.halfLength && this.ball.position.x > PITCH.halfLength;
    const leftCross = previous.x >= -PITCH.halfLength && this.ball.position.x < -PITCH.halfLength;
    if (!rightCross && !leftCross) return false;
    const goalX = rightCross ? PITCH.halfLength : -PITCH.halfLength;
    const denominator = this.ball.position.x - previous.x;
    const alpha = Math.abs(denominator) > 1e-8 ? (goalX - previous.x) / denominator : 0;
    const y = previous.y + (this.ball.position.y - previous.y) * alpha;
    const z = previous.z + (this.ball.position.z - previous.z) * alpha;
    if (Math.abs(y) > PITCH.goalHalfWidth || z > PITCH.goalHeight || z < 0) return false;
    const scoringTeam: TeamId = rightCross ? 0 : 1;
    if (scoringTeam === 0) this.homeScore += 1;
    else this.awayScore += 1;
    this.lastScorer = this.lastKicker;
    if (this.lastScorer >= 0) this.players[this.lastScorer].celebrateTimer = 2.2;
    this.ball.position.x = goalX + (rightCross ? 0.12 : -0.12);
    this.ball.velocity = vec();
    this.ball.angularVelocity = vec();
    this.ball.flags |= BallFlags.InGoal | BallFlags.TouchingNet;
    this.owner = -1;
    this.restartKind = "goal";
    this.restartTimer = 2.4;
    this.restartTeam = scoringTeam === 0 ? 1 : 0;
    return true;
  }

  private collideBallWithPlayers(): void {
    for (let index = 0; index < this.players.length; index += 1) {
      if (index === this.lastKicker && this.kickLock > 0) continue;
      const player = this.players[index];
      if (this.ball.position.z > 1.25) continue;
      const normalized = normalize2(this.ball.position.x - player.position.x, this.ball.position.y - player.position.y);
      const minimum = PLAYER_RADIUS + PITCH.ballRadius;
      if (normalized.length > 0 && normalized.length < minimum) {
        this.ball.position.x = player.position.x + normalized.x * minimum;
        this.ball.position.y = player.position.y + normalized.y * minimum;
        const dot = this.ball.velocity.x * normalized.x + this.ball.velocity.y * normalized.y;
        if (dot < 0) {
          this.ball.velocity.x -= 1.45 * dot * normalized.x;
          this.ball.velocity.y -= 1.45 * dot * normalized.y;
        }
      }
    }
  }

  private updatePossession(): void {
    if (this.phase === MatchPhase.FullTime || this.phase === MatchPhase.HalfTime || this.kickLock > 0) return;
    if (this.ball.position.z > 1.45) {
      this.owner = -1;
      return;
    }
    if (this.owner >= 0) {
      const current = this.players[this.owner];
      if (distance2d(current.position, this.ball.position) <= CONTROL_RADIUS * 1.25) return;
      this.owner = -1;
    }
    let nearest = -1;
    let nearestDistance = CONTROL_RADIUS;
    for (let index = 0; index < this.players.length; index += 1) {
      const distance = distance2d(this.players[index].position, this.ball.position);
      if (distance < nearestDistance) {
        nearest = index;
        nearestDistance = distance;
      }
    }
    if (nearest >= 0) {
      const speed = Math.hypot(this.ball.velocity.x, this.ball.velocity.y, this.ball.velocity.z);
      this.owner = nearest;
      this.lastKicker = -1;
      if (speed > 5) this.setAction(nearest, ActionState.Trap);
    }
  }

  private updateRestart(dt: number): void {
    if (this.restartTimer <= 0) return;
    this.restartTimer = Math.max(0, this.restartTimer - dt);
    if (this.restartTimer > 0) return;
    if (this.restartKind === "halftime") {
      this.phase = MatchPhase.SecondHalf;
      this.resetForKickoff(this.restartTeam);
    } else if (this.restartKind === "goal") {
      this.resetForKickoff(this.restartTeam);
    } else if (this.restartKind === "out") {
      this.ball.position = copyVec(this.restartPosition);
      this.ball.velocity = vec();
      this.ball.angularVelocity = vec();
      this.ball.flags = 0;
      this.owner = -1;
      this.kickLock = 0.15;
    }
    this.restartKind = "none";
  }

  private resetForKickoff(team: TeamId): void {
    for (const player of this.players) {
      player.position = copyVec(player.formation);
      player.velocity = vec();
      player.action = ActionState.None;
      player.actionTime = 0;
      player.celebrateTimer = 0;
      player.orientation = quaternionFromYaw(player.team === 0 ? 0 : Math.PI);
    }
    const kickoffPlayer = team * PLAYERS_PER_TEAM + 9;
    this.players[kickoffPlayer].position.x = team === 0 ? -0.7 : 0.7;
    this.players[kickoffPlayer].position.y = 0;
    this.ball.position = vec(0, 0, PITCH.ballRadius);
    this.ball.velocity = vec();
    this.ball.angularVelocity = vec();
    this.ball.orientation = { x: 0, y: 0, z: 0, w: 1 };
    this.ball.flags = 0;
    this.owner = -1;
    this.lastKicker = -1;
    this.kickLock = 0.12;
    for (const controller of this.controllers) {
      if (controller.team === team) controller.activeSlot = 9;
    }
  }

  private considerAiKick(index: number): void {
    const player = this.players[index];
    if (player.actionCooldown > 0 || this.restartTimer > 0 || this.isControlled(player)) return;
    const attack = player.team === 0 ? 1 : -1;
    const goalDistance = Math.hypot(attack * PITCH.halfLength - player.position.x, player.position.y);
    const roll = this.random();
    if (goalDistance < 25 && Math.abs(player.position.y) < 20 && roll < 0.009) {
      this.shoot(index, 0.55 + this.random() * 0.35, false);
      player.actionCooldown = 1.1;
    } else if (roll < 0.014) {
      this.pass(index, this.random() < 0.28);
      player.actionCooldown = 0.65 + this.random() * 0.5;
    }
  }

  private pass(index: number, through: boolean): void {
    const player = this.players[index];
    let best = -1;
    let bestScore = -Infinity;
    const attack = player.team === 0 ? 1 : -1;
    for (const mate of this.players) {
      if (mate.team !== player.team || mate.slot === player.slot || mate.goalkeeper) continue;
      const distance = distance2d(player.position, mate.position);
      if (distance < 2 || distance > 42) continue;
      const score = attack * (mate.position.x - player.position.x) * 0.32 - distance * 0.07 + mate.position.x * attack * 0.025;
      if (score > bestScore) {
        bestScore = score;
        best = mate.team * PLAYERS_PER_TEAM + mate.slot;
      }
    }
    if (best < 0) return;
    const mate = this.players[best];
    const target = vec(mate.position.x + (through ? attack * 9 : mate.velocity.x * 0.25),
      mate.position.y + (through ? 0 : mate.velocity.y * 0.25), 0);
    const distance = distance2d(player.position, target);
    this.kick(index, target, clamp(10 + distance * 0.32, 12, 23), through ? 1.2 : 0.25,
      through ? ActionState.ThroughBall : ActionState.ShortPass);
  }

  private lob(index: number, power: number): void {
    const player = this.players[index];
    const attack = player.team === 0 ? 1 : -1;
    this.kick(index, vec(player.position.x + attack * (15 + power * 15), player.position.y * 0.6, 0),
      12 + power * 7, 5.5 + power * 3.5, ActionState.Lob);
  }

  private shoot(index: number, power: number, lofted: boolean): void {
    const player = this.players[index];
    const attack = player.team === 0 ? 1 : -1;
    const targetY = clamp(player.position.y * 0.25 + (this.random() - 0.5) * 5.5, -3.45, 3.45);
    this.kick(index, vec(attack * (PITCH.halfLength + 0.4), targetY, 0),
      19 + power * 13 + player.shooting * 0.025,
      lofted ? 5 : 0.3 + power * 1.7,
      ActionState.Shoot);
  }

  private kick(index: number, target: Vec3, speed: number, loft: number, action: ActionState): void {
    const player = this.players[index];
    const direction = normalize2(target.x - this.ball.position.x, target.y - this.ball.position.y);
    if (direction.length < 0.001) return;
    this.ball.velocity = vec(direction.x * speed, direction.y * speed, loft);
    this.ball.angularVelocity = vec(direction.y * speed / PITCH.ballRadius * 0.35,
      -direction.x * speed / PITCH.ballRadius * 0.35, (this.random() - 0.5) * 8);
    this.ball.flags = 0;
    this.owner = -1;
    this.lastKicker = index;
    this.kickLock = 0.18;
    this.setAction(index, action);
  }

  private attemptTackle(index: number): void {
    if (this.owner < 0 || this.owner === index) return;
    const tackler = this.players[index];
    const owner = this.players[this.owner];
    if (tackler.team === owner.team || distance2d(tackler.position, owner.position) > 1.35) return;
    const success = clamp(0.72 + (tackler.stamina - owner.stamina) * 0.35 - distance2d(tackler.position, owner.position) * 0.2, 0.2, 0.92);
    if (this.random() < success) {
      const previousOwner = this.owner;
      this.owner = index;
      this.lastKicker = -1;
      this.ball.velocity.x *= 0.25;
      this.ball.velocity.y *= 0.25;
      this.setAction(previousOwner, ActionState.Trap);
    }
  }

  private setAction(index: number, action: ActionState): void {
    const player = this.players[index];
    if (!player || player.action === action && player.actionTime < 0.1) return;
    player.previousAnimation = player.animation;
    player.action = action;
    player.actionTime = 0;
    player.animationBlend = 0;
    player.animation = action === ActionState.Tackle ? AnimationState.Tackle
      : action === ActionState.GoalkeeperDive ? AnimationState.GoalkeeperDive
      : action === ActionState.Trap ? AnimationState.Trap
      : action === ActionState.Header ? AnimationState.Header
      : AnimationState.Kick;
  }

  private findChasers(): [number, number] {
    const result: [number, number] = [-1, -1];
    const best = [Infinity, Infinity];
    for (let index = 0; index < this.players.length; index += 1) {
      const player = this.players[index];
      if (player.goalkeeper) continue;
      const distance = distance2d(player.position, this.ball.position);
      if (distance < best[player.team]) {
        best[player.team] = distance;
        result[player.team] = index;
      }
    }
    return result;
  }

  private chooseInitialSlot(controller: ControllerState): number {
    if (controller.requestedSlot >= 0) return controller.requestedSlot;
    return this.chooseNextSlot(controller, -1);
  }

  private chooseNextSlot(controller: ControllerState, current: number): number {
    const candidates = this.players
      .map((player, index) => ({ player, index }))
      .filter(({ player }) => player.team === controller.team && !player.goalkeeper)
      .sort((left, right) => {
        const leftDistance = distance2d(left.player.position, this.ball.position);
        const rightDistance = distance2d(right.player.position, this.ball.position);
        return leftDistance - rightDistance || left.index - right.index;
      });
    if (candidates.length === 0) return 0;
    if (current < 0) return candidates[0].player.slot;
    const currentPosition = candidates.findIndex(({ player }) => player.slot === current);
    return candidates[(currentPosition + 1 + candidates.length) % candidates.length].player.slot;
  }

  private isControlled(player: Player): boolean {
    return this.controllerIndexForPlayer(player) >= 0;
  }

  private controllerIndexForPlayer(player: Player): number {
    for (let index = 0; index < this.controllers.length; index += 1) {
      const controller = this.controllers[index];
      if (controller.team === player.team && controller.activeSlot === player.slot) return index;
    }
    return -1;
  }

  private writeSnapshot(slot: number): void {
    const base = slotOffsetWords(slot);
    const ball = this.ball;
    this.floats[base + BallWord.PositionX] = ball.position.x;
    this.floats[base + BallWord.PositionY] = ball.position.y;
    this.floats[base + BallWord.PositionZ] = ball.position.z;
    this.floats[base + BallWord.OrientationX] = ball.orientation.x;
    this.floats[base + BallWord.OrientationY] = ball.orientation.y;
    this.floats[base + BallWord.OrientationZ] = ball.orientation.z;
    this.floats[base + BallWord.OrientationW] = ball.orientation.w;
    this.floats[base + BallWord.VelocityX] = ball.velocity.x;
    this.floats[base + BallWord.VelocityY] = ball.velocity.y;
    this.floats[base + BallWord.VelocityZ] = ball.velocity.z;
    this.floats[base + BallWord.AngularVelocityX] = ball.angularVelocity.x;
    this.floats[base + BallWord.AngularVelocityY] = ball.angularVelocity.y;
    this.floats[base + BallWord.AngularVelocityZ] = ball.angularVelocity.z;
    this.floats[base + BallWord.AnimationState] = 0;
    this.floats[base + BallWord.ActionState] = this.owner >= 0 ? ActionState.Trap : ActionState.None;
    this.floats[base + BallWord.Flags] = ball.flags;

    for (let index = 0; index < PLAYER_COUNT; index += 1) {
      const player = this.players[index];
      const offset = playerOffsetWords(slot, index);
      const speed = Math.hypot(player.velocity.x, player.velocity.y);
      const controlled = this.isControlled(player);
      this.floats[offset + PlayerWord.PositionX] = player.position.x;
      this.floats[offset + PlayerWord.PositionY] = player.position.y;
      this.floats[offset + PlayerWord.PositionZ] = player.position.z;
      this.floats[offset + PlayerWord.OrientationX] = player.orientation.x;
      this.floats[offset + PlayerWord.OrientationY] = player.orientation.y;
      this.floats[offset + PlayerWord.OrientationZ] = player.orientation.z;
      this.floats[offset + PlayerWord.OrientationW] = player.orientation.w;
      this.floats[offset + PlayerWord.VelocityX] = player.velocity.x;
      this.floats[offset + PlayerWord.VelocityY] = player.velocity.y;
      this.floats[offset + PlayerWord.VelocityZ] = player.velocity.z;
      this.floats[offset + PlayerWord.AnimationState] = player.animation;
      this.floats[offset + PlayerWord.PreviousAnimationState] = player.previousAnimation;
      this.floats[offset + PlayerWord.AnimationBlend] = player.animationBlend;
      this.floats[offset + PlayerWord.AnimationTimeSeconds] = player.animationTime;
      this.floats[offset + PlayerWord.ActionState] = player.action;
      this.floats[offset + PlayerWord.ActionTimeSeconds] = player.actionTime;
      this.floats[offset + PlayerWord.TeamId] = player.team;
      this.floats[offset + PlayerWord.Slot] = player.slot;
      this.floats[offset + PlayerWord.Active] = 1;
      this.floats[offset + PlayerWord.Controlled] = controlled ? 1 : 0;
      this.floats[offset + PlayerWord.HasBall] = this.owner === index ? 1 : 0;
      this.floats[offset + PlayerWord.Stamina] = player.stamina;
      this.floats[offset + PlayerWord.Speed] = speed;
      this.floats[offset + PlayerWord.Flags] = player.goalkeeper ? PlayerFlags.Goalkeeper : 0;
    }
  }

  private setUint(word: number, value: number): void {
    this.integers.setUint32(word * 4, value >>> 0, true);
  }

  private setInt(word: number, value: number): void {
    this.integers.setInt32(word * 4, value | 0, true);
  }

  private writeHeader(): void {
    this.setUint(HeaderWord.Magic, STATE_MAGIC);
    this.setUint(HeaderWord.SchemaVersion, STATE_SCHEMA_VERSION);
    this.setUint(HeaderWord.Tick, this.tick);
    this.setUint(HeaderWord.CurrentSlot, this.currentSlot);
    this.floats[HeaderWord.CurrentTimeSeconds] = this.currentTime;
    this.floats[HeaderWord.PreviousTimeSeconds] = this.previousTime;
    this.floats[HeaderWord.FixedDeltaSeconds] = FIXED_DELTA_SECONDS;
    this.floats[HeaderWord.AccumulatorSeconds] = this.accumulatorNs / 1_000_000_000;
    this.setInt(HeaderWord.HomeScore, this.homeScore);
    this.setInt(HeaderWord.AwayScore, this.awayScore);
    this.setInt(HeaderWord.Phase, this.phase);
    const active = this.controllers.length > 0
      ? this.controllers[0].team * PLAYERS_PER_TEAM + this.controllers[0].activeSlot
      : -1;
    this.setInt(HeaderWord.ActivePlayerIndex, active);
    this.setInt(HeaderWord.ControllerCount, this.controllers.length);
    this.setInt(HeaderWord.PossessionTeam, this.owner >= 0 ? this.players[this.owner].team : -1);
    this.setUint(HeaderWord.SlotWordCount, SLOT_WORDS);
    let flags = MatchFlags.InPlay;
    if (this.restartTimer > 0) flags |= MatchFlags.SetPiece;
    if (this.phase === MatchPhase.FullTime) flags |= MatchFlags.GameOver;
    if (this.phase === MatchPhase.HalfTime || this.phase === MatchPhase.FullTime) flags &= ~MatchFlags.InPlay;
    this.setUint(HeaderWord.Flags, flags);
  }

  private validateConfig(config: MatchConfig): void {
    if (!config || !finite(config.durationMinutes) || config.durationMinutes <= 0) {
      throw new RangeError("durationMinutes must be finite and greater than zero");
    }
    if (!finite(config.wetness) || config.wetness < 0 || config.wetness > 1) {
      throw new RangeError("wetness must be in [0,1]");
    }
    if (!config.wind.every(finite)) throw new RangeError("wind must contain finite values");
    for (const team of [config.home, config.away]) {
      if (!team || team.players.length !== PLAYERS_PER_TEAM) {
        throw new RangeError("Each team requires exactly eleven players");
      }
      for (const player of team.players) {
        if (!player.formationPosition.every(finite)) throw new RangeError("Formation positions must be finite");
        for (const value of Object.values(player.attributes ?? {})) {
          if (!finite(value)) throw new RangeError("Player attributes must be finite");
        }
      }
    }
    if (config.controllers.length > MAX_CONTROLLERS) throw new RangeError("At most two controllers are supported");
    for (const controller of config.controllers) {
      if (controller.team !== 0 && controller.team !== 1) throw new RangeError("Controller team must be 0 or 1");
      if (!Number.isInteger(controller.playerSlot) || controller.playerSlot < -1 || controller.playerSlot >= PLAYERS_PER_TEAM) {
        throw new RangeError("Controller playerSlot must be -1 or 0..10");
      }
    }
  }

  private validateInputs(inputs: Float32Array): void {
    for (let controller = 0; controller < this.controllers.length; controller += 1) {
      const base = controller * INPUT_WORDS_PER_CONTROLLER;
      for (let word = 0; word < INPUT_WORDS_PER_CONTROLLER; word += 1) {
        if (!finite(inputs[base + word])) throw new RangeError("Input words must be finite");
      }
      const x = inputs[base + InputWord.MoveX];
      const y = inputs[base + InputWord.MoveY];
      if (x < -1 || x > 1 || y < -1 || y > 1 || x * x + y * y > 1.0001) {
        throw new RangeError("Movement must be a unit-bounded analog vector");
      }
      for (const word of [InputWord.Sprint, InputWord.PassHeld, InputWord.ThroughHeld, InputWord.ShootHeld, InputWord.LobHeld, InputWord.TackleHeld, InputWord.Power]) {
        const value = inputs[base + word];
        if (value < 0 || value > 1) throw new RangeError("Held, sprint, and power inputs must be in [0,1]");
      }
      for (let word = 0; word < INPUT_WORDS_PER_CONTROLLER; word += 1) {
        if (isPressedInputWord(word) && inputs[base + word] !== 0 && inputs[base + word] !== 1) {
          throw new RangeError("Pressed inputs must be exactly 0 or 1");
        }
      }
      const selected = inputs[base + InputWord.SelectedPlayerSlot];
      if (!Number.isInteger(selected) || selected < -1 || selected >= PLAYERS_PER_TEAM) {
        throw new RangeError("Selected player slot must be -1 or an integer 0..10");
      }
    }
  }

  private clearPressedEdges(inputs: Float32Array): void {
    for (let index = 0; index < inputs.length; index += 1) {
      if (isPressedInputWord(index % INPUT_WORDS_PER_CONTROLLER)) inputs[index] = 0;
    }
  }

  private assertNotDeleted(): void {
    if (this.deleted) throw new Error("CompactEngine has been deleted");
  }
}

export function createCompactSession(config: MatchConfig): MatchSession {
  const session = new MatchSession(new CompactEngine());
  session.initMatch(config);
  return session;
}

// Keep this module's public alternative status impossible to miss in logs.
export const compactEngineNotice = COMPACT_ENGINE_LABEL;
