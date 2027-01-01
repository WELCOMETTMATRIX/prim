import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { MarketAsset } from "@/lib/market-model";
import { CHIP_D, CHIP_W, nearestChips, type WorldLayout } from "@/lib/world-layout";
import { dieLithography, microRoughness } from "./chip-surfaces";
import { SCENE } from "./scene-palette";

/** Heights of the chip stack, from the board up. */
export const CHIP = { packageTop: 0.07, dieZ: -0.13, dieW: 1.04, dieD: 0.62, dieTop: 0.126, plateZ: 0.345, plateW: 1.04, plateD: 0.195, plateTop: 0.119 } as const;
const DETAIL_CHIPS = 28;
const FLASH_SECONDS = 1.1;

function tinted(geometry: THREE.BufferGeometry, color: string) {
  const tint = new THREE.Color(color);
  const count = geometry.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) { colors[i * 3] = tint.r; colors[i * 3 + 1] = tint.g; colors[i * 3 + 2] = tint.b; }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry.index ? geometry.toNonIndexed() : geometry;
}

/** Package, gold seal ring, die carrier, nameplate and lead frames: one mesh for every chip. */
function packageGeometry() {
  const parts = [
    // A plain box: with thousands of chips, a rounded edge this small costs more triangles than it shows.
    tinted(new THREE.BoxGeometry(CHIP_W, 0.07, CHIP_D).translate(0, 0.035, 0), SCENE.package),
    tinted(new THREE.BoxGeometry(1.1, 0.02, 0.93).translate(0, 0.078, 0), SCENE.gold),
    tinted(new THREE.BoxGeometry(1.06, 0.034, 0.64).translate(0, 0.108, CHIP.dieZ), SCENE.die),
    tinted(new THREE.BoxGeometry(1.06, 0.03, 0.2).translate(0, 0.103, CHIP.plateZ), SCENE.plate),
    tinted(new THREE.BoxGeometry(0.035, 0.016, 0.84).translate(-CHIP_W / 2 - 0.012, 0.012, 0), SCENE.goldBright),
    tinted(new THREE.BoxGeometry(0.035, 0.016, 0.84).translate(CHIP_W / 2 + 0.012, 0.012, 0), SCENE.goldBright),
  ];
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

/** Bond wires and gull-wing leads, drawn only on the chips nearest the camera. */
function detailGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const wire = (ax: number, az: number, bx: number, bz: number) => {
    const curve = new THREE.CubicBezierCurve3(
      new THREE.Vector3(ax, CHIP.dieTop, az), new THREE.Vector3(ax, CHIP.dieTop + 0.03, az),
      new THREE.Vector3(bx, 0.125, bz), new THREE.Vector3(bx, 0.09, bz),
    );
    parts.push(new THREE.TubeGeometry(curve, 6, 0.0028, 3, false));
  };
  const halfW = CHIP.dieW / 2, halfD = CHIP.dieD / 2;
  for (let i = 0; i < 26; i++) {
    const x = (i / 25 - 0.5) * (CHIP.dieW - 0.06);
    wire(x, CHIP.dieZ - halfD + 0.012, x * 1.02, CHIP.dieZ - halfD - 0.022);
    wire(x, CHIP.dieZ + halfD - 0.012, x * 1.02, CHIP.dieZ + halfD + 0.018);
  }
  for (let i = 0; i < 14; i++) {
    const z = CHIP.dieZ + (i / 13 - 0.5) * (CHIP.dieD - 0.06);
    wire(-halfW + 0.012, z, -halfW - 0.022, z);
    wire(halfW - 0.012, z, halfW + 0.022, z);
  }
  for (const side of [-1, 1]) for (let i = 0; i < 14; i++) {
    const z = (i / 13 - 0.5) * 0.8, x = side * (CHIP_W / 2);
    parts.push(new THREE.BoxGeometry(0.05, 0.012, 0.03).translate(x + side * 0.012, 0.045, z));
    parts.push(new THREE.BoxGeometry(0.012, 0.04, 0.03).translate(x + side * 0.037, 0.026, z));
    parts.push(new THREE.BoxGeometry(0.05, 0.012, 0.03).translate(x + side * 0.058, 0.006, z));
  }
  const merged = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
  parts.forEach((p) => p.dispose());
  return merged;
}

export function Chips({ assets, layout, onSelect, paused, flashes }: {
  assets: MarketAsset[]; layout: WorldLayout; onSelect: (id: string) => void; paused: boolean;
  /** Chip indices a spider has just sampled; drained here to flash the status strip. */
  flashes: { current: number[] };
}) {
  const { camera, gl } = useThree();
  const bodies = useRef<THREE.InstancedMesh>(null);
  const dies = useRef<THREE.InstancedMesh>(null);
  const leds = useRef<THREE.InstancedMesh>(null);
  const details = useRef<THREE.InstancedMesh>(null);
  const resources = useMemo(() => {
    const anisotropy = Math.min(16, gl.capabilities.getMaxAnisotropy());
    const roughness = microRoughness();
    const litho = dieLithography(anisotropy);
    const activity = { value: 0 };
    const dieMaterial = new THREE.MeshPhysicalMaterial({
      map: litho, metalness: 0.72, roughness: 0.28, clearcoat: 0.6, clearcoatRoughness: 0.22,
      iridescence: 0.32, iridescenceIOR: 1.45, iridescenceThicknessMinimum: 180, iridescenceThicknessMaximum: 380,
    });
    dieMaterial.onBeforeCompile = (shader) => {
      shader.uniforms["activityTime"] = activity;
      shader.vertexShader = "varying vec3 vDiePosition;\n" + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvDiePosition = (instanceMatrix * vec4(position, 1.0)).xyz;");
      shader.fragmentShader = "uniform float activityTime; varying vec3 vDiePosition;\n" + shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\nfloat wave = 0.5 + 0.5 * sin(activityTime * 1.4 + vDiePosition.x * 2.1 + vDiePosition.z * 1.3);\ntotalEmissiveRadiance += diffuseColor.rgb * (0.05 + 0.1 * wave);",
      );
    };
    dieMaterial.customProgramCacheKey = () => "die-activity-v2";
    return {
      roughness, litho, activity, dieMaterial,
      body: packageGeometry(),
      bodyMaterial: new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.78, roughness: 0.36, roughnessMap: roughness, clearcoat: 0.25, clearcoatRoughness: 0.4 }),
      die: new THREE.PlaneGeometry(CHIP.dieW, CHIP.dieD).rotateX(-Math.PI / 2),
      led: new THREE.BoxGeometry(0.34, 0.01, 0.016),
      ledMaterial: new THREE.MeshBasicMaterial({ toneMapped: false }),
      detail: detailGeometry(),
      detailMaterial: new THREE.MeshStandardMaterial({ color: SCENE.goldBright, metalness: 0.95, roughness: 0.24 }),
    };
  }, [gl]);
  useEffect(() => () => {
    for (const value of Object.values(resources)) if (value instanceof THREE.BufferGeometry || value instanceof THREE.Material || value instanceof THREE.Texture) value.dispose();
  }, [resources]);

  const object = useMemo(() => new THREE.Object3D(), []);
  const baseColors = useMemo(() => {
    const up = new THREE.Color(SCENE.mint).multiplyScalar(0.5), down = new THREE.Color(SCENE.red).multiplyScalar(0.5), flat = new THREE.Color(SCENE.silkDim).multiplyScalar(0.3);
    return assets.map((asset) => (!Number.isFinite(asset.change) ? flat : asset.change >= 0 ? up : down));
  }, [assets]);
  useLayoutEffect(() => {
    const total = layout.total;
    for (let i = 0; i < total; i++) {
      const x = layout.positions[i * 2]!, z = layout.positions[i * 2 + 1]!;
      object.position.set(x, 0, z); object.updateMatrix();
      bodies.current!.setMatrixAt(i, object.matrix);
      object.position.set(x, CHIP.dieTop, z + CHIP.dieZ); object.updateMatrix();
      dies.current!.setMatrixAt(i, object.matrix);
      object.position.set(x, 0.076, z + CHIP_D / 2 - 0.016); object.updateMatrix();
      leds.current!.setMatrixAt(i, object.matrix);
    }
    for (const mesh of [bodies.current!, dies.current!, leds.current!]) { mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere(); }
  }, [layout, object]);
  useLayoutEffect(() => {
    baseColors.forEach((color, i) => leds.current!.setColorAt(i, color));
    if (leds.current!.instanceColor) leds.current!.instanceColor.needsUpdate = true;
  }, [baseColors]);

  const active = useRef(new Map<number, number>());
  const clock = useRef(0);
  const near = useRef({ timer: 1, key: "", last: new THREE.Vector3(Infinity, 0, 0) });
  const white = useMemo(() => new THREE.Color(SCENE.white).multiplyScalar(1.5), []);
  const mixed = useMemo(() => new THREE.Color(), []);
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    if (!paused) { clock.current += dt; resources.activity.value = clock.current; }
    // Status strips flash when a spider reads the chip.
    for (const index of flashes.current) active.current.set(index, FLASH_SECONDS);
    flashes.current.length = 0;
    if (active.current.size && leds.current) {
      for (const [index, left] of active.current) {
        const remaining = left - dt;
        const base = baseColors[index];
        if (!base) { active.current.delete(index); continue; }
        if (remaining <= 0) { leds.current.setColorAt(index, base); active.current.delete(index); }
        else { leds.current.setColorAt(index, mixed.copy(base).lerp(white, remaining / FLASH_SECONDS)); active.current.set(index, remaining); }
      }
      if (leds.current.instanceColor) leds.current.instanceColor.needsUpdate = true;
    }
    // Fine detail follows the camera.
    const n = near.current;
    n.timer += dt;
    if (n.timer < 0.3 || !details.current || camera.position.distanceToSquared(n.last) < 0.2) return;
    n.timer = 0; n.last.copy(camera.position);
    const indices = camera.position.y > 16 ? [] : nearestChips(layout, camera.position.x, camera.position.z, DETAIL_CHIPS);
    const key = indices.join(",");
    if (key === n.key) return;
    n.key = key;
    details.current.count = indices.length;
    indices.forEach((index, slot) => {
      object.position.set(layout.positions[index * 2]!, 0, layout.positions[index * 2 + 1]!); object.updateMatrix();
      details.current!.setMatrixAt(slot, object.matrix);
    });
    details.current.instanceMatrix.needsUpdate = true;
  });

  const select = (event: ThreeEvent<MouseEvent>) => {
    if (event.delta > 5 || event.instanceId === undefined) return;
    const asset = assets[event.instanceId];
    if (!asset) return;
    event.stopPropagation();
    onSelect(asset.id);
  };
  return (
    <group name="chips">
      <instancedMesh ref={bodies} args={[resources.body, resources.bodyMaterial, layout.total]} castShadow receiveShadow onClick={select} dispose={null} />
      <instancedMesh ref={dies} args={[resources.die, resources.dieMaterial, layout.total]} raycast={() => null} dispose={null} />
      <instancedMesh ref={leds} args={[resources.led, resources.ledMaterial, layout.total]} raycast={() => null} dispose={null} />
      <instancedMesh ref={details} args={[resources.detail, resources.detailMaterial, DETAIL_CHIPS]} frustumCulled={false} raycast={() => null} dispose={null} />
    </group>
  );
}
