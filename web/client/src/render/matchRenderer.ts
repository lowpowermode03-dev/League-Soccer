import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import { MatchStateView, PlayerWord, PLAYER_COUNT } from "../engine/abi";
import { clamp } from "../engine/math";
import { sampleBall, type SampledTransform } from "./coordinates";
import { PlayerVisual } from "./playerVisual";
import { createStadium } from "./stadium";

export type CameraMode = "BROADCAST" | "TACTICAL" | "FOLLOW";
const CAMERA_MODES: CameraMode[] = ["BROADCAST", "TACTICAL", "FOLLOW"];

export class MatchRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly modelNotice: string;
  private readonly container: HTMLElement;
  private readonly players: PlayerVisual[] = [];
  private readonly ball: THREE.Mesh;
  private readonly ballSample: SampledTransform = { position: new THREE.Vector3(), orientation: new THREE.Quaternion() };
  private readonly stadium: { dispose: () => void };
  private readonly clockTarget = new THREE.Vector3();
  private readonly desiredCamera = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private cameraMode: CameraMode = "BROADCAST";
  private disposed = false;
  private resizeObserver: ResizeObserver | null = null;
  private pixelRatioCap = 1.75;

  private constructor(container: HTMLElement, template: GLTF | null, modelNotice: string) {
    this.container = container;
    this.modelNotice = modelNotice;
    this.scene.background = new THREE.Color(0x06131d);
    this.scene.fog = new THREE.FogExp2(0x06131d, 0.0075);
    this.camera = new THREE.PerspectiveCamera(43, 1, 0.1, 400);
    this.camera.position.set(0, 43, 76);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, this.pixelRatioCap));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.setAttribute("aria-label", "League-Soccer compact demo 3D view");
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    container.appendChild(this.renderer.domElement);

    const hemisphere = new THREE.HemisphereLight(0xc5e7ef, 0x12232a, 2.1);
    this.scene.add(hemisphere);
    const sun = new THREE.DirectionalLight(0xfff3d6, 3.2);
    sun.position.set(-35, 65, 28);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -75;
    sun.shadow.camera.right = 75;
    sun.shadow.camera.top = 60;
    sun.shadow.camera.bottom = -60;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 180;
    sun.shadow.bias = -0.00025;
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0x7fb4d8, 1.1);
    fill.position.set(45, 25, -40);
    this.scene.add(fill);
    this.stadium = createStadium(this.scene);

    for (let index = 0; index < PLAYER_COUNT; index += 1) {
      const visual = new PlayerVisual(template, Math.floor(index / 11), index % 11);
      this.players.push(visual);
      this.scene.add(visual.root);
      this.scene.add(visual.selectionRing);
    }
    this.ball = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 20, 14),
      new THREE.MeshStandardMaterial({ color: 0xf4f1df, roughness: 0.42, metalness: 0.08 }),
    );
    this.ball.castShadow = true;
    this.ball.receiveShadow = true;
    // A dark seam makes ball rotation readable without an external texture.
    const seam = new THREE.Mesh(
      new THREE.TorusGeometry(0.112, 0.009, 6, 24),
      new THREE.MeshBasicMaterial({ color: 0x26343a }),
    );
    seam.rotation.x = Math.PI / 2;
    this.ball.add(seam);
    this.scene.add(this.ball);
    this.resize();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    globalThis.addEventListener("resize", this.resize);
  }

  static async create(container: HTMLElement): Promise<MatchRenderer> {
    let template: GLTF | null = null;
    let modelNotice = "Rigged glTF placeholder · 10 skeletal clips";
    try {
      const loader = new GLTFLoader();
      template = await loader.loadAsync(`${import.meta.env.BASE_URL}models/compact-player.gltf`);
      if (!template.animations.length) throw new Error("The placeholder glTF has no animation clips");
    } catch (error) {
      // This is a rendering asset fallback only; it never changes the engine.
      modelNotice = `Procedural model fallback (${error instanceof Error ? error.message : "glTF load failed"})`;
      console.warn("Compact demo glTF unavailable; using visible procedural model fallback", error);
    }
    return new MatchRenderer(container, template, modelNotice);
  }

  render(state: MatchStateView, deltaSeconds: number): void {
    if (this.disposed) return;
    const alpha = state.interpolationAlpha;
    for (let index = 0; index < this.players.length; index += 1) {
      const controlled = state.floats[state.playerOffset(index) + PlayerWord.Controlled] > 0.5;
      this.players[index].update(state, index, alpha, deltaSeconds, controlled);
    }
    sampleBall(state, alpha, this.ballSample);
    this.ball.position.copy(this.ballSample.position);
    this.ball.quaternion.copy(this.ballSample.orientation);
    this.updateCamera(state, deltaSeconds);
    this.renderer.render(this.scene, this.camera);
  }

  cycleCamera(): CameraMode {
    const next = (CAMERA_MODES.indexOf(this.cameraMode) + 1) % CAMERA_MODES.length;
    this.cameraMode = CAMERA_MODES[next];
    return this.cameraMode;
  }

  get cameraLabel(): CameraMode {
    return this.cameraMode;
  }

  setQuality(scale: number): void {
    this.pixelRatioCap = clamp(scale, 0.65, 1.75);
    // Shadow pass is the first quality lever on software/integrated GPUs.
    this.renderer.shadowMap.enabled = this.pixelRatioCap >= 1;
    this.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, this.pixelRatioCap));
    this.resize();
  }

  get renderInfo(): { calls: number; triangles: number; geometries: number; textures: number } {
    return {
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.resizeObserver?.disconnect();
    globalThis.removeEventListener("resize", this.resize);
    for (const player of this.players) player.dispose();
    this.stadium.dispose();
    this.ball.geometry.dispose();
    (this.ball.material as THREE.Material).dispose();
    this.ball.children.forEach((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      }
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private updateCamera(state: MatchStateView, deltaSeconds: number): void {
    const active = state.activePlayerIndex;
    const focus = active >= 0 && active < PLAYER_COUNT ? this.players[active].root.position : this.ball.position;
    if (this.cameraMode === "BROADCAST") {
      this.desiredCamera.set(focus.x * 0.12, 43, 76);
      this.lookTarget.set(focus.x * 0.18, 0, 0);
    } else if (this.cameraMode === "TACTICAL") {
      this.desiredCamera.set(0, 92, 0.01);
      this.lookTarget.set(0, 0, 0);
    } else {
      this.desiredCamera.set(focus.x - 11, 7.5, focus.z + 11);
      this.lookTarget.set(focus.x + 3, 0.8, focus.z);
    }
    const smoothing = 1 - Math.exp(-Math.max(0.001, deltaSeconds) * 5);
    this.camera.position.lerp(this.desiredCamera, smoothing);
    this.clockTarget.lerp(this.lookTarget, smoothing);
    this.camera.lookAt(this.clockTarget);
  }

  private resize = (): void => {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth || globalThis.innerWidth || 1);
    const height = Math.max(1, this.container.clientHeight || globalThis.innerHeight || 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  };
}
