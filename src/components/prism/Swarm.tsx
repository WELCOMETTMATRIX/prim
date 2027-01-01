import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { NewsFeed } from "@/lib/engine-data";
import type { MarketAsset } from "@/lib/market-model";
import type { PacketKind, SwarmSim } from "@/lib/swarm-sim";
import type { Screening } from "@/lib/token-catalog";
import { pointAlong, type Point, type WorldLayout } from "@/lib/world-layout";
import { SCENE } from "./scene-palette";
import { drawBaseScreen, drawCoreScreen, type NetworkFeed } from "./screens";
import { spiderGeometry, spiderMaterial } from "./spider-geometry";

const MAX_PACKETS = 96;
const CABLE_Y = 0.1;
const PACKET_COLOR: Record<PacketKind, string> = { market: SCENE.amber, results: SCENE.mint, news: SCENE.blue, network: SCENE.white };

function tinted(geometry: THREE.BufferGeometry, color: string) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute("uv");
  const tint = new THREE.Color(color), count = g.getAttribute("position").count, colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) { colors[i * 3] = tint.r; colors[i * 3 + 1] = tint.g; colors[i * 3 + 2] = tint.b; }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return g;
}
function merge(parts: THREE.BufferGeometry[]) {
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

/** The walking spiders: one instanced mesh, legs animated on the GPU from the distance each has walked. */
function Spiders({ sim, onSpider }: { sim: SwarmSim; onSpider: (index: number) => void }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const shadows = useRef<THREE.InstancedMesh>(null);
  const picker = useRef<THREE.InstancedMesh>(null);
  const { gl } = useThree();
  const resources = useMemo(() => {
    const geometry = spiderGeometry();
    const anim = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, sim.count) * 3), 3);
    anim.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("anim", anim);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const c = canvas.getContext("2d")!;
    const gradient = c.createRadialGradient(64, 64, 6, 64, 64, 62);
    gradient.addColorStop(0, "rgba(0,0,0,0.62)"); gradient.addColorStop(0.55, "rgba(0,0,0,0.28)"); gradient.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = gradient; c.fillRect(0, 0, 128, 128);
    const blob = new THREE.CanvasTexture(canvas);
    return { geometry, anim, material: spiderMaterial(), blob, shadowGeometry: new THREE.PlaneGeometry(0.52, 0.6).rotateX(-Math.PI / 2), pickGeometry: new THREE.CircleGeometry(0.5, 10).rotateX(-Math.PI / 2) };
  }, [sim]);
  useEffect(() => () => { resources.geometry.dispose(); resources.material.dispose(); resources.blob.dispose(); resources.shadowGeometry.dispose(); resources.pickGeometry.dispose(); }, [resources]);
  useFrame(() => {
    const spiders = mesh.current, blobs = shadows.current, picks = picker.current;
    if (!spiders || !blobs || !picks) return;
    const m = spiders.instanceMatrix.array as Float32Array, b = blobs.instanceMatrix.array as Float32Array, p = picks.instanceMatrix.array as Float32Array, a = resources.anim.array as Float32Array;
    for (let s = 0; s < sim.count; s++) {
      const cos = Math.cos(sim.heading[s]!), sin = Math.sin(sim.heading[s]!), o = s * 16;
      m[o] = cos; m[o + 1] = 0; m[o + 2] = -sin; m[o + 3] = 0;
      m[o + 4] = 0; m[o + 5] = 1; m[o + 6] = 0; m[o + 7] = 0;
      m[o + 8] = sin; m[o + 9] = 0; m[o + 10] = cos; m[o + 11] = 0;
      m[o + 12] = sim.x[s]!; m[o + 13] = 0; m[o + 14] = sim.z[s]!; m[o + 15] = 1;
      for (let k = 0; k < 16; k++) b[o + k] = m[o + k]!;
      b[o + 13] = 0.006;
      // Invisible pick disc: a worker is easy to click and easy to tap without hiding the floor.
      p[o] = 1; p[o + 5] = 1; p[o + 10] = 1; p[o + 15] = 1;
      p[o + 12] = sim.x[s]!; p[o + 13] = 0.02; p[o + 14] = sim.z[s]!;
      a[s * 3] = sim.gait[s]!; a[s * 3 + 1] = sim.moving[s]!; a[s * 3 + 2] = sim.carry[s]!;
    }
    spiders.instanceMatrix.needsUpdate = true; blobs.instanceMatrix.needsUpdate = true; picks.instanceMatrix.needsUpdate = true; resources.anim.needsUpdate = true;
  });
  if (!sim.count) return null;
  const click = (event: ThreeEvent<MouseEvent>) => {
    if (event.delta > 5 || event.instanceId === undefined) return;
    event.stopPropagation();
    onSpider(event.instanceId);
  };
  return (
    <group name="spiders">
      <instancedMesh ref={shadows} args={[resources.shadowGeometry, undefined, sim.count]} frustumCulled={false} raycast={() => null}>
        <meshBasicMaterial map={resources.blob} transparent depthWrite={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
      </instancedMesh>
      <instancedMesh ref={mesh} args={[resources.geometry, resources.material, sim.count]} frustumCulled={false} raycast={() => null} />
      <instancedMesh
        ref={picker}
        args={[resources.pickGeometry, undefined, sim.count]}
        frustumCulled={false}
        onClick={click}
        onPointerOver={(event) => { event.stopPropagation(); gl.domElement.style.cursor = "pointer"; }}
        onPointerOut={() => { if (gl.domElement.style.cursor === "pointer") gl.domElement.style.cursor = ""; }}
      >
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </instancedMesh>
    </group>
  );
}

/** Marks the inspected worker on the floor without touching the pipeline that drives it. */
function SpiderBeacon({ sim, index }: { sim: SwarmSim; index: number }) {
  const ring = useRef<THREE.Mesh>(null);
  const beam = useRef<THREE.Mesh>(null);
  useFrame(() => {
    if (!ring.current || !beam.current || index >= sim.count) return;
    const x = sim.x[index]!, z = sim.z[index]!;
    ring.current.position.set(x, 0.024, z);
    ring.current.scale.setScalar(1 + Math.sin(sim.time * 3.4) * 0.1);
    beam.current.position.set(x, 0.55, z);
    beam.current.rotation.y = sim.time * 0.8;
  });
  return (
    <group name="spider-beacon">
      <mesh ref={ring} rotation-x={-Math.PI / 2} raycast={() => null}>
        <ringGeometry args={[0.46, 0.53, 40]} />
        <meshBasicMaterial color={SCENE.amber} toneMapped={false} transparent opacity={0.95} depthWrite={false} />
      </mesh>
      <mesh ref={beam} raycast={() => null}>
        <cylinderGeometry args={[0.012, 0.012, 1.1, 5, 1, true]} />
        <meshBasicMaterial color={SCENE.amber} toneMapped={false} transparent opacity={0.32} depthWrite={false} />
      </mesh>
    </group>
  );
}

/** Short telemetry links exist only when the simulation exchanged a real sample. */
function PeerLinks({ sim }: { sim: SwarmSim }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const object = useMemo(() => new THREE.Object3D(), []);
  const target = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    if (!mesh.current) return;
    mesh.current.count = sim.peerLinks.length;
    sim.peerLinks.forEach((link, i) => {
      const ax = sim.x[link.from]!, az = sim.z[link.from]!;
      const bx = sim.x[link.to]!, bz = sim.z[link.to]!;
      object.position.set((ax + bx) / 2, 0.18, (az + bz) / 2);
      target.set(bx, 0.18, bz);
      object.lookAt(target);
      object.scale.set(0.012, 0.012, Math.max(0.001, Math.hypot(bx - ax, bz - az)));
      object.updateMatrix();
      mesh.current!.setMatrixAt(i, object.matrix);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={mesh} args={[undefined, undefined, Math.max(1, sim.count)]} frustumCulled={false} raycast={() => null}>
    <boxGeometry args={[1, 1, 1]} />
    <meshBasicMaterial color={SCENE.blue} toneMapped={false} />
  </instancedMesh>;
}

function cableCurve(points: readonly Point[]) {
  const path = new THREE.CurvePath<THREE.Vector3>();
  const v = (p: Point) => new THREE.Vector3(p[0], CABLE_Y, p[1]);
  let from = v(points[0]!);
  for (let i = 1; i < points.length; i++) {
    const corner = v(points[i]!);
    const next = points[i + 1];
    if (!next) { path.add(new THREE.LineCurve3(from, corner)); break; }
    const radius = Math.min(0.45, from.distanceTo(corner) / 2, corner.distanceTo(v(next)) / 2);
    const entry = corner.clone().add(from.clone().sub(corner).setLength(radius));
    const exit = corner.clone().add(v(next).sub(corner).setLength(radius));
    path.add(new THREE.LineCurve3(from, entry));
    path.add(new THREE.QuadraticBezierCurve3(entry, corner, exit));
    from = exit;
  }
  return path;
}

/** Trunk cables from the core to every base, and the packets travelling on them. */
function Cables({ sim, layout }: { sim: SwarmSim; layout: WorldLayout }) {
  const geometry = useMemo(() => {
    const parts: THREE.BufferGeometry[] = [];
    for (const cable of layout.cables) {
      parts.push(tinted(new THREE.TubeGeometry(cableCurve(cable.points), Math.max(24, Math.ceil(cable.length * 2.5)), 0.085, 8, false), SCENE.rubber));
      for (const end of [cable.points[0]!, cable.points.at(-1)!]) parts.push(tinted(new THREE.CylinderGeometry(0.13, 0.13, 0.34, 10).rotateX(Math.PI / 2).translate(end[0], CABLE_Y, end[1]), SCENE.steel));
      // Cable clips along the run.
      for (let s = 2.5; s < cable.length - 1.5; s += 4) {
        const p = pointAlong(cable.points, s);
        parts.push(tinted(new THREE.BoxGeometry(0.3, 0.05, 0.3).translate(p[0], 0.025, p[1]), SCENE.gold));
      }
    }
    return merge(parts);
  }, [layout]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const packets = useRef<THREE.InstancedMesh>(null);
  const capsule = useMemo(() => new THREE.CapsuleGeometry(0.105, 0.36, 4, 12).rotateX(Math.PI / 2), []);
  useEffect(() => () => capsule.dispose(), [capsule]);
  const object = useMemo(() => new THREE.Object3D(), []);
  const colors = useMemo(() => Object.fromEntries(Object.entries(PACKET_COLOR).map(([kind, color]) => [kind, new THREE.Color(color).multiplyScalar(1.35)])) as Record<PacketKind, THREE.Color>, []);
  const a = useMemo<Point>(() => [0, 0], []), b = useMemo<Point>(() => [0, 0], []);
  useFrame(() => {
    const mesh = packets.current;
    if (!mesh) return;
    const count = Math.min(MAX_PACKETS, sim.packets.length);
    for (let i = 0; i < count; i++) {
      const packet = sim.packets[i]!;
      const cable = layout.cables[packet.zone]!;
      const s = packet.direction === 1 ? packet.distance : cable.length - packet.distance;
      pointAlong(cable.points, s, a); pointAlong(cable.points, s + 0.2 * packet.direction, b);
      object.position.set(a[0], CABLE_Y, a[1]);
      object.rotation.set(0, Math.atan2(b[0] - a[0], b[1] - a[1]), 0);
      object.scale.setScalar(packet.kind === "market" || packet.kind === "results" ? 1 + Math.min(0.6, packet.payload / 160) : 0.75);
      object.updateMatrix();
      mesh.setMatrixAt(i, object.matrix);
      mesh.setColorAt(i, colors[packet.kind]);
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });
  return (
    <group name="cables">
      <mesh geometry={geometry} castShadow receiveShadow raycast={() => null}>
        <meshPhysicalMaterial vertexColors metalness={0.35} roughness={0.5} clearcoat={0.5} clearcoatRoughness={0.35} />
      </mesh>
      <instancedMesh ref={packets} args={[undefined, undefined, MAX_PACKETS]} frustumCulled={false} raycast={() => null}>
        <primitive object={capsule} attach="geometry" />
        <meshBasicMaterial toneMapped={false} transparent opacity={0.92} />
      </instancedMesh>
    </group>
  );
}

function useScreen(width: number, height: number) {
  const { gl } = useThree();
  const screen = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(16, gl.capabilities.getMaxAnisotropy());
    return { context: canvas.getContext("2d")!, texture };
  }, [gl, width, height]);
  useEffect(() => () => screen.texture.dispose(), [screen]);
  return screen;
}

function baseGeometry() {
  return merge([
    tinted(new RoundedBoxGeometry(3.9, 0.1, 2.6, 2, 0.04).translate(0, 0.05, 0), SCENE.gunmetal),
    tinted(new THREE.BoxGeometry(3.98, 0.03, 2.68).translate(0, 0.015, 0), SCENE.gold),
    tinted(new RoundedBoxGeometry(2.4, 1.56, 0.42, 2, 0.04).translate(0, 0.9, -0.74), "#171d25"),
    tinted(new THREE.BoxGeometry(2.2, 1.4, 0.06).translate(0, 0.9, -0.52), "#06090c"),
    tinted(new THREE.BoxGeometry(2.6, 0.06, 0.5).translate(0, 1.7, -0.74), SCENE.steel),
    ...[-1, 1].flatMap((side) => [
      tinted(new THREE.BoxGeometry(0.16, 1.9, 0.16).translate(side * 1.4, 0.95, -0.74), SCENE.steel),
      tinted(new THREE.BoxGeometry(0.5, 0.22, 0.32).translate(0, 0.16, side * 1.14), SCENE.steel),
      tinted(new THREE.BoxGeometry(0.9, 0.05, 0.5).translate(side * 1.2, 0.125, 0.75), SCENE.gold),
    ]),
    tinted(new THREE.CylinderGeometry(0.02, 0.03, 1.5, 6).translate(1.4, 2.65, -0.74), SCENE.steel),
  ]);
}

function BaseScreen({ sim, layout, zone, assets, spiders }: { sim: SwarmSim; layout: WorldLayout; zone: number; assets: RefObject<MarketAsset[]>; spiders: number }) {
  const screen = useScreen(1024, 640);
  const timer = useRef(1 - zone * 0.09);
  const signature = useRef("");
  const z = layout.zones[zone]!;
  useLayoutEffect(() => {
    drawBaseScreen(screen.context, z, sim.bases[zone]!, spiders, assets.current, false);
    screen.texture.needsUpdate = true;
    signature.current = "";
  }, [screen, sim, z, zone, spiders, assets]);
  useFrame((_, delta) => {
    timer.current += Math.min(delta, 0.1);
    if (timer.current < 1) return;
    timer.current = 0;
    const base = sim.bases[zone]!;
    const next = `${base.queued}|${base.delivered}|${base.received}|${base.readings[0]?.token ?? -1}`;
    if (next === signature.current) return;
    signature.current = next;
    drawBaseScreen(screen.context, z, base, spiders, assets.current, base.received > 0);
    screen.texture.needsUpdate = true;
  });
  return (
    <mesh position={[z.base[0], 0.9, z.base[1] - 0.485]} raycast={() => null}>
      <planeGeometry args={[2.1, 1.3125]} />
      <meshBasicMaterial map={screen.texture} toneMapped={false} />
    </mesh>
  );
}

function Bases({ sim, layout, assets }: { sim: SwarmSim; layout: WorldLayout; assets: RefObject<MarketAsset[]> }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const beacons = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(baseGeometry, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const counts = useMemo(() => { const c = layout.zones.map(() => 0); for (let s = 0; s < sim.count; s++) c[sim.zone[s]!]!++; return c; }, [sim, layout]);
  useLayoutEffect(() => {
    const object = new THREE.Object3D();
    layout.zones.forEach((zone, i) => {
      object.position.set(zone.base[0], 0, zone.base[1]); object.updateMatrix();
      mesh.current!.setMatrixAt(i, object.matrix);
      object.position.set(zone.base[0] + 1.4, 3.42, zone.base[1] - 0.74); object.updateMatrix();
      beacons.current!.setMatrixAt(i, object.matrix);
    });
    for (const m of [mesh.current!, beacons.current!]) { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); }
  }, [layout]);
  const tint = useMemo(() => new THREE.Color(), []);
  useFrame(() => {
    // The mast light is lit while orders are queued, and pulses when a cable packet has just arrived.
    sim.bases.forEach((base, i) => {
      const fresh = base.lastOrderAt >= 0 ? Math.max(0, 1 - (sim.time - base.lastOrderAt) / 1.2) : 0;
      beacons.current!.setColorAt(i, tint.set(base.queued ? SCENE.amber : SCENE.mint).multiplyScalar(0.7 + fresh * 2.6));
    });
    if (beacons.current!.instanceColor) beacons.current!.instanceColor.needsUpdate = true;
  });
  return (
    <group name="bases">
      <instancedMesh ref={mesh} args={[geometry, undefined, layout.zones.length]} castShadow receiveShadow raycast={() => null}>
        <meshPhysicalMaterial vertexColors metalness={0.8} roughness={0.36} clearcoat={0.3} />
      </instancedMesh>
      <instancedMesh ref={beacons} args={[undefined, undefined, layout.zones.length]} raycast={() => null}>
        <sphereGeometry args={[0.07, 10, 8]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      {layout.zones.map((zone, i) => <BaseScreen key={zone.category} sim={sim} layout={layout} zone={i} assets={assets} spiders={counts[i] ?? 0} />)}
    </group>
  );
}

function coreGeometry() {
  return merge([
    tinted(new THREE.CylinderGeometry(3.05, 3.3, 0.3, 8).rotateY(Math.PI / 8).translate(0, 0.15, 0), SCENE.gunmetal),
    tinted(new THREE.CylinderGeometry(3.36, 3.36, 0.04, 8).rotateY(Math.PI / 8).translate(0, 0.02, 0), SCENE.gold),
    tinted(new THREE.CylinderGeometry(2.1, 2.3, 0.14, 32).translate(0, 0.37, 0), "#2d3640"),
    tinted(new THREE.CylinderGeometry(0.62, 0.74, 2.5, 24).translate(0, 1.69, 0), "#2b343f"),
    tinted(new THREE.CylinderGeometry(1.05, 0.66, 0.36, 24).translate(0, 3.12, 0), SCENE.steel),
    tinted(new THREE.CylinderGeometry(0.2, 1.05, 0.3, 24).translate(0, 3.45, 0), SCENE.gunmetal),
    ...[0, 1, 2, 3].map((i) => {
      const angle = Math.PI / 4 + (i * Math.PI) / 2;
      return tinted(new RoundedBoxGeometry(0.26, 1.5, 0.26, 1, 0.03).translate(Math.cos(angle) * 2.45, 1.05, Math.sin(angle) * 2.45), SCENE.steel);
    }),
    ...[-1, 1].map((side) => tinted(new THREE.BoxGeometry(0.2, 5.1, 0.2).translate(side * 3.62, 2.55, -2.1), SCENE.steel)),
    tinted(new RoundedBoxGeometry(7.5, 4.25, 0.22, 2, 0.05).translate(0, 5.15, -2.1), "#11161d"),
  ]);
}

function Core({ sim, network, news, screening, message, onFocus }: {
  sim: SwarmSim; network: RefObject<NetworkFeed | undefined>; news: RefObject<NewsFeed | undefined>;
  screening: RefObject<Screening | null>; message: RefObject<string>; onFocus: () => void;
}) {
  const screen = useScreen(2048, 1152);
  const geometry = useMemo(coreGeometry, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const timer = useRef(0);
  const rings = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    drawCoreScreen(screen.context, sim, network.current, news.current, screening.current, message.current);
    screen.texture.needsUpdate = true;
  }, [screen, sim, network, news, screening, message]);
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    if (rings.current) rings.current.rotation.y += dt * (0.25 + Math.min(1.5, sim.packets.length * 0.08));
    timer.current += dt;
    if (timer.current < 1) return;
    timer.current = 0;
    drawCoreScreen(screen.context, sim, network.current, news.current, screening.current, message.current);
    screen.texture.needsUpdate = true;
  });
  const click = (event: ThreeEvent<MouseEvent>) => { if (event.delta > 5) return; event.stopPropagation(); onFocus(); };
  return (
    <group name="engine-core">
      <mesh geometry={geometry} castShadow receiveShadow onClick={click}>
        <meshPhysicalMaterial vertexColors metalness={0.82} roughness={0.34} clearcoat={0.35} />
      </mesh>
      <group ref={rings}>
        {[0.95, 1.7, 2.45].map((y, i) => (
          <mesh key={y} position-y={y} rotation-x={Math.PI / 2} raycast={() => null}>
            <torusGeometry args={[0.8 + i * 0.03, 0.03, 8, 48, Math.PI * 1.6]} />
            <meshBasicMaterial color={i === 1 ? SCENE.amber : SCENE.mint} toneMapped={false} />
          </mesh>
        ))}
      </group>
      {[1, -1].map((face) => (
        <mesh key={face} position={[0, 5.15, -2.1 + face * 0.115]} rotation-y={face > 0 ? 0 : Math.PI} onClick={click}>
          <planeGeometry args={[7.2, 4.05]} />
          <meshBasicMaterial map={screen.texture} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

/** Advances the pipeline once per frame and draws everything that belongs to it. */
export function Swarm({ sim, layout, assets, flashes, network, news, screening, message, onFocus, selectedSpider, onSpider }: {
  sim: SwarmSim; layout: WorldLayout; assets: RefObject<MarketAsset[]>; flashes: { current: number[] };
  network: RefObject<NetworkFeed | undefined>; news: RefObject<NewsFeed | undefined>; screening: RefObject<Screening | null>;
  message: RefObject<string>; onFocus: () => void;
  selectedSpider: number | null; onSpider: (index: number) => void;
}) {
  // Priority -1 so a frame starts from the current state. The pipeline itself is driven by a
  // wall-clock timer in PrismApp: frames draw the swarm, they never pace it.
  useFrame(() => {
    if (sim.sampled.length) {
      flashes.current.push(...sim.sampled.slice(-64));
      sim.sampled.length = 0;
    }
  }, -1);
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    // Development only: fast-forward the pipeline, and locate a worker on screen for audits.
    Object.assign(window, {
      __prismSim: (seconds: number) => { for (let t = 0; t < Math.min(600, seconds); t += 0.05) sim.step(0.05); return sim.totals(); },
      __prismSpiderScreen: (index: number) => {
        const point = new THREE.Vector3(sim.x[index]!, 0.12, sim.z[index]!).project(camera);
        return {
          x: Math.round((point.x * 0.5 + 0.5) * size.width),
          y: Math.round((-point.y * 0.5 + 0.5) * size.height),
          state: sim.state[index]!,
        };
      },
    });
    return () => {
      const host = window as unknown as { __prismSim?: unknown; __prismSpiderScreen?: unknown };
      delete host.__prismSim;
      delete host.__prismSpiderScreen;
    };
  }, [sim, camera, size]);
  return (
    <group name="swarm">
      <Cables sim={sim} layout={layout} />
      <Bases sim={sim} layout={layout} assets={assets} />
      <Core sim={sim} network={network} news={news} screening={screening} message={message} onFocus={onFocus} />
      <Spiders sim={sim} onSpider={onSpider} />
      <PeerLinks sim={sim} />
      {selectedSpider !== null && selectedSpider < sim.count && (
        <SpiderBeacon key={selectedSpider} sim={sim} index={selectedSpider} />
      )}
    </group>
  );
}
