import {
  createInputBuffer,
  INPUT_WORDS_PER_CONTROLLER,
  InputWord,
} from "../engine/abi";
import { clamp, normalize2 } from "../engine/math";

type InputWordValue = typeof InputWord[keyof typeof InputWord];

const KEY_BINDINGS: Readonly<Record<string, InputWordValue>> = {
  KeyJ: InputWord.PassHeld,
  KeyK: InputWord.ThroughHeld,
  KeyL: InputWord.ShootHeld,
  KeyI: InputWord.LobHeld,
  KeyU: InputWord.TackleHeld,
};

const PRESSED_FOR_HELD: Readonly<Partial<Record<InputWordValue, InputWordValue>>> = {
  [InputWord.PassHeld]: InputWord.PassPressed,
  [InputWord.ThroughHeld]: InputWord.ThroughPressed,
  [InputWord.ShootHeld]: InputWord.ShootPressed,
  [InputWord.LobHeld]: InputWord.LobPressed,
  [InputWord.TackleHeld]: InputWord.TacklePressed,
};

const GAME_KEYS = new Set([
  "KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
  "ShiftLeft", "ShiftRight", "KeyJ", "KeyK", "KeyL", "KeyI", "KeyU", "KeyQ", "Space",
]);

/** Keyboard/gamepad adapter with pressed edges held until a fixed step consumes them. */
export class InputController {
  readonly inputs = createInputBuffer(1);
  private readonly keys = new Set<string>();
  private readonly pressed = new Set<number>();
  private readonly previousGamepadButtons: boolean[] = [];
  private gamepadIndex: number | null = null;
  private shootHeld = false;
  private shotPower = 0;
  private resetPowerAfterStep = false;
  private device: "KEYBOARD" | "GAMEPAD" = "KEYBOARD";
  private disposed = false;

  constructor(private readonly target: Window = window) {
    this.target.addEventListener("keydown", this.onKeyDown, { passive: false });
    this.target.addEventListener("keyup", this.onKeyUp, { passive: false });
    this.target.addEventListener("blur", this.onBlur);
    this.inputs[InputWord.SelectedPlayerSlot] = -1;
  }

  /** Call once per render frame, before stepSimulation. */
  sample(deltaSeconds: number): Float32Array {
    if (this.disposed) return this.inputs;
    const gamepad = this.readGamepad();
    let moveX = (this.keys.has("KeyD") || this.keys.has("ArrowRight") ? 1 : 0) -
      (this.keys.has("KeyA") || this.keys.has("ArrowLeft") ? 1 : 0);
    let moveY = (this.keys.has("KeyW") || this.keys.has("ArrowUp") ? 1 : 0) -
      (this.keys.has("KeyS") || this.keys.has("ArrowDown") ? 1 : 0);
    let sprint = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") ? 1 : 0;
    const held: Partial<Record<InputWordValue, number>> = {};

    if (gamepad) {
      this.device = "GAMEPAD";
      const axisX = Math.abs(gamepad.axes[0] ?? 0) > 0.16 ? gamepad.axes[0] : 0;
      const axisY = Math.abs(gamepad.axes[1] ?? 0) > 0.16 ? -(gamepad.axes[1] ?? 0) : 0;
      moveX += axisX + ((gamepad.buttons[15]?.pressed ? 1 : 0) - (gamepad.buttons[14]?.pressed ? 1 : 0));
      moveY += axisY + ((gamepad.buttons[12]?.pressed ? 1 : 0) - (gamepad.buttons[13]?.pressed ? 1 : 0));
      sprint = Math.max(sprint, gamepad.buttons[5]?.value ?? (gamepad.buttons[5]?.pressed ? 1 : 0), gamepad.buttons[10]?.value ?? 0);
      this.mapGamepadButton(gamepad, 0, InputWord.PassHeld, held);
      this.mapGamepadButton(gamepad, 2, InputWord.ThroughHeld, held);
      this.mapGamepadButton(gamepad, 7, InputWord.ShootHeld, held);
      this.mapGamepadButton(gamepad, 6, InputWord.LobHeld, held);
      this.mapGamepadButton(gamepad, 1, InputWord.TackleHeld, held);
      this.mapGamepadButton(gamepad, 3, InputWord.SwitchPressed, held);
    }

    for (const [code, word] of Object.entries(KEY_BINDINGS)) {
      if (this.keys.has(code)) held[word] = 1;
    }
    if (this.keys.has("KeyQ")) {
      // KeyQ is edge-triggered in onKeyDown; holding it must not repeatedly switch.
    }
    const movement = normalize2(clamp(moveX, -1, 1), clamp(moveY, -1, 1));
    const magnitude = Math.min(1, Math.hypot(moveX, moveY));
    this.inputs[InputWord.MoveX] = movement.length > 0 ? movement.x * magnitude : 0;
    this.inputs[InputWord.MoveY] = movement.length > 0 ? movement.y * magnitude : 0;
    this.inputs[InputWord.Sprint] = clamp(sprint, 0, 1);
    for (const word of [InputWord.PassHeld, InputWord.ThroughHeld, InputWord.ShootHeld, InputWord.LobHeld, InputWord.TackleHeld]) {
      this.inputs[word] = held[word] ?? 0;
    }

    const nextShootHeld = (held[InputWord.ShootHeld] ?? 0) > 0.5;
    if (nextShootHeld) {
      this.shotPower = Math.min(1, this.shotPower + Math.max(0, deltaSeconds) / 1.1);
      this.resetPowerAfterStep = false;
    } else if (this.shootHeld) {
      // Keep the release frame's power available to the engine/HUD.
      this.resetPowerAfterStep = true;
    } else if (!this.resetPowerAfterStep) {
      this.shotPower = 0;
    }
    this.shootHeld = nextShootHeld;
    this.inputs[InputWord.Power] = this.shotPower;
    this.inputs[InputWord.SelectedPlayerSlot] = -1;

    for (const word of this.pressed) this.inputs[word] = 1;
    return this.inputs;
  }

  /** Call immediately after stepSimulation; unconsumed edges remain latched. */
  afterStep(): void {
    for (const word of [...this.pressed]) {
      if (this.inputs[word] === 0) this.pressed.delete(word);
    }
    if (this.resetPowerAfterStep) {
      this.shotPower = 0;
      this.resetPowerAfterStep = false;
      this.inputs[InputWord.Power] = 0;
    }
  }

  get power(): number {
    return this.shotPower;
  }

  get shooting(): boolean {
    return this.shootHeld;
  }

  get inputDevice(): string {
    return this.device;
  }

  dispose(): void {
    this.disposed = true;
    this.target.removeEventListener("keydown", this.onKeyDown);
    this.target.removeEventListener("keyup", this.onKeyUp);
    this.target.removeEventListener("blur", this.onBlur);
    this.keys.clear();
    this.pressed.clear();
  }

  private mapGamepadButton(
    gamepad: Gamepad,
    buttonIndex: number,
    word: InputWordValue,
    held: Partial<Record<InputWordValue, number>>,
  ): void {
    const button = gamepad.buttons[buttonIndex];
    const value = button?.value ?? (button?.pressed ? 1 : 0);
    const isHeld = value > 0.5;
    held[word] = value;
    const wasHeld = this.previousGamepadButtons[buttonIndex] ?? false;
    if (isHeld && !wasHeld) {
      const pressedWord = PRESSED_FOR_HELD[word] ?? (word === InputWord.SwitchPressed ? InputWord.SwitchPressed : undefined);
      if (pressedWord !== undefined) this.pressed.add(pressedWord);
    }
    this.previousGamepadButtons[buttonIndex] = isHeld;
  }

  private readGamepad(): Gamepad | null {
    const navigatorWithGamepads = this.target.navigator as Navigator & {
      getGamepads?: () => (Gamepad | null)[];
    };
    if (!navigatorWithGamepads.getGamepads) return null;
    const gamepads = navigatorWithGamepads.getGamepads();
    if (this.gamepadIndex !== null) {
      const current = gamepads[this.gamepadIndex];
      if (current) return current;
      this.gamepadIndex = null;
    }
    for (let index = 0; index < gamepads.length; index += 1) {
      const gamepad = gamepads[index];
      if (gamepad) {
        this.gamepadIndex = index;
        return gamepad;
      }
    }
    return null;
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (GAME_KEYS.has(event.code)) event.preventDefault();
    if (event.repeat) return;
    this.keys.add(event.code);
    this.device = "KEYBOARD";
    const heldWord = KEY_BINDINGS[event.code];
    if (heldWord !== undefined) {
      const pressedWord = PRESSED_FOR_HELD[heldWord];
      if (pressedWord !== undefined) this.pressed.add(pressedWord);
    }
    if (event.code === "KeyQ") this.pressed.add(InputWord.SwitchPressed);
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    if (GAME_KEYS.has(event.code)) event.preventDefault();
    this.keys.delete(event.code);
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.previousGamepadButtons.fill(false);
  };
}

// Keep the ABI word count visible to consumers inspecting this adapter.
export const INPUT_RECORD_WORDS = INPUT_WORDS_PER_CONTROLLER;
