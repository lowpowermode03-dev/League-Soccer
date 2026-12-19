import { describe, expect, it } from "vitest";
import {
  createInputBuffer,
  HeaderWord,
  InputWord,
  MatchPhase,
  MatchSession,
  PLAYER_COUNT,
  PlayerWord,
  STATE_BYTE_COUNT,
  STATE_MAGIC,
  STATE_WORD_COUNT,
} from "../src/engine/abi";
import { CompactEngine, createCompactSession } from "../src/engine/compactEngine";
import { createDemoConfig } from "../src/engine/demoConfig";

function initializedEngine(): CompactEngine {
  const engine = new CompactEngine();
  engine.initMatch(createDemoConfig());
  return engine;
}

describe("compact alternative engine ABI", () => {
  it("publishes the shared flat state and identical initial snapshots", () => {
    const session = createCompactSession(createDemoConfig());
    const state = session.state;
    expect(state.floats.byteLength).toBe(STATE_BYTE_COUNT);
    expect(state.floats.length).toBe(STATE_WORD_COUNT);
    expect(state.header.getUint32(HeaderWord.Magic * 4, true)).toBe(STATE_MAGIC);
    expect(state.tick).toBe(0);
    expect(state.phase).toBe(MatchPhase.FirstHalf);
    expect(state.controllerCount).toBe(1);
    expect(state.ball(0)).toEqual(state.ball(1));
    for (let index = 0; index < PLAYER_COUNT; index += 1) {
      expect(state.player(index, 0)).toEqual(state.player(index, 1));
      expect(state.player(index)[PlayerWord.TeamId]).toBe(Math.floor(index / 11));
      expect(state.player(index)[PlayerWord.Slot]).toBe(index % 11);
    }
    session.delete();
  });

  it("uses a bounded fixed-step clock and latches a pressed edge across a short frame", () => {
    const engine = initializedEngine();
    const inputs = createInputBuffer(1);
    inputs[InputWord.PassPressed] = 1;
    engine.stepSimulation(0.004, inputs);
    expect(engine.getMatchState()).toBeDefined();
    const view = new MatchSession(engine).state;
    // The temporary session above only reads; use a DataView for the header.
    const header = new DataView(engine.getMatchState().buffer);
    expect(header.getUint32(HeaderWord.Tick * 4, true)).toBe(0);
    expect(inputs[InputWord.PassPressed]).toBe(1);
    engine.stepSimulation(0.006, inputs);
    expect(header.getUint32(HeaderWord.Tick * 4, true)).toBe(1);
    expect(inputs[InputWord.PassPressed]).toBe(0);
    engine.stepSimulation(2, createInputBuffer(1));
    expect(header.getUint32(HeaderWord.Tick * 4, true)).toBe(11);
    expect(view.floats).toBeDefined();
    engine.delete();
  });

  it("rejects malformed input instead of allowing non-finite simulation state", () => {
    const engine = initializedEngine();
    const inputs = createInputBuffer(1);
    inputs[InputWord.MoveX] = Number.NaN;
    expect(() => engine.stepSimulation(0.01, inputs)).toThrow(/finite/i);
    inputs[InputWord.MoveX] = 1;
    inputs[InputWord.MoveY] = 1;
    expect(() => engine.stepSimulation(0.01, inputs)).toThrow(/unit-bounded/i);
    expect(() => engine.stepSimulation(0.01, new Float32Array(1))).toThrow(/length/i);
    engine.delete();
  });

  it("is deterministic for identical fixed-step input streams", () => {
    const left = initializedEngine();
    const right = initializedEngine();
    const leftInputs = createInputBuffer(1);
    const rightInputs = createInputBuffer(1);
    for (let frame = 0; frame < 240; frame += 1) {
      for (const inputs of [leftInputs, rightInputs]) {
        inputs.fill(0);
        inputs[InputWord.SelectedPlayerSlot] = -1;
        inputs[InputWord.MoveX] = Math.sin(frame * 0.037) * 0.7;
        inputs[InputWord.MoveY] = Math.cos(frame * 0.029) * 0.7;
        inputs[InputWord.Sprint] = frame % 30 < 12 ? 1 : 0;
        inputs[InputWord.PassPressed] = frame % 47 === 0 ? 1 : 0;
        inputs[InputWord.ShootHeld] = frame % 61 < 8 ? 1 : 0;
        inputs[InputWord.ShootPressed] = frame % 61 === 0 ? 1 : 0;
        inputs[InputWord.Power] = frame % 61 < 8 ? (frame % 61) / 8 : 0;
      }
      left.stepSimulation(0.01, leftInputs);
      right.stepSimulation(0.01, rightInputs);
    }
    expect(Array.from(left.getMatchState())).toEqual(Array.from(right.getMatchState()));
    left.delete();
    right.delete();
  });

  it("reinitializes both snapshots and supports zero or two controllers", () => {
    const engine = initializedEngine();
    const inputs = createInputBuffer(1);
    inputs[InputWord.MoveY] = 1;
    engine.stepSimulation(0.01, inputs);
    expect(new DataView(engine.getMatchState().buffer).getUint32(HeaderWord.Tick * 4, true)).toBe(1);
    engine.initMatch(createDemoConfig());
    const reset = new DataView(engine.getMatchState().buffer);
    expect(reset.getUint32(HeaderWord.Tick * 4, true)).toBe(0);
    expect(reset.getInt32(HeaderWord.HomeScore * 4, true)).toBe(0);
    engine.delete();

    const zeroConfig = { ...createDemoConfig(), controllers: [] };
    const zero = new CompactEngine();
    zero.initMatch(zeroConfig);
    zero.stepSimulation(0.01, createInputBuffer(0));
    const zeroHeader = new DataView(zero.getMatchState().buffer);
    expect(zero.getControllerCount()).toBe(0);
    expect(zeroHeader.getInt32(HeaderWord.ActivePlayerIndex * 4, true)).toBe(-1);
    zero.delete();

    const twoConfig = { ...createDemoConfig(), controllers: [{ team: 0 as const, playerSlot: -1 }, { team: 1 as const, playerSlot: -1 }] };
    const two = new CompactEngine();
    two.initMatch(twoConfig);
    two.stepSimulation(0.01, createInputBuffer(2));
    expect(two.getControllerCount()).toBe(2);
    expect(new DataView(two.getMatchState().buffer).getInt32(HeaderWord.ControllerCount * 4, true)).toBe(2);
    two.delete();
  });

  it("does not silently become a different engine after deletion", () => {
    const engine = initializedEngine();
    engine.delete();
    expect(engine.isInitialized()).toBe(false);
    expect(() => engine.getMatchState()).toThrow(/deleted/i);
  });
});
