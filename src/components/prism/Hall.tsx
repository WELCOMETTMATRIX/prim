import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { AVENUE_HALF, type WorldLayout } from "@/lib/world-layout";
import { SCENE } from "./scene-palette";

const FLOOR_Y = -0.14;
const TILE = 1.2;
export const CEILING_Y = 34;
const RACK = { w: 2.2, h: 6.4, d: 1.3, pitch: 2.34 };

function seeded(seed: number) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

/** Raised-access floor: 4 x 4 steel tiles per texture, a few of them perforated vent tiles. */
function floorTextures(anisotropy: number) {
  const size = 1024, cell = size / 4, random = seeded(311);
  const make = () => { const canvas = document.createElement("canvas"); canvas.width = canvas.height = size; return canvas; };
  const color = make(), rough = make();
  const c = color.getContext("2d")!, r = rough.getContext("2d")!;
  for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 4; tx++) {
    const x = tx * cell, y = ty * cell, shade = 34 + Math.round(random() * 9);
    c.fillStyle = `rgb(${shade},${shade + 9},${shade + 18})`; c.fillRect(x, y, cell, cell);
    const gloss = 118 + Math.round(random() * 50);
    r.fillStyle = `rgb(${gloss},${gloss},${gloss})`; r.fillRect(x, y, cell, cell);
    // Fine brushing, different on every tile.
    for (let i = 0; i < 260; i++) {
      c.fillStyle = `rgba(190,210,225,${random() * 0.035})`;
      c.fillRect(x + random() * cell, y + random() * cell, 8 + random() * 60, 1);
    }
    if ((tx + ty * 3) % 7 === 2) {
      // Vent tile.
      for (let py = 28; py < cell - 20; py += 14) for (let px = 28; px < cell - 20; px += 14) {
        c.fillStyle = "#070b10"; c.beginPath(); c.arc(x + px, y + py, 3.4, 0, Math.PI * 2); c.fill();
        r.fillStyle = "#f0f0f0"; r.beginPath(); r.arc(x + px, y + py, 3.4, 0, Math.PI * 2); r.fill();
      }
    }
    // Seam, bevel highlight and corner fixings.
    c.strokeStyle = "#06090d"; c.lineWidth = 4; c.strokeRect(x, y, cell, cell);
    c.strokeStyle = "rgba(150,175,195,0.16)"; c.lineWidth = 1.5; c.strokeRect(x + 4, y + 4, cell - 8, cell - 8);
    r.strokeStyle = "#ffffff"; r.lineWidth = 4; r.strokeRect(x, y, cell, cell);
    for (const [sx, sy] of [[14, 14], [cell - 14, 14], [14, cell - 14], [cell - 14, cell - 14]] as const) {
      c.fillStyle = "#59636d"; c.beginPath(); c.arc(x + sx, y + sy, 3, 0, Math.PI * 2); c.fill();
    }
  }
  return [color, rough].map((canvas, i) => {
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = anisotropy;
    if (i === 0) texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }) as [THREE.CanvasTexture, THREE.CanvasTexture];
}

/** A storage rack front: drive sleds with handles, vents and status lights. Second canvas holds only the lights. */
function rackTextures(anisotropy: number) {
  const W = 512, H = 1536, random = seeded(97);
  const make = () => { const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H; return canvas; };
  const face = make(), glow = make();
  const c = face.getContext("2d")!, g = glow.getContext("2d")!;
  c.fillStyle = "#10151b"; c.fillRect(0, 0, W, H);
  g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
  c.fillStyle = "#1c232c"; c.fillRect(0, 0, 26, H); c.fillRect(W - 26, 0, 26, H);
  const lights = [SCENE.mint, SCENE.mint, SCENE.mint, SCENE.blue, SCENE.amber];
  const units = 30, unit = (H - 96) / units;
  for (let u = 0; u < units; u++) {
    const y = 60 + u * unit;
    c.fillStyle = u % 6 === 5 ? "#0b0f14" : "#222a34"; c.fillRect(38, y + 3, W - 76, unit - 6);
    c.strokeStyle = "rgba(160,180,200,0.14)"; c.lineWidth = 1; c.strokeRect(38.5, y + 3.5, W - 77, unit - 7);
    if (u % 6 === 5) {
      for (let x = 52; x < W - 52; x += 9) { c.fillStyle = "#1f2731"; c.fillRect(x, y + 10, 4, unit - 20); }
      continue;
    }
    for (let bay = 0; bay < 4; bay++) {
      const x = 48 + bay * 104;
      c.fillStyle = "#161c24"; c.fillRect(x, y + 8, 96, unit - 16);
      c.fillStyle = "#3a4552"; c.fillRect(x + 6, y + unit / 2 - 3, 44, 6);
      const lit = random() > 0.22, tint = lights[Math.floor(random() * lights.length)]!;
      for (const ctx of [c, g]) { ctx.fillStyle = lit ? tint : "#1d242c"; ctx.fillRect(x + 72, y + unit / 2 - 4, 14, 8); }
      if (lit && random() > 0.5) for (const ctx of [c, g]) { ctx.fillStyle = SCENE.mint; ctx.fillRect(x + 56, y + unit / 2 - 4, 8, 8); }
    }
  }
  for (const ctx of [c, g]) { ctx.fillStyle = SCENE.goldBright; ctx.fillRect(38, 26, W - 76, 8); }
  const textures = [face, glow].map((canvas) => {
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = anisotropy;
    return texture;
  });
  return textures as [THREE.CanvasTexture, THREE.CanvasTexture];
}

const skyVertex = `
varying vec3 vDirection;
void main() {
  vDirection = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const skyFragment = `
uniform vec3 horizon; uniform vec3 mid; uniform vec3 zenith; uniform vec3 glow;
varying vec3 vDirection;
void main() {
  float h = normalize(vDirection).y;
  vec3 color = mix(horizon, mid, smoothstep(0.0, 0.2, h));
  color = mix(color, zenith, smoothstep(0.12, 0.7, h));
  color = mix(color, horizon * 0.55, smoothstep(0.0, -0.35, h));
  color += glow * exp(-abs(h) * 14.0);
  gl_FragColor = vec4(color, 1.0);
}`;

/** The hall around the board: graded sky, tiled floor, storage racks behind every category and a lit ceiling grid. */
export function Hall({ layout }: { layout: WorldLayout }) {
  const { gl } = useThree();
  const anisotropy = Math.min(16, gl.capabilities.getMaxAnisotropy());
  const spanX = layout.width + 520, spanZ = layout.depth + 520;

  const floor = useMemo(() => {
    const [map, roughnessMap] = floorTextures(anisotropy);
    for (const texture of [map, roughnessMap]) texture.repeat.set(spanX / (TILE * 4), spanZ / (TILE * 4));
    return { map, roughnessMap };
  }, [anisotropy, spanX, spanZ]);
  useEffect(() => () => { floor.map.dispose(); floor.roughnessMap.dispose(); }, [floor]);

  const sky = useRef<THREE.Mesh>(null);
  const skyUniforms = useMemo(() => ({
    horizon: { value: new THREE.Color(SCENE.room) }, mid: { value: new THREE.Color(SCENE.skyMid) },
    zenith: { value: new THREE.Color(SCENE.skyZenith) }, glow: { value: new THREE.Color(SCENE.skyGlow) },
  }), []);
  useFrame(({ camera }) => { sky.current?.position.copy(camera.position); });

  const rack = useMemo(() => {
    const [face, glow] = rackTextures(anisotropy);
    const shell = new THREE.MeshStandardMaterial({ color: "#1a212a", metalness: 0.75, roughness: 0.42 });
    const front = new THREE.MeshStandardMaterial({ map: face, emissiveMap: glow, emissive: "#ffffff", emissiveIntensity: 1.6, metalness: 0.5, roughness: 0.45 });
    // Box faces: +x, -x, +y, -y, +z (front), -z.
    return { face, glow, shell, front, materials: [shell, shell, shell, shell, front, shell], geometry: new THREE.BoxGeometry(RACK.w, RACK.h, RACK.d) };
  }, [anisotropy]);
  useEffect(() => () => { rack.face.dispose(); rack.glow.dispose(); rack.shell.dispose(); rack.front.dispose(); rack.geometry.dispose(); }, [rack]);
  const racks = useMemo(() => {
    const spots: { x: number; z: number; turn: number }[] = [];
    for (const zone of layout.zones) {
      const z = zone.side * (AVENUE_HALF + zone.depth + 3.4);
      for (let x = zone.x0 + RACK.w / 2; x + RACK.w / 2 <= zone.x1 + 0.5; x += RACK.pitch) spots.push({ x, z, turn: zone.side > 0 ? Math.PI : 0 });
    }
    return spots;
  }, [layout]);
  const rackMesh = useRef<THREE.InstancedMesh>(null);

  const ceiling = useMemo(() => {
    const beams: number[] = [], bars: [number, number][] = [];
    const halfX = layout.width / 2 + 60, halfZ = layout.depth / 2 + 60;
    for (let z = -Math.floor(halfZ / 24) * 24; z <= halfZ; z += 24) {
      beams.push(z);
      for (let x = -Math.floor(halfX / 14) * 14; x <= halfX; x += 14) bars.push([x, z]);
    }
    return { beams, bars, length: halfX * 2 + 20 };
  }, [layout]);
  const beamMesh = useRef<THREE.InstancedMesh>(null);
  const barMesh = useRef<THREE.InstancedMesh>(null);
  const barColor = useMemo(() => new THREE.Color("#dbe9ff").multiplyScalar(1.7), []);

  useLayoutEffect(() => {
    const object = new THREE.Object3D();
    racks.forEach((spot, i) => {
      object.position.set(spot.x, FLOOR_Y + RACK.h / 2, spot.z); object.rotation.set(0, spot.turn, 0); object.updateMatrix();
      rackMesh.current!.setMatrixAt(i, object.matrix);
    });
    object.rotation.set(0, 0, 0);
    ceiling.beams.forEach((z, i) => { object.position.set(0, CEILING_Y, z); object.updateMatrix(); beamMesh.current!.setMatrixAt(i, object.matrix); });
    ceiling.bars.forEach(([x, z], i) => { object.position.set(x, CEILING_Y - 0.5, z); object.updateMatrix(); barMesh.current!.setMatrixAt(i, object.matrix); });
    for (const mesh of [rackMesh.current!, beamMesh.current!, barMesh.current!]) { mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere(); }
  }, [racks, ceiling]);

  return (
    <group name="hall">
      <mesh ref={sky} renderOrder={-10} frustumCulled={false} raycast={() => null}>
        <sphereGeometry args={[480, 32, 20]} />
        <shaderMaterial uniforms={skyUniforms} vertexShader={skyVertex} fragmentShader={skyFragment} side={THREE.BackSide} depthWrite={false} depthTest={false} fog={false} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={FLOOR_Y} receiveShadow raycast={() => null}>
        <planeGeometry args={[spanX, spanZ]} />
        <meshPhysicalMaterial map={floor.map} roughnessMap={floor.roughnessMap} metalness={0.55} roughness={0.9} clearcoat={0.25} clearcoatRoughness={0.5} />
      </mesh>
      <instancedMesh ref={rackMesh} args={[rack.geometry, rack.materials, racks.length]} castShadow receiveShadow raycast={() => null} dispose={null} />
      <instancedMesh ref={beamMesh} args={[undefined, undefined, ceiling.beams.length]} raycast={() => null}>
        <boxGeometry args={[ceiling.length, 0.7, 0.9]} />
        <meshStandardMaterial color="#1b232d" metalness={0.7} roughness={0.5} />
      </instancedMesh>
      <instancedMesh ref={barMesh} args={[undefined, undefined, ceiling.bars.length]} raycast={() => null}>
        <boxGeometry args={[9, 0.1, 0.42]} />
        <meshBasicMaterial color={barColor} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}
