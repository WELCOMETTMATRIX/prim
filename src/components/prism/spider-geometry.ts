import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { SCENE } from "./scene-palette";

/**
 * A field spider: armoured carapace, sensor cluster, data core and eight three-segment legs.
 * It faces +Z with its feet on y = 0. Extra attributes drive the shader:
 *   leg  = (hipX, hipZ, gaitPhase, weight)  weight 0 at the hip .. 1 at the foot, 0 for the body
 *   glow = 1 on the lights (sensors and data core)
 */
export const GAIT_FREQUENCY = 24.5; // radians of leg cycle per unit walked: feet stay planted

type Part = { geometry: THREE.BufferGeometry; color: string; leg?: [number, number, number]; weight?: (y: THREE.Vector3) => number; glow?: number };

function finish({ geometry, color, leg, weight, glow = 0 }: Part) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute("uv");
  const position = g.getAttribute("position");
  const count = position.count;
  const tint = new THREE.Color(color);
  const colors = new Float32Array(count * 3), legs = new Float32Array(count * 4), glows = new Float32Array(count);
  const v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    colors[i * 3] = tint.r; colors[i * 3 + 1] = tint.g; colors[i * 3 + 2] = tint.b;
    if (leg && weight) { v.fromBufferAttribute(position, i); legs.set([leg[0], leg[1], leg[2], weight(v)], i * 4); }
    glows[i] = glow;
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.setAttribute("leg", new THREE.BufferAttribute(legs, 4));
  g.setAttribute("glow", new THREE.BufferAttribute(glows, 1));
  return g;
}

function segment(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) {
  const length = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r1, r0, length, 5, 1, true);
  g.translate(0, length / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  g.translate(a.x, a.y, a.z);
  return g;
}
const ellipsoid = (rx: number, ry: number, rz: number, x: number, y: number, z: number, w = 10, h = 7) =>
  new THREE.SphereGeometry(1, w, h).scale(rx, ry, rz).translate(x, y, z);

export function spiderGeometry() {
  const parts: Part[] = [
    // Abdomen shell, its raised data core, and the armoured head.
    { geometry: ellipsoid(0.078, 0.056, 0.105, 0, 0.105, -0.1), color: SCENE.gunmetal },
    { geometry: ellipsoid(0.016, 0.012, 0.06, 0, 0.156, -0.1, 8, 5), color: SCENE.white, glow: 1 },
    { geometry: ellipsoid(0.085, 0.012, 0.03, 0, 0.118, -0.045, 8, 4), color: SCENE.gold },
    { geometry: ellipsoid(0.056, 0.036, 0.07, 0, 0.088, 0.04), color: "#2b333d" },
    { geometry: new THREE.CylinderGeometry(0.03, 0.036, 0.03, 10).rotateX(Math.PI / 2).translate(0, 0.092, -0.012), color: SCENE.steel },
    // Sensor cluster and feelers.
    { geometry: ellipsoid(0.01, 0.01, 0.008, 0.02, 0.1, 0.102, 6, 4), color: SCENE.white, glow: 1 },
    { geometry: ellipsoid(0.01, 0.01, 0.008, -0.02, 0.1, 0.102, 6, 4), color: SCENE.white, glow: 1 },
    { geometry: ellipsoid(0.007, 0.007, 0.006, 0.041, 0.094, 0.086, 6, 4), color: SCENE.white, glow: 1 },
    { geometry: ellipsoid(0.007, 0.007, 0.006, -0.041, 0.094, 0.086, 6, 4), color: SCENE.white, glow: 1 },
    { geometry: segment(new THREE.Vector3(0.018, 0.075, 0.1), new THREE.Vector3(0.03, 0.03, 0.15), 0.008, 0.004), color: SCENE.steel },
    { geometry: segment(new THREE.Vector3(-0.018, 0.075, 0.1), new THREE.Vector3(-0.03, 0.03, 0.15), 0.008, 0.004), color: SCENE.steel },
  ];
  const angles = [38, 72, 106, 140];
  for (const side of [-1, 1]) angles.forEach((degrees, i) => {
    const angle = (degrees * Math.PI) / 180;
    const dir = new THREE.Vector3(side * Math.sin(angle), 0, Math.cos(angle));
    const hip = new THREE.Vector3(side * 0.046, 0.085, 0.07 - i * 0.03);
    const at = (out: number, y: number) => new THREE.Vector3(hip.x + dir.x * out, y, hip.z + dir.z * out);
    const knee = at(0.1, 0.155), ankle = at(0.185, 0.06), foot = at(0.215, 0);
    const reach = 0.215;
    // Alternating tetrapod gait: neighbours and opposite legs step half a cycle apart.
    const phase = (i + (side > 0 ? 1 : 0)) % 2 ? Math.PI : 0;
    const leg: [number, number, number] = [hip.x, hip.z, phase];
    const weight = (v: THREE.Vector3) => Math.min(1, Math.hypot(v.x - hip.x, v.z - hip.z) / reach);
    parts.push(
      { geometry: segment(hip, knee, 0.013, 0.011), color: SCENE.gunmetal, leg, weight },
      { geometry: new THREE.IcosahedronGeometry(0.015, 0).translate(knee.x, knee.y, knee.z), color: SCENE.gold, leg, weight },
      { geometry: segment(knee, ankle, 0.011, 0.008), color: "#39424d", leg, weight },
      { geometry: new THREE.IcosahedronGeometry(0.0105, 0).translate(ankle.x, ankle.y, ankle.z), color: SCENE.steel, leg, weight },
      { geometry: segment(ankle, foot, 0.008, 0.003), color: SCENE.steel, leg, weight },
    );
  });
  const finished = parts.map(finish);
  const merged = mergeGeometries(finished)!;
  finished.forEach((g) => g.dispose());
  parts.forEach((p) => p.geometry.dispose());
  merged.computeBoundingSphere();
  return merged;
}

/** Physically shaded metal whose vertex stage walks the legs and whose lights show the cargo state. */
export function spiderMaterial() {
  const material = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.86, roughness: 0.34, clearcoat: 0.55, clearcoatRoughness: 0.3 });

  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute vec4 leg;\nattribute float glow;\nattribute vec3 anim;\nvarying float vGlow;\nvarying float vCarry;\n` + shader.vertexShader
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>
        float legCycle = anim.x * ${GAIT_FREQUENCY.toFixed(1)} + leg.z;
        float legSwing = -sign(leg.x) * sin(legCycle) * 0.3 * anim.y * leg.w;
        float legC = cos(legSwing), legS = sin(legSwing);
        if (leg.w > 0.0) objectNormal.xz = vec2(legC * objectNormal.x + legS * objectNormal.z, -legS * objectNormal.x + legC * objectNormal.z);`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vGlow = glow; vCarry = anim.z;
        if (leg.w > 0.0) {
          vec2 fromHip = transformed.xz - leg.xy;
          transformed.xz = leg.xy + vec2(legC * fromHip.x + legS * fromHip.y, -legS * fromHip.x + legC * fromHip.y);
          transformed.y += max(0.0, cos(legCycle)) * 0.04 * anim.y * leg.w * leg.w;
        } else {
          transformed.y += sin(anim.x * ${(GAIT_FREQUENCY * 2).toFixed(1)}) * 0.004 * anim.y;
        }`);
    shader.fragmentShader = `varying float vGlow;\nvarying float vCarry;\n` + shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
        totalEmissiveRadiance += vGlow * mix(vec3(0.25, 0.8, 1.0), vec3(1.0, 0.7, 0.22), vCarry) * (0.9 + 1.5 * vCarry);`,
    );
  };
  material.customProgramCacheKey = () => "field-spider-v1";
  return material;
}
