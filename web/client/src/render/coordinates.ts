import * as THREE from "three";
import type { MatchStateView } from "../engine/abi";
import { BallWord, PlayerWord } from "../engine/abi";
import { clamp, lerp } from "../engine/math";

const SIM_TO_THREE_BASIS = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const THREE_TO_SIM_BASIS = SIM_TO_THREE_BASIS.clone().invert();

/** (x,y,z)_sim -> (x,z,-y)_three; this is a proper rotation, not a swap. */
export function simulationVectorToThree(x: number, y: number, z: number, target: THREE.Vector3): THREE.Vector3 {
  return target.set(x, z, -y);
}

/** Conjugate a simulation orientation by the same basis rotation. */
export function simulationQuaternionToThree(
  x: number,
  y: number,
  z: number,
  w: number,
  target: THREE.Quaternion,
): THREE.Quaternion {
  target.set(x, y, z, w);
  target.premultiply(SIM_TO_THREE_BASIS);
  target.multiply(THREE_TO_SIM_BASIS);
  return target.normalize();
}

export interface SampledTransform {
  position: THREE.Vector3;
  orientation: THREE.Quaternion;
}

const previousQuaternion = new THREE.Quaternion();
const currentQuaternion = new THREE.Quaternion();
const simulatedQuaternion = new THREE.Quaternion();

export function sampleBall(state: MatchStateView, alpha: number, target: SampledTransform): void {
  const floats = state.floats;
  const previous = state.ballOffset(state.previousSlot);
  const current = state.ballOffset(state.currentSlot);
  let blend = clamp(alpha, 0, 1);
  const distance = Math.hypot(
    floats[current + BallWord.PositionX] - floats[previous + BallWord.PositionX],
    floats[current + BallWord.PositionY] - floats[previous + BallWord.PositionY],
    floats[current + BallWord.PositionZ] - floats[previous + BallWord.PositionZ],
  );
  // Do not draw a long interpolation streak across a restart/teleport.
  if (distance > 12) blend = 1;
  simulationVectorToThree(
    lerp(floats[previous + BallWord.PositionX], floats[current + BallWord.PositionX], blend),
    lerp(floats[previous + BallWord.PositionY], floats[current + BallWord.PositionY], blend),
    lerp(floats[previous + BallWord.PositionZ], floats[current + BallWord.PositionZ], blend),
    target.position,
  );
  previousQuaternion.set(
    floats[previous + BallWord.OrientationX], floats[previous + BallWord.OrientationY],
    floats[previous + BallWord.OrientationZ], floats[previous + BallWord.OrientationW],
  );
  currentQuaternion.set(
    floats[current + BallWord.OrientationX], floats[current + BallWord.OrientationY],
    floats[current + BallWord.OrientationZ], floats[current + BallWord.OrientationW],
  );
  simulatedQuaternion.slerpQuaternions(previousQuaternion, currentQuaternion, blend);
  simulationQuaternionToThree(
    simulatedQuaternion.x, simulatedQuaternion.y, simulatedQuaternion.z, simulatedQuaternion.w,
    target.orientation,
  );
}

export function samplePlayer(
  state: MatchStateView,
  playerIndex: number,
  alpha: number,
  target: SampledTransform,
): void {
  const floats = state.floats;
  const previous = state.playerOffset(playerIndex, state.previousSlot);
  const current = state.playerOffset(playerIndex, state.currentSlot);
  let blend = clamp(alpha, 0, 1);
  const distance = Math.hypot(
    floats[current + PlayerWord.PositionX] - floats[previous + PlayerWord.PositionX],
    floats[current + PlayerWord.PositionY] - floats[previous + PlayerWord.PositionY],
  );
  if (distance > 12) blend = 1;
  simulationVectorToThree(
    lerp(floats[previous + PlayerWord.PositionX], floats[current + PlayerWord.PositionX], blend),
    lerp(floats[previous + PlayerWord.PositionY], floats[current + PlayerWord.PositionY], blend),
    lerp(floats[previous + PlayerWord.PositionZ], floats[current + PlayerWord.PositionZ], blend),
    target.position,
  );
  previousQuaternion.set(
    floats[previous + PlayerWord.OrientationX], floats[previous + PlayerWord.OrientationY],
    floats[previous + PlayerWord.OrientationZ], floats[previous + PlayerWord.OrientationW],
  );
  currentQuaternion.set(
    floats[current + PlayerWord.OrientationX], floats[current + PlayerWord.OrientationY],
    floats[current + PlayerWord.OrientationZ], floats[current + PlayerWord.OrientationW],
  );
  simulatedQuaternion.slerpQuaternions(previousQuaternion, currentQuaternion, blend);
  simulationQuaternionToThree(
    simulatedQuaternion.x, simulatedQuaternion.y, simulatedQuaternion.z, simulatedQuaternion.w,
    target.orientation,
  );
}
