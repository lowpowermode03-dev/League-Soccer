import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createInputBuffer, HeaderWord, MatchPhase } from "../src/engine/abi";
import { CompactEngine } from "../src/engine/compactEngine";
import { createDemoConfig } from "../src/engine/demoConfig";
import { simulationQuaternionToThree, simulationVectorToThree } from "../src/render/coordinates";

function engineWithConfig(config = createDemoConfig()): CompactEngine {
  const engine = new CompactEngine();
  engine.initMatch(config);
  return engine;
}

function header(engine: CompactEngine): DataView {
  return new DataView(engine.getMatchState().buffer, engine.getMatchState().byteOffset, engine.getMatchState().byteLength);
}

describe("compact physics and match progression", () => {
  it("detects a goal crossing and increments only the attacking team score", () => {
    const engine = engineWithConfig();
    const internal = engine as unknown as {
      ball: { position: { x: number; y: number; z: number }; velocity: { x: number; y: number; z: number } };
      owner: number;
      restartTimer: number;
      kickLock: number;
    };
    internal.ball.position.x = 54.99;
    internal.ball.position.y = 0;
    internal.ball.position.z = 0.11;
    internal.ball.velocity.x = 20;
    internal.ball.velocity.y = 0;
    internal.ball.velocity.z = 0;
    internal.owner = -1;
    internal.restartTimer = 0;
    internal.kickLock = 0;
    engine.stepSimulation(0.01, createInputBuffer(1));
    expect(header(engine).getInt32(HeaderWord.HomeScore * 4, true)).toBe(1);
    expect(header(engine).getInt32(HeaderWord.AwayScore * 4, true)).toBe(0);
    expect(internal.restartTimer).toBeGreaterThan(0);
    engine.delete();
  });

  it("marks a wide ball out of play and schedules a restart", () => {
    const engine = engineWithConfig();
    const internal = engine as unknown as {
      ball: { position: { x: number; y: number; z: number }; velocity: { x: number; y: number; z: number }; flags: number };
      owner: number;
      restartTimer: number;
      restartKind: string;
      kickLock: number;
    };
    internal.ball.position.x = 0;
    internal.ball.position.y = 36.19;
    internal.ball.position.z = 0.11;
    internal.ball.velocity.x = 0;
    internal.ball.velocity.y = 8;
    internal.ball.velocity.z = 0;
    internal.owner = -1;
    internal.restartTimer = 0;
    internal.kickLock = 0;
    engine.stepSimulation(0.01, createInputBuffer(1));
    expect(internal.restartKind).toBe("out");
    expect(internal.restartTimer).toBeGreaterThan(0);
    expect(internal.ball.flags & 4).toBe(4);
    engine.delete();
  });

  it("transitions through half time and full time using the configured duration", () => {
    const engine = engineWithConfig({ ...createDemoConfig(), durationMinutes: 0.001 });
    const inputs = createInputBuffer(1);
    for (let index = 0; index < 3; index += 1) engine.stepSimulation(0.01, inputs);
    expect(header(engine).getInt32(HeaderWord.Phase * 4, true)).toBe(MatchPhase.HalfTime);
    for (let index = 0; index < 300; index += 1) engine.stepSimulation(0.01, inputs);
    expect(header(engine).getInt32(HeaderWord.Phase * 4, true)).toBe(MatchPhase.SecondHalf);
    for (let index = 0; index < 4; index += 1) engine.stepSimulation(0.01, inputs);
    expect(header(engine).getInt32(HeaderWord.Phase * 4, true)).toBe(MatchPhase.FullTime);
    engine.delete();
  });
});

describe("simulation/render coordinate conversion", () => {
  it("uses the proper Z-up to Y-up basis for vectors", () => {
    const result = simulationVectorToThree(1, 2, 3, new THREE.Vector3());
    expect(result.x).toBeCloseTo(1);
    expect(result.y).toBeCloseTo(3);
    expect(result.z).toBeCloseTo(-2);
  });

  it("conjugates quaternions instead of merely swapping components", () => {
    const identity = simulationQuaternionToThree(0, 0, 0, 1, new THREE.Quaternion());
    expect(identity.x).toBeCloseTo(0);
    expect(identity.y).toBeCloseTo(0);
    expect(identity.z).toBeCloseTo(0);
    expect(identity.w).toBeCloseTo(1);
    const half = Math.PI / 4;
    const yaw = simulationQuaternionToThree(0, 0, Math.sin(half), Math.cos(half), new THREE.Quaternion());
    const forward = new THREE.Vector3(1, 0, 0).applyQuaternion(yaw);
    expect(forward.x).toBeCloseTo(0);
    expect(forward.y).toBeCloseTo(0);
    expect(forward.z).toBeCloseTo(-1);
  });
});
