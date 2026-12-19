import * as THREE from "three";
import { mulberry32 } from "../engine/math";
import { PITCH } from "../engine/compactEngine";

function pitchTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 800;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to create the pitch texture");
  const x = (metres: number) => (metres + 60) / 120 * canvas.width;
  const y = (metres: number) => (metres + 40) / 80 * canvas.height;
  context.fillStyle = "#0c5b3c";
  context.fillRect(0, 0, canvas.width, canvas.height);
  for (let stripe = 0; stripe < 12; stripe += 1) {
    context.fillStyle = stripe % 2 === 0 ? "#126b45" : "#0e6140";
    context.fillRect(stripe * canvas.width / 12, 0, canvas.width / 12 + 1, canvas.height);
  }
  // Subtle mowing texture, deterministic and generated locally.
  const random = mulberry32(0x51a7);
  for (let index = 0; index < 1800; index += 1) {
    context.fillStyle = random() > 0.5 ? "rgba(255,255,255,0.018)" : "rgba(0,0,0,0.025)";
    context.fillRect(random() * canvas.width, random() * canvas.height, 2, 8);
  }
  context.strokeStyle = "rgba(235,255,239,0.82)";
  context.lineWidth = 3;
  context.strokeRect(x(-55), y(-36), x(55) - x(-55), y(36) - y(-36));
  context.beginPath();
  context.moveTo(x(0), y(-36));
  context.lineTo(x(0), y(36));
  context.stroke();
  context.beginPath();
  context.arc(x(0), y(0), (9.15 / 120) * canvas.width, 0, Math.PI * 2);
  context.stroke();
  context.beginPath();
  context.arc(x(0), y(0), 5, 0, Math.PI * 2);
  context.fillStyle = "rgba(235,255,239,0.85)";
  context.fill();
  for (const side of [-1, 1]) {
    const goalLine = side * 55;
    const boxLine = side * 38.5;
    context.strokeRect(
      Math.min(x(goalLine), x(boxLine)), y(-20.15),
      Math.abs(x(boxLine) - x(goalLine)), y(20.15) - y(-20.15),
    );
    context.strokeRect(
      Math.min(x(goalLine), x(side * 49.5)), y(-9.15),
      Math.abs(x(side * 49.5) - x(goalLine)), y(9.15) - y(-9.15),
    );
    context.beginPath();
    context.arc(x(side * 44), y(0), 4, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.arc(x(goalLine), y(0), (9.15 / 120) * canvas.width, side === 1 ? Math.PI / 2 : -Math.PI / 2, side === 1 ? Math.PI * 1.5 : Math.PI / 2);
    context.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function cylinderBetween(start: THREE.Vector3, end: THREE.Vector3, radius: number, material: THREE.Material): THREE.Mesh {
  const direction = end.clone().sub(start);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, direction.length(), 10), material);
  mesh.position.copy(start).add(end).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  mesh.castShadow = true;
  return mesh;
}

export function createStadium(scene: THREE.Scene): { dispose: () => void } {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(value: T): T => {
    disposables.push(value);
    return value;
  };
  const fieldMaterial = track(new THREE.MeshStandardMaterial({ map: track(pitchTexture()), roughness: 0.96, metalness: 0 }));
  const field = new THREE.Mesh(track(new THREE.PlaneGeometry(120, 80)), fieldMaterial);
  field.rotation.x = -Math.PI / 2;
  field.receiveShadow = true;
  scene.add(field);

  const surrounding = new THREE.Mesh(
    track(new THREE.PlaneGeometry(240, 180)),
    track(new THREE.MeshStandardMaterial({ color: 0x071b22, roughness: 1 })),
  );
  surrounding.rotation.x = -Math.PI / 2;
  surrounding.position.y = -0.08;
  surrounding.receiveShadow = true;
  scene.add(surrounding);

  const standMaterial = track(new THREE.MeshStandardMaterial({ color: 0x102b38, roughness: 0.88 }));
  const standGeometry = track(new THREE.BoxGeometry(1, 1, 1));
  for (const side of [-1, 1]) {
    const longStand = new THREE.Mesh(standGeometry, standMaterial);
    longStand.scale.set(150, 5, 8);
    longStand.position.set(0, 2.2, side * 54);
    longStand.castShadow = true;
    longStand.receiveShadow = true;
    scene.add(longStand);
    const endStand = new THREE.Mesh(standGeometry, standMaterial);
    endStand.scale.set(8, 5, 92);
    endStand.position.set(side * 76, 2.2, 0);
    endStand.castShadow = true;
    endStand.receiveShadow = true;
    scene.add(endStand);
  }

  // Instanced crowd keeps draw calls bounded while giving the stadium depth.
  const crowdGeometry = track(new THREE.BoxGeometry(0.22, 0.42, 0.22));
  const crowdMaterial = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }));
  const crowd = new THREE.InstancedMesh(crowdGeometry, crowdMaterial, 960);
  const random = mulberry32(0xc40d);
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  for (let index = 0; index < 960; index += 1) {
    const side = index % 4;
    const along = (random() - 0.5) * (side < 2 ? 145 : 88);
    const row = Math.floor(random() * 5);
    const x = side === 0 ? along : side === 1 ? along : side === 2 ? -73 - row * 1.1 : 73 + row * 1.1;
    const z = side === 0 ? -51 - row * 1.1 : side === 1 ? 51 + row * 1.1 : along;
    matrix.makeTranslation(x, 4.8 + row * 0.55 + random() * 0.25, z);
    crowd.setMatrixAt(index, matrix);
    color.setHSL(random(), 0.45 + random() * 0.35, 0.32 + random() * 0.35);
    crowd.setColorAt(index, color);
  }
  crowd.instanceMatrix.needsUpdate = true;
  if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true;
  scene.add(crowd);

  const postMaterial = track(new THREE.MeshStandardMaterial({ color: 0xe9f5ef, roughness: 0.35, metalness: 0.35 }));
  const netMaterial = track(new THREE.LineBasicMaterial({ color: 0xb5d4cb, transparent: true, opacity: 0.42 }));
  for (const side of [-1, 1]) {
    const goalX = side * PITCH.halfLength;
    const backX = goalX + side * PITCH.goalDepth;
    for (const z of [-PITCH.goalHalfWidth, PITCH.goalHalfWidth]) {
      scene.add(cylinderBetween(new THREE.Vector3(goalX, 0, z), new THREE.Vector3(goalX, PITCH.goalHeight, z), 0.055, postMaterial));
      scene.add(cylinderBetween(new THREE.Vector3(goalX, PITCH.goalHeight, z), new THREE.Vector3(backX, PITCH.goalHeight, z), 0.035, postMaterial));
      scene.add(cylinderBetween(new THREE.Vector3(backX, 0, z), new THREE.Vector3(backX, PITCH.goalHeight, z), 0.035, postMaterial));
    }
    scene.add(cylinderBetween(new THREE.Vector3(goalX, PITCH.goalHeight, -PITCH.goalHalfWidth), new THREE.Vector3(goalX, PITCH.goalHeight, PITCH.goalHalfWidth), 0.055, postMaterial));
    scene.add(cylinderBetween(new THREE.Vector3(backX, PITCH.goalHeight, -PITCH.goalHalfWidth), new THREE.Vector3(backX, PITCH.goalHeight, PITCH.goalHalfWidth), 0.035, postMaterial));
    const netPoints: number[] = [];
    for (let z = -PITCH.goalHalfWidth; z <= PITCH.goalHalfWidth; z += 0.55) {
      netPoints.push(goalX, 0, z, backX, 0, z, backX, 0, z, backX, PITCH.goalHeight, z);
    }
    for (let height = 0; height <= PITCH.goalHeight; height += 0.5) {
      netPoints.push(backX, height, -PITCH.goalHalfWidth, backX, height, PITCH.goalHalfWidth);
    }
    const netGeometry = track(new THREE.BufferGeometry());
    netGeometry.setAttribute("position", new THREE.Float32BufferAttribute(netPoints, 3));
    scene.add(new THREE.LineSegments(netGeometry, netMaterial));
  }

  const lightMaterial = track(new THREE.MeshStandardMaterial({ color: 0xd9ffff, emissive: 0x8fd8d0, emissiveIntensity: 1.8 }));
  const poleMaterial = track(new THREE.MeshStandardMaterial({ color: 0x263b45, metalness: 0.65, roughness: 0.4 }));
  for (const x of [-68, 68]) {
    for (const z of [-45, 45]) {
      scene.add(cylinderBetween(new THREE.Vector3(x, 0, z), new THREE.Vector3(x, 24, z), 0.18, poleMaterial));
      const panel = new THREE.Mesh(track(new THREE.BoxGeometry(4, 1.4, 0.35)), lightMaterial);
      panel.position.set(x, 24, z);
      panel.lookAt(0, 0, 0);
      scene.add(panel);
    }
  }

  return {
    dispose: () => {
      for (const disposable of disposables.reverse()) disposable.dispose();
    },
  };
}
