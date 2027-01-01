import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { MarketAsset } from "@/lib/market-model";
import { categoryInfo } from "@/lib/trust";
import { AVENUE_HALF, BLOCK_D, BLOCK_W, WORLD_MARGIN, type WorldLayout, type Zone } from "@/lib/world-layout";
import { blockTraces, boardSurface, microRoughness } from "./chip-surfaces";
import { SANS, MONO, SCENE } from "./scene-palette";

const SLAB = 0.14;

/** A raised slab whose texture is laid out in world units, so every slab shares one seamless board. */
function slab(x0: number, x1: number, z0: number, z1: number) {
  const geometry = new THREE.BoxGeometry(x1 - x0, SLAB, z1 - z0).translate((x0 + x1) / 2, -SLAB / 2, (z0 + z1) / 2);
  const position = geometry.getAttribute("position"), uv = geometry.getAttribute("uv");
  for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i) / 6, position.getZ(i) / 6);
  return geometry;
}

function zoneTitle(zone: Zone, assets: MarketAsset[], anisotropy: number) {
  const info = categoryInfo(zone.category);
  const tokens = assets.slice(zone.start, zone.start + zone.count);
  const trust = tokens.length ? Math.round(tokens.reduce((sum, t) => sum + (t.trust?.score ?? 0), 0) / tokens.length) : 0;
  const canvas = document.createElement("canvas");
  canvas.width = 2048; canvas.height = 256;
  const c = canvas.getContext("2d")!;
  c.textBaseline = "alphabetic";
  c.fillStyle = info.group === "Watch" ? SCENE.red : SCENE.goldBright; c.font = `600 34px ${MONO}`;
  c.fillText(`${info.group.toUpperCase()} SECTOR  /  ${info.short}`, 8, 52);
  c.fillStyle = SCENE.white; c.font = `600 124px ${SANS}`;
  c.fillText(info.label.toUpperCase(), 2, 176, 2040);
  c.fillStyle = SCENE.silkDim; c.font = `500 36px ${MONO}`;
  c.fillText(info.group === "Watch"
    ? `${zone.count.toLocaleString("en-US")} UNVERIFIED TOKENS   ·   EACH FAILED A TRUST CHECK   ·   ON RECORD, NOT ENDORSED`
    : `${zone.count} VERIFIED TOKENS   ·   AVERAGE TRUST ${trust}/100   ·   ${info.about.toUpperCase()}`, 8, 236, 2030);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

export function Board({ layout, assets }: { layout: WorldLayout; assets: MarketAsset[] }) {
  const { gl } = useThree();
  const anisotropy = Math.min(16, gl.capabilities.getMaxAnisotropy());
  const surfaces = useMemo(() => ({ board: boardSurface(anisotropy), traces: blockTraces(anisotropy), roughness: microRoughness() }), [anisotropy]);
  useEffect(() => () => { surfaces.board.dispose(); surfaces.traces.dispose(); surfaces.roughness.dispose(); }, [surfaces]);
  const slabs = useMemo(() => {
    const halfWidth = layout.width / 2 - WORLD_MARGIN + 2;
    const parts = [slab(-halfWidth, halfWidth, -AVENUE_HALF, AVENUE_HALF)];
    for (const zone of layout.zones) {
      const near = zone.side * AVENUE_HALF, far = zone.side * (AVENUE_HALF + zone.depth + 1.2);
      parts.push(slab(zone.slotX0 - 0.6, zone.x1 + 0.9, Math.min(near, far), Math.max(near, far)));
    }
    const merged = mergeGeometries(parts)!;
    parts.forEach((p) => p.dispose());
    return merged;
  }, [layout]);
  useEffect(() => () => slabs.dispose(), [slabs]);

  const traces = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const object = new THREE.Object3D();
    object.rotation.set(-Math.PI / 2, 0, 0);
    layout.blocks.forEach((block, i) => {
      object.position.set(block.cx, 0.003, block.cz); object.updateMatrix();
      traces.current!.setMatrixAt(i, object.matrix);
    });
    traces.current!.instanceMatrix.needsUpdate = true;
    traces.current!.computeBoundingSphere();
  }, [layout]);

  const signature = layout.zones.map((z) => `${z.category}:${z.count}`).join("|");
  const titles = useMemo(() => layout.zones.map((zone) => zoneTitle(zone, assets, anisotropy)), [signature, anisotropy]);
  useEffect(() => () => titles.forEach((t) => t.dispose()), [titles]);

  return (
    <group name="board">
      <mesh geometry={slabs} receiveShadow raycast={() => null}>
        <meshPhysicalMaterial map={surfaces.board} metalness={0.3} roughness={0.5} clearcoat={0.35} clearcoatRoughness={0.45} />
      </mesh>
      <instancedMesh ref={traces} args={[undefined, undefined, layout.blocks.length]} raycast={() => null}>
        <planeGeometry args={[BLOCK_W, BLOCK_D]} />
        <meshStandardMaterial map={surfaces.traces} transparent depthWrite={false} metalness={0.9} roughness={0.3} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
      </instancedMesh>
      {layout.zones.map((zone, i) => {
        const width = Math.min(zone.x1 - zone.x0, 13.6);
        return (
          <mesh key={zone.category} rotation-x={-Math.PI / 2} position={[zone.x0 + width / 2, 0.004, zone.side * (AVENUE_HALF - 1.25)]} raycast={() => null}>
            <planeGeometry args={[width, width / 8]} />
            <meshBasicMaterial map={titles[i] ?? null} transparent depthWrite={false} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
          </mesh>
        );
      })}
    </group>
  );
}
