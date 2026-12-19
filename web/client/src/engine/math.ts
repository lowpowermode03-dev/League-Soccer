export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const clamp = (value: number, minimum: number, maximum: number): number =>
  Math.min(maximum, Math.max(minimum, value));

export const lerp = (left: number, right: number, alpha: number): number =>
  left + (right - left) * alpha;

export const length2 = (x: number, y: number): number => Math.hypot(x, y);

export function normalize2(x: number, y: number): { x: number; y: number; length: number } {
  const length = length2(x, y);
  if (length <= 1e-8) {
    return { x: 0, y: 0, length: 0 };
  }
  return { x: x / length, y: y / length, length };
}

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function quaternionFromYaw(yaw: number): Quat {
  const half = yaw * 0.5;
  return { x: 0, y: 0, z: Math.sin(half), w: Math.cos(half) };
}

export function normalizeQuaternion(value: Quat): Quat {
  const magnitude = Math.hypot(value.x, value.y, value.z, value.w);
  if (magnitude <= 1e-8) {
    return { x: 0, y: 0, z: 0, w: 1 };
  }
  return {
    x: value.x / magnitude,
    y: value.y / magnitude,
    z: value.z / magnitude,
    w: value.w / magnitude,
  };
}

/** Integrate a body-frame angular velocity over a short fixed step. */
export function integrateQuaternion(orientation: Quat, angular: Vec3, dt: number): Quat {
  const halfDt = dt * 0.5;
  const derivative = {
    x: 0.5 * (orientation.w * angular.x + orientation.y * angular.z - orientation.z * angular.y),
    y: 0.5 * (orientation.w * angular.y + orientation.z * angular.x - orientation.x * angular.z),
    z: 0.5 * (orientation.w * angular.z + orientation.x * angular.y - orientation.y * angular.x),
    w: 0.5 * (-orientation.x * angular.x - orientation.y * angular.y - orientation.z * angular.z),
  };
  return normalizeQuaternion({
    x: orientation.x + derivative.x * halfDt * 2,
    y: orientation.y + derivative.y * halfDt * 2,
    z: orientation.z + derivative.z * halfDt * 2,
    w: orientation.w + derivative.w * halfDt * 2,
  });
}

export function quaternionSlerp(left: Quat, right: Quat, alpha: number): Quat {
  let cosOmega = left.x * right.x + left.y * right.y + left.z * right.z + left.w * right.w;
  let rx = right.x;
  let ry = right.y;
  let rz = right.z;
  let rw = right.w;
  if (cosOmega < 0) {
    cosOmega = -cosOmega;
    rx = -rx;
    ry = -ry;
    rz = -rz;
    rw = -rw;
  }
  if (cosOmega > 0.9995) {
    return normalizeQuaternion({
      x: lerp(left.x, rx, alpha),
      y: lerp(left.y, ry, alpha),
      z: lerp(left.z, rz, alpha),
      w: lerp(left.w, rw, alpha),
    });
  }
  const omega = Math.acos(clamp(cosOmega, -1, 1));
  const sine = Math.sin(omega);
  const leftWeight = Math.sin((1 - alpha) * omega) / sine;
  const rightWeight = Math.sin(alpha * omega) / sine;
  return {
    x: left.x * leftWeight + rx * rightWeight,
    y: left.y * leftWeight + ry * rightWeight,
    z: left.z * leftWeight + rz * rightWeight,
    w: left.w * leftWeight + rw * rightWeight,
  };
}
