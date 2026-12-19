/**
 * Generate a tiny, original rigged glTF used only by the compact web demo.
 * No canonical League-Soccer meshes, animation files, or other assets are read.
 * The embedded buffer keeps the demo self-contained and easy to serve on Vercel.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const output = fileURLToPath(new URL("../public/models/compact-player.gltf", import.meta.url));
const joints = [
  { name: "Hips", parent: 0, translation: [0, 0.9, 0] },
  { name: "Torso", parent: 1, translation: [0, 0.32, 0] },
  { name: "Head", parent: 2, translation: [0, 0.48, 0] },
  { name: "ArmL", parent: 2, translation: [-0.28, 0.25, 0] },
  { name: "ForearmL", parent: 4, translation: [0, -0.3, 0] },
  { name: "LegL", parent: 1, translation: [-0.14, -0.05, 0] },
  { name: "ArmR", parent: 2, translation: [0.28, 0.25, 0] },
  { name: "ShinL", parent: 6, translation: [0, -0.42, 0] },
  { name: "LegR", parent: 1, translation: [0.14, -0.05, 0] },
  { name: "ForearmR", parent: 7, translation: [0, -0.3, 0] },
  { name: "ShinR", parent: 9, translation: [0, -0.42, 0] },
];
// Node zero is the scene root; joint node indices are one-based in the glTF.
const nodes = [{ name: "CompactPlayerRoot", children: [1] }];
for (let index = 0; index < joints.length; index += 1) {
  const joint = joints[index];
  const children = joints.map((candidate, candidateIndex) => candidate.parent === index + 1 ? candidateIndex + 1 : -1)
    .filter((candidate) => candidate >= 0);
  nodes.push({
    name: joint.name,
    translation: joint.translation,
    ...(children.length > 0 ? { children } : {}),
  });
}
// Attach the skinned mesh to the scene as well as defining the mesh/skin.
// Node 12 is deliberately outside the joint array (nodes 1..11).
nodes.push({ name: "CompactPlayerGeometry", mesh: 0, skin: 0 });

const globalTranslations = [[0, 0, 0]];
for (let index = 0; index < joints.length; index += 1) {
  const joint = joints[index];
  const parent = globalTranslations[joint.parent];
  globalTranslations.push(joint.translation.map((value, axis) => value + parent[axis]));
}

const materials = [
  { name: "TeamKit", pbrMetallicRoughness: { baseColorFactor: [0.12, 0.65, 0.52, 1], metallicFactor: 0, roughnessFactor: 0.82 } },
  { name: "Skin", pbrMetallicRoughness: { baseColorFactor: [0.64, 0.38, 0.22, 1], metallicFactor: 0, roughnessFactor: 0.9 } },
  { name: "Shorts", pbrMetallicRoughness: { baseColorFactor: [0.035, 0.07, 0.11, 1], metallicFactor: 0, roughnessFactor: 0.88 } },
  { name: "Boots", pbrMetallicRoughness: { baseColorFactor: [0.025, 0.025, 0.035, 1], metallicFactor: 0.05, roughnessFactor: 0.62 } },
];
const groups = materials.map(() => ({ positions: [], normals: [], joints: [], weights: [], indices: [] }));

function box(material, boneNode, center, size) {
  const group = groups[material];
  const joint = boneNode - 1; // skin joint array excludes the root node
  const [cx, cy, cz] = center;
  const [sx, sy, sz] = size.map((value) => value / 2);
  const faces = [
    { normal: [1, 0, 0], corners: [[sx, -sy, -sz], [sx, sy, -sz], [sx, sy, sz], [sx, -sy, sz]] },
    { normal: [-1, 0, 0], corners: [[-sx, -sy, sz], [-sx, sy, sz], [-sx, sy, -sz], [-sx, -sy, -sz]] },
    { normal: [0, 1, 0], corners: [[-sx, sy, -sz], [-sx, sy, sz], [sx, sy, sz], [sx, sy, -sz]] },
    { normal: [0, -1, 0], corners: [[-sx, -sy, sz], [-sx, -sy, -sz], [sx, -sy, -sz], [sx, -sy, sz]] },
    { normal: [0, 0, 1], corners: [[-sx, -sy, sz], [sx, -sy, sz], [sx, sy, sz], [-sx, sy, sz]] },
    { normal: [0, 0, -1], corners: [[sx, -sy, -sz], [-sx, -sy, -sz], [-sx, sy, -sz], [sx, sy, -sz]] },
  ];
  for (const face of faces) {
    const start = group.positions.length / 3;
    for (const corner of face.corners) {
      group.positions.push(cx + corner[0], cy + corner[1], cz + corner[2]);
      group.normals.push(...face.normal);
      group.joints.push(joint, 0, 0, 0);
      group.weights.push(1, 0, 0, 0);
    }
    group.indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
}

// All geometry is original low-poly placeholder geometry in metres, Y-up.
box(0, 2, [0, 1.25, 0], [0.5, 0.62, 0.28]); // torso / shirt
box(2, 1, [0, 0.92, 0], [0.4, 0.24, 0.27]); // shorts
box(1, 3, [0, 1.74, 0], [0.3, 0.32, 0.29]); // head
box(1, 3, [0.17, 1.74, 0], [0.08, 0.08, 0.09]); // nose, facing +X
box(0, 4, [-0.28, 1.32, 0], [0.14, 0.34, 0.15]);
box(1, 5, [-0.28, 1.02, 0], [0.12, 0.3, 0.13]);
box(0, 7, [0.28, 1.32, 0], [0.14, 0.34, 0.15]);
box(1, 10, [0.28, 1.02, 0], [0.12, 0.3, 0.13]);
box(2, 6, [-0.14, 0.65, 0], [0.17, 0.42, 0.19]);
box(1, 8, [-0.14, 0.25, 0], [0.14, 0.38, 0.15]);
box(2, 9, [0.14, 0.65, 0], [0.17, 0.42, 0.19]);
box(1, 11, [0.14, 0.25, 0], [0.14, 0.38, 0.15]);
box(3, 8, [-0.08, 0.065, 0], [0.3, 0.13, 0.19]);
box(3, 11, [0.2, 0.065, 0], [0.3, 0.13, 0.19]);

const binaryParts = [];
let byteLength = 0;
const bufferViews = [];
const accessors = [];
function addView(data, target) {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const padding = (4 - (byteLength % 4)) % 4;
  if (padding) {
    binaryParts.push(Buffer.alloc(padding));
    byteLength += padding;
  }
  const byteOffset = byteLength;
  binaryParts.push(bytes);
  byteLength += bytes.length;
  const view = { buffer: 0, byteOffset, byteLength: bytes.length, ...(target ? { target } : {}) };
  bufferViews.push(view);
  return bufferViews.length - 1;
}
function addAccessor(data, type, componentType, target, minMax = false) {
  const view = addView(data, target);
  const count = type === "SCALAR" ? data.length : type === "VEC2" ? data.length / 2 : type === "VEC3" ? data.length / 3 : type === "VEC4" ? data.length / 4 : data.length / 16;
  const accessor = { bufferView: view, componentType, count, type };
  if (minMax) {
    const components = type === "SCALAR" ? 1 : type === "VEC3" ? 3 : type === "VEC4" ? 4 : 16;
    const min = Array(components).fill(Infinity);
    const max = Array(components).fill(-Infinity);
    for (let index = 0; index < data.length; index += 1) {
      const component = index % components;
      min[component] = Math.min(min[component], data[index]);
      max[component] = Math.max(max[component], data[index]);
    }
    accessor.min = min;
    accessor.max = max;
  }
  accessors.push(accessor);
  return accessors.length - 1;
}

const primitives = [];
for (let material = 0; material < groups.length; material += 1) {
  const group = groups[material];
  if (group.positions.length === 0) continue;
  const position = addAccessor(new Float32Array(group.positions), "VEC3", 5126, 34962, true);
  const normal = addAccessor(new Float32Array(group.normals), "VEC3", 5126, 34962);
  const joint = addAccessor(new Uint8Array(group.joints), "VEC4", 5121, 34962);
  const weight = addAccessor(new Float32Array(group.weights), "VEC4", 5126, 34962);
  const index = addAccessor(new Uint16Array(group.indices), "SCALAR", 5123, 34963);
  primitives.push({ attributes: { POSITION: position, NORMAL: normal, JOINTS_0: joint, WEIGHTS_0: weight }, indices: index, material });
}

const inverseBind = [];
for (let index = 1; index < globalTranslations.length; index += 1) {
  const [x, y, z] = globalTranslations[index];
  inverseBind.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1);
}
const inverseBindAccessor = addAccessor(new Float32Array(inverseBind), "MAT4", 5126);

function quaternion(axis, angle) {
  const half = angle / 2;
  const sine = Math.sin(half);
  return [axis[0] * sine, axis[1] * sine, axis[2] * sine, Math.cos(half)];
}
function mixQuaternion(a, b, t) {
  // All generated keys are small, single-axis rotations; normalized lerp is
  // sufficient for this placeholder and avoids a runtime dependency here.
  const values = a.map((value, index) => value + (b[index] - value) * t);
  const length = Math.hypot(...values) || 1;
  return values.map((value) => value / length);
}
const identity = [0, 0, 0, 1];
const zAxis = [0, 0, 1];
const xAxis = [1, 0, 0];
const clipDefinitions = [
  { name: "Idle", duration: 2, keys: 5, pose: (t) => ({ 2: quaternion(zAxis, Math.sin(t * Math.PI * 2) * 0.025), 4: quaternion(zAxis, Math.sin(t * Math.PI * 2) * 0.04), 7: quaternion(zAxis, -Math.sin(t * Math.PI * 2) * 0.04) }) },
  { name: "Jog", duration: 0.72, keys: 9, pose: (t) => ({ 6: quaternion(zAxis, Math.sin(t * Math.PI * 2) * 0.62), 9: quaternion(zAxis, -Math.sin(t * Math.PI * 2) * 0.62), 4: quaternion(zAxis, -Math.sin(t * Math.PI * 2) * 0.42), 7: quaternion(zAxis, Math.sin(t * Math.PI * 2) * 0.42), 2: quaternion(zAxis, -0.08) }) },
  { name: "Sprint", duration: 0.52, keys: 9, pose: (t) => ({ 6: quaternion(zAxis, Math.sin(t * Math.PI * 2) * 0.95), 9: quaternion(zAxis, -Math.sin(t * Math.PI * 2) * 0.95), 4: quaternion(zAxis, -Math.sin(t * Math.PI * 2) * 0.78), 7: quaternion(zAxis, Math.sin(t * Math.PI * 2) * 0.78), 2: quaternion(zAxis, -0.2) }) },
  { name: "Kick", duration: 0.48, keys: 5, pose: (t) => ({ 9: quaternion(zAxis, t < 0.45 ? -1.25 * Math.sin(t / 0.45 * Math.PI) : 0.25 * Math.sin((t - 0.45) / 0.55 * Math.PI)), 11: quaternion(zAxis, t < 0.45 ? 0.65 * Math.sin(t / 0.45 * Math.PI) : 0), 4: quaternion(zAxis, 0.5 * Math.sin(t * Math.PI * 2)), 7: quaternion(zAxis, -0.5 * Math.sin(t * Math.PI * 2)) }) },
  { name: "Tackle", duration: 0.55, keys: 5, pose: (t) => ({ 2: quaternion(zAxis, -0.65 * Math.sin(t * Math.PI)), 6: quaternion(zAxis, 0.8 * Math.sin(t * Math.PI)), 9: quaternion(zAxis, -0.45 * Math.sin(t * Math.PI)), 4: quaternion(zAxis, -0.7 * Math.sin(t * Math.PI)), 7: quaternion(zAxis, 0.7 * Math.sin(t * Math.PI)) }) },
  { name: "GoalkeeperDive", duration: 0.8, keys: 5, pose: (t) => ({ 1: quaternion(xAxis, 1.1 * Math.sin(t * Math.PI)), 4: quaternion(zAxis, -1.8 * Math.sin(t * Math.PI)), 7: quaternion(zAxis, 1.8 * Math.sin(t * Math.PI)), 6: quaternion(zAxis, 0.45 * Math.sin(t * Math.PI)), 9: quaternion(zAxis, -0.45 * Math.sin(t * Math.PI)) }) },
  { name: "Trap", duration: 0.42, keys: 5, pose: (t) => ({ 6: quaternion(zAxis, 0.5 * Math.sin(t * Math.PI)), 9: quaternion(zAxis, -0.5 * Math.sin(t * Math.PI)), 2: quaternion(zAxis, 0.18 * Math.sin(t * Math.PI)), 4: quaternion(zAxis, -0.35 * Math.sin(t * Math.PI)), 7: quaternion(zAxis, 0.35 * Math.sin(t * Math.PI)) }) },
  { name: "Header", duration: 0.5, keys: 5, pose: (t) => ({ 2: quaternion(zAxis, -0.28 * Math.sin(t * Math.PI)), 3: quaternion(zAxis, -0.42 * Math.sin(t * Math.PI)), 4: quaternion(zAxis, -0.8 * Math.sin(t * Math.PI)), 7: quaternion(zAxis, 0.8 * Math.sin(t * Math.PI)) }) },
  { name: "Celebrate", duration: 1.1, keys: 5, pose: (t) => ({ 4: quaternion(zAxis, -2.5 * Math.sin(t * Math.PI * 0.5)), 7: quaternion(zAxis, 2.5 * Math.sin(t * Math.PI * 0.5)), 3: quaternion(zAxis, Math.sin(t * Math.PI * 2) * 0.15), 1: quaternion(zAxis, Math.sin(t * Math.PI * 2) * 0.08) }) },
  { name: "Down", duration: 0.8, keys: 5, pose: (t) => ({ 1: quaternion(zAxis, 1.35 * Math.sin(t * Math.PI * 0.5)), 4: quaternion(zAxis, -0.5), 7: quaternion(zAxis, 0.5) }) },
];

const animations = clipDefinitions.map((clip) => {
  const times = Array.from({ length: clip.keys }, (_, index) => index / (clip.keys - 1));
  const timeAccessor = addAccessor(new Float32Array(times.map((time) => time * clip.duration)), "SCALAR", 5126, undefined, true);
  const channels = [];
  const samplers = [];
  const animatedNodes = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  for (const node of animatedNodes) {
    const values = [];
    for (const time of times) {
      const pose = clip.pose(time);
      values.push(...(pose[node] ?? identity));
    }
    const output = addAccessor(new Float32Array(values), "VEC4", 5126);
    samplers.push({ input: timeAccessor, output, interpolation: "LINEAR" });
    channels.push({ sampler: samplers.length - 1, target: { node, path: "rotation" } });
  }
  return { name: clip.name, channels, samplers };
});

const gltf = {
  asset: { version: "2.0", generator: "League-Soccer compact placeholder rig generator", copyright: "Original placeholder geometry; not a canonical League-Soccer asset" },
  scene: 0,
  scenes: [{ name: "CompactPlayer", nodes: [0, 12] }],
  nodes,
  skins: [{ name: "CompactRig", joints: Array.from({ length: 11 }, (_, index) => index + 1), inverseBindMatrices: inverseBindAccessor, skeleton: 1 }],
  meshes: [{ name: "CompactPlayerMesh", primitives }],
  materials: materials.map((material) => ({ ...material, doubleSided: true })),
  animations,
  accessors,
  bufferViews,
  buffers: [{ byteLength, uri: `data:application/octet-stream;base64,${Buffer.concat(binaryParts).toString("base64")}` }],
  extras: { label: "Compact TS demo placeholder rig — not canonical / not Wasm" },
};

await mkdir(path.dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(gltf)}\n`);
console.log(`Generated ${path.relative(process.cwd(), output)} (${Buffer.byteLength(JSON.stringify(gltf))} bytes, ${animations.length} skeletal clips)`);
