import * as THREE from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkeleton } from "three/addons/utils/SkeletonUtils.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { AnimationState, PlayerWord, type MatchStateView } from "../engine/abi";
import { samplePlayer, type SampledTransform } from "./coordinates";

const CLIP_NAMES: Readonly<Record<AnimationState, string>> = {
  [AnimationState.Idle]: "Idle",
  [AnimationState.Jog]: "Jog",
  [AnimationState.Sprint]: "Sprint",
  [AnimationState.Kick]: "Kick",
  [AnimationState.Tackle]: "Tackle",
  [AnimationState.GoalkeeperDive]: "GoalkeeperDive",
  [AnimationState.Trap]: "Trap",
  [AnimationState.Header]: "Header",
  [AnimationState.Celebrate]: "Celebrate",
  [AnimationState.Down]: "Down",
};
const ONE_SHOT = new Set<AnimationState>([
  AnimationState.Kick, AnimationState.Tackle, AnimationState.GoalkeeperDive,
  AnimationState.Trap, AnimationState.Header, AnimationState.Down,
]);
const ANIMATION_STATES: AnimationState[] = [
  AnimationState.Idle, AnimationState.Jog, AnimationState.Sprint, AnimationState.Kick,
  AnimationState.Tackle, AnimationState.GoalkeeperDive, AnimationState.Trap,
  AnimationState.Header, AnimationState.Celebrate, AnimationState.Down,
];

interface ProceduralRig {
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  torso: THREE.Group;
}

export class PlayerVisual {
  readonly root = new THREE.Group();
  readonly selectionRing: THREE.Mesh;
  private readonly mixer: THREE.AnimationMixer | null = null;
  private readonly actions = new Map<AnimationState, THREE.AnimationAction>();
  private currentState = AnimationState.Idle;
  private previousState: AnimationState | null = null;
  private currentAction: THREE.AnimationAction | null = null;
  private previousAction: THREE.AnimationAction | null = null;
  private readonly procedural: ProceduralRig | null = null;
  private readonly sampled: SampledTransform = { position: new THREE.Vector3(), orientation: new THREE.Quaternion() };
  private readonly team: number;

  constructor(template: GLTF | null, team: number, slot: number) {
    this.team = team;
    if (template) {
      this.root = cloneSkeleton(template.scene) as THREE.Group;
      this.root.name = `player-${team}-${slot}`;
      const skinnedPrimitives: THREE.SkinnedMesh[] = [];
      this.root.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        if (object instanceof THREE.SkinnedMesh) skinnedPrimitives.push(object);
        object.castShadow = true;
        object.receiveShadow = true;
        // Skinned bounds are often conservative after animation; disabling
        // culling avoids disappearing limbs at the broadcast camera angles.
        object.frustumCulled = false;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        const cloned = materials.map((material) => {
          const copy = material.clone();
          if (copy.name === "TeamKit") copy.color.set(team === 0 ? 0x20c9a5 : 0xf27a45);
          return copy;
        });
        object.material = Array.isArray(object.material) ? cloned : cloned[0];
      });
      this.mergeSkinnedPrimitives(skinnedPrimitives);
      this.mixer = new THREE.AnimationMixer(this.root);
      for (const clip of template.animations) {
        const state = ANIMATION_STATES.find((key) => CLIP_NAMES[key] === clip.name);
        if (state === undefined) continue;
        const action = this.mixer.clipAction(clip);
        if (ONE_SHOT.has(state)) {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
        } else {
          action.setLoop(THREE.LoopRepeat, Infinity);
        }
        this.actions.set(state, action);
      }
      this.currentAction = this.actions.get(AnimationState.Idle) ?? null;
      this.currentAction?.play();
    } else {
      this.procedural = this.createProcedural();
    }

    this.selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(0.47, 0.55, 32),
      new THREE.MeshBasicMaterial({ color: team === 0 ? 0x8ffff0 : 0xffc38f, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.position.y = 0.025;
    this.selectionRing.visible = false;
  }

  update(state: MatchStateView, playerIndex: number, alpha: number, deltaSeconds: number, controlled: boolean): void {
    samplePlayer(state, playerIndex, alpha, this.sampled);
    this.root.position.copy(this.sampled.position);
    this.root.quaternion.copy(this.sampled.orientation);
    this.selectionRing.position.set(this.sampled.position.x, 0.025, this.sampled.position.z);
    this.selectionRing.visible = controlled;
    const floats = state.floats;
    const offset = state.playerOffset(playerIndex, state.currentSlot);
    const animation = floats[offset + PlayerWord.AnimationState] as AnimationState;
    const blend = floats[offset + PlayerWord.AnimationBlend];
    if (this.mixer) this.updateSkeletal(animation, blend, deltaSeconds);
    else this.updateProcedural(animation, floats[offset + PlayerWord.AnimationTimeSeconds]);
  }

  private mergeSkinnedPrimitives(primitives: THREE.SkinnedMesh[]): void {
    if (primitives.length < 2) return;
    const first = primitives[0];
    const parent = first.parent;
    if (!parent || primitives.some((primitive) => primitive.parent !== parent)) return;
    // GLTFLoader creates one SkinnedMesh per primitive. Bake each source
    // material's color into COLOR_0, then use one material/draw call while
    // retaining the original skin, shorts, boots, and team-kit colors.
    const geometries = primitives.map((primitive) => {
      const geometry = primitive.geometry.clone();
      const sourceMaterial = Array.isArray(primitive.material) ? primitive.material[0] : primitive.material;
      const color = sourceMaterial instanceof THREE.MeshStandardMaterial
        ? sourceMaterial.color
        : new THREE.Color(0xffffff);
      const colors = new Float32Array(geometry.getAttribute("position").count * 4);
      for (let index = 0; index < colors.length; index += 4) {
        colors[index] = color.r;
        colors[index + 1] = color.g;
        colors[index + 2] = color.b;
        colors[index + 3] = 1;
      }
      geometry.setAttribute("color", new THREE.BufferAttribute(colors, 4));
      return geometry;
    });
    const merged = mergeGeometries(geometries, false);
    for (const geometry of geometries) geometry.dispose();
    if (!merged) return;
    const combinedMaterial = new THREE.MeshStandardMaterial({
      name: "CompactVertexKit",
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const combined = new THREE.SkinnedMesh(merged, combinedMaterial);
    combined.name = `${this.root.name}-merged-skin`;
    combined.position.copy(first.position);
    combined.quaternion.copy(first.quaternion);
    combined.scale.copy(first.scale);
    combined.bindMode = first.bindMode;
    combined.bindMatrix.copy(first.bindMatrix);
    combined.bindMatrixInverse.copy(first.bindMatrixInverse);
    combined.bind(first.skeleton, first.bindMatrix);
    combined.castShadow = true;
    combined.receiveShadow = true;
    combined.frustumCulled = false;
    const oldMaterials = new Set<THREE.Material>();
    for (const primitive of primitives) {
      parent.remove(primitive);
      const materials = Array.isArray(primitive.material) ? primitive.material : [primitive.material];
      for (const material of materials) oldMaterials.add(material);
    }
    for (const material of oldMaterials) material.dispose();
    parent.add(combined);
  }

  dispose(): void {
    this.mixer?.stopAllAction();
    this.root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) material.dispose();
    });
    this.selectionRing.geometry.dispose();
    (this.selectionRing.material as THREE.Material).dispose();
  }

  private updateSkeletal(animation: AnimationState, blend: number, deltaSeconds: number): void {
    const next = this.actions.get(animation) ?? this.actions.get(AnimationState.Idle);
    if (!next) return;
    if (animation !== this.currentState || next !== this.currentAction) {
      this.previousAction = this.currentAction;
      this.previousState = this.currentState;
      this.currentState = animation;
      this.currentAction = next;
      next.reset();
      next.enabled = true;
      next.setEffectiveWeight(1);
      next.play();
      if (this.previousAction && this.previousAction !== next) this.previousAction.play();
    }
    const safeBlend = Math.max(0, Math.min(1, blend));
    if (this.previousAction && this.previousAction !== this.currentAction && this.previousState !== null) {
      this.currentAction?.setEffectiveWeight(safeBlend);
      this.previousAction.setEffectiveWeight(1 - safeBlend);
      if (safeBlend >= 0.999) {
        this.previousAction.stop();
        this.previousAction = null;
        this.previousState = null;
        this.currentAction?.setEffectiveWeight(1);
      }
    } else {
      this.currentAction?.setEffectiveWeight(1);
    }
    this.mixer?.update(Math.min(deltaSeconds, 0.05));
  }

  private updateProcedural(animation: AnimationState, time: number): void {
    const rig = this.procedural;
    if (!rig) return;
    const stride = animation === AnimationState.Sprint ? 1.05 : animation === AnimationState.Jog ? 0.65 : 0;
    const phase = time * (animation === AnimationState.Sprint ? 13 : 9);
    const swing = Math.sin(phase) * stride;
    rig.leftLeg.rotation.z = swing;
    rig.rightLeg.rotation.z = -swing;
    rig.leftArm.rotation.z = -swing * 0.72;
    rig.rightArm.rotation.z = swing * 0.72;
    rig.torso.rotation.z = animation === AnimationState.Sprint ? -0.18 : 0;
    if (animation === AnimationState.Kick) {
      rig.rightLeg.rotation.z = -Math.sin(Math.min(1, time * 2.5) * Math.PI) * 1.3;
    } else if (animation === AnimationState.Tackle) {
      rig.torso.rotation.z = -0.65 * Math.sin(Math.min(1, time * 2) * Math.PI);
    } else if (animation === AnimationState.GoalkeeperDive) {
      rig.torso.rotation.x = Math.sin(Math.min(1, time * 1.5) * Math.PI) * 1.1;
      rig.leftArm.rotation.z = -1.8;
      rig.rightArm.rotation.z = 1.8;
    } else if (animation === AnimationState.Celebrate) {
      rig.leftArm.rotation.z = -2.4;
      rig.rightArm.rotation.z = 2.4;
    } else if (animation === AnimationState.Down) {
      rig.torso.rotation.z = 1.3;
    }
  }

  private createProcedural(): ProceduralRig {
    const skin = new THREE.MeshStandardMaterial({ color: 0xa86f47, roughness: 0.9 });
    const kit = new THREE.MeshStandardMaterial({ color: this.team === 0 ? 0x20c9a5 : 0xf27a45, roughness: 0.82 });
    const shorts = new THREE.MeshStandardMaterial({ color: 0x09111d, roughness: 0.88 });
    const boot = new THREE.MeshStandardMaterial({ color: 0x11131a, roughness: 0.6 });
    const addBox = (parent: THREE.Object3D, size: [number, number, number], position: [number, number, number], material: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
      mesh.position.set(...position);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const torso = new THREE.Group();
    torso.position.y = 0.9;
    this.root.add(torso);
    addBox(torso, [0.5, 0.62, 0.28], [0, 0.35, 0], kit);
    addBox(torso, [0.3, 0.32, 0.29], [0, 0.84, 0], skin);
    addBox(torso, [0.08, 0.08, 0.09], [0.17, 0.84, 0], skin);
    addBox(this.root, [0.4, 0.24, 0.27], [0, 0.92, 0], shorts);
    const limb = (x: number, y: number, isArm: boolean, side: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, 0);
      this.root.add(pivot);
      addBox(pivot, isArm ? [0.14, 0.58, 0.15] : [0.17, 0.78, 0.19], [0, isArm ? -0.27 : -0.36, 0], isArm ? kit : shorts);
      addBox(pivot, isArm ? [0.12, 0.22, 0.13] : [0.14, 0.2, 0.15], [0, isArm ? -0.64 : -0.82, 0], isArm ? skin : boot);
      pivot.rotation.z = side * 0.04;
      return pivot;
    };
    return {
      torso,
      leftArm: limb(-0.28, 1.47, true, -1),
      rightArm: limb(0.28, 1.47, true, 1),
      leftLeg: limb(-0.14, 0.85, false, -1),
      rightLeg: limb(0.14, 0.85, false, 1),
    };
  }
}
