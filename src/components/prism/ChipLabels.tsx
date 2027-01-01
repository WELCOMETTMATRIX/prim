import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { formatPrice, type MarketAsset } from "@/lib/market-model";
import { loadTokenLogo, peekTokenLogo } from "@/lib/token-logos";
import { fitLogo } from "@/lib/scene-quality";
import { nearestChips, type WorldLayout } from "@/lib/world-layout";
import { CHIP } from "./Chips";
import { MONO, SANS, SCENE } from "./scene-palette";

/** Opaque label cells: text is antialiased against its own plate, never cut out. */
const vertexShader = `
attribute vec4 cell;
varying vec2 vCell;
void main() {
  vCell = cell.xy + uv * cell.zw;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;
const fragmentShader = `
uniform sampler2D atlas;
varying vec2 vCell;
void main() {
  gl_FragColor = vec4(texture2D(atlas, vCell).rgb, 1.0);
  #include <colorspace_fragment>
}`;

const FAR = { cols: 32, w: 128, h: 24 };
const NEAR = { cols: 8, rows: 6, w: 512, h: 96 };
const NEAR_COUNT = NEAR.cols * NEAR.rows;
const gradeColor = (grade: string) => (grade === "U" ? SCENE.red : grade === "AAA" ? SCENE.mint : grade === "AA" ? "#9fe3c4" : grade === "A" ? SCENE.amber : SCENE.silkDim);

function cellAttribute(count: number) {
  return new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
}

/** Every chip's symbol, always present: one texture, one draw call. */
function FarLabels({ assets, layout }: { assets: MarketAsset[]; layout: WorldLayout }) {
  const { gl } = useThree();
  const mesh = useRef<THREE.InstancedMesh>(null);
  const rows = Math.ceil(Math.max(1, layout.total) / FAR.cols);
  const atlas = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = FAR.cols * FAR.w; canvas.height = rows * FAR.h;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(16, gl.capabilities.getMaxAnisotropy());
    return { canvas, texture };
  }, [gl, rows]);
  useEffect(() => () => atlas.texture.dispose(), [atlas]);
  const uniforms = useMemo(() => ({ atlas: { value: atlas.texture } }), [atlas]);
  useLayoutEffect(() => {
    const ctx = atlas.canvas.getContext("2d")!;
    ctx.fillStyle = SCENE.plate; ctx.fillRect(0, 0, atlas.canvas.width, atlas.canvas.height);
    ctx.textBaseline = "middle";
    const cells = cellAttribute(layout.total);
    const object = new THREE.Object3D();
    object.rotation.set(-Math.PI / 2, 0, 0);
    assets.forEach((asset, i) => {
      const cx = (i % FAR.cols) * FAR.w, cy = Math.floor(i / FAR.cols) * FAR.h;
      ctx.fillStyle = SCENE.silk; ctx.font = `600 15px ${SANS}`; ctx.textAlign = "left";
      ctx.fillText(asset.symbol.slice(0, 9), cx + 8, cy + FAR.h / 2 + 1, 82);
      ctx.fillStyle = gradeColor(asset.trust?.grade ?? ""); ctx.font = `600 10px ${MONO}`; ctx.textAlign = "right";
      ctx.fillText(asset.trust?.grade ?? "", cx + FAR.w - 7, cy + FAR.h / 2 + 1);
      cells.setXYZW(i, (cx + 2) / atlas.canvas.width, 1 - (cy + FAR.h - 1) / atlas.canvas.height, (FAR.w - 4) / atlas.canvas.width, (FAR.h - 2) / atlas.canvas.height);
      object.position.set(layout.positions[i * 2]!, CHIP.plateTop, layout.positions[i * 2 + 1]! + CHIP.plateZ);
      object.updateMatrix();
      mesh.current!.setMatrixAt(i, object.matrix);
    });
    mesh.current!.geometry.setAttribute("cell", cells);
    mesh.current!.instanceMatrix.needsUpdate = true;
    mesh.current!.computeBoundingSphere();
    atlas.texture.needsUpdate = true;
  }, [assets, layout, atlas]);
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, layout.total]} raycast={() => null}>
      <planeGeometry args={[CHIP.plateW, CHIP.plateD]} />
      <shaderMaterial uniforms={uniforms} vertexShader={vertexShader} fragmentShader={fragmentShader} />
    </instancedMesh>
  );
}

/** Full nameplates for the chips nearest the camera: logo, symbol, name, price, move and trust. */
function NearLabels({ assets, layout, selectedId }: { assets: MarketAsset[]; layout: WorldLayout; selectedId: string | null }) {
  const { camera, gl } = useThree();
  const mesh = useRef<THREE.InstancedMesh>(null);
  const latest = useRef(assets);
  latest.current = assets;
  const atlas = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = NEAR.cols * NEAR.w; canvas.height = NEAR.rows * NEAR.h;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(16, gl.capabilities.getMaxAnisotropy());
    return { canvas, texture };
  }, [gl]);
  const uniforms = useMemo(() => ({ atlas: { value: atlas.texture } }), [atlas]);
  const cells = useMemo(() => {
    const attribute = cellAttribute(NEAR_COUNT);
    for (let slot = 0; slot < NEAR_COUNT; slot++) {
      const cx = (slot % NEAR.cols) * NEAR.w, cy = Math.floor(slot / NEAR.cols) * NEAR.h;
      attribute.setXYZW(slot, (cx + 3) / atlas.canvas.width, 1 - (cy + NEAR.h - 3) / atlas.canvas.height, (NEAR.w - 6) / atlas.canvas.width, (NEAR.h - 6) / atlas.canvas.height);
    }
    return attribute;
  }, [atlas]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; atlas.texture.dispose(); }; }, [atlas]);
  const slots = useRef<number[]>([]);
  const state = useRef({ timer: 1, key: "unset", last: new THREE.Vector3(Infinity, 0, 0) });
  const object = useMemo(() => new THREE.Object3D(), []);

  const paint = (slot: number) => {
    const asset = latest.current[slots.current[slot] ?? -1];
    const ctx = atlas.canvas.getContext("2d");
    if (!asset || !ctx) return;
    const x = (slot % NEAR.cols) * NEAR.w, y = Math.floor(slot / NEAR.cols) * NEAR.h;
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, NEAR.w, NEAR.h); ctx.clip();
    ctx.fillStyle = SCENE.plate; ctx.fillRect(x, y, NEAR.w, NEAR.h);
    ctx.translate(x, y);
    ctx.textBaseline = "alphabetic";
    const logo = peekTokenLogo(asset.id);
    if (logo) {
      const { width, height } = fitLogo(logo.naturalWidth, logo.naturalHeight, 64);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
      ctx.drawImage(logo, 48 - width / 2, 48 - height / 2, width, height);
    } else {
      ctx.strokeStyle = SCENE.gold; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(48, 48, 30, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = SCENE.silk; ctx.font = `600 22px ${SANS}`; ctx.textAlign = "center";
      ctx.fillText(asset.symbol.slice(0, 3), 48, 56, 50);
    }
    ctx.textAlign = "left";
    ctx.fillStyle = asset.id === selectedId ? SCENE.amber : SCENE.white; ctx.font = `600 40px ${SANS}`;
    ctx.fillText(asset.symbol.slice(0, 10), 96, 50, 196);
    ctx.fillStyle = SCENE.silkDim; ctx.font = `500 19px ${SANS}`;
    ctx.fillText(asset.name.slice(0, 26), 97, 79, 196);
    ctx.textAlign = "right";
    ctx.fillStyle = SCENE.white; ctx.font = `500 25px ${MONO}`;
    ctx.fillText(formatPrice(asset.price), NEAR.w - 14, 42, 196);
    const hasChange = Number.isFinite(asset.change);
    ctx.fillStyle = !hasChange ? SCENE.silkDim : asset.change >= 0 ? SCENE.mint : SCENE.red; ctx.font = `500 20px ${MONO}`;
    ctx.fillText(hasChange ? `${asset.change >= 0 ? "+" : ""}${asset.change.toFixed(2)}%` : "n/a", NEAR.w - 78, 78);
    const grade = asset.trust?.grade ?? "";
    if (grade) {
      ctx.fillStyle = gradeColor(grade);
      ctx.beginPath(); ctx.roundRect(NEAR.w - 68, 58, 54, 26, 5); ctx.fill();
      ctx.fillStyle = SCENE.plate; ctx.font = `600 17px ${MONO}`; ctx.textAlign = "center";
      ctx.fillText(grade, NEAR.w - 41, 77);
    }
    ctx.restore();
    atlas.texture.needsUpdate = true;
  };
  const paintRef = useRef(paint);
  paintRef.current = paint;
  // Fresh quotes or a new selection repaint the visible plates in place.
  useEffect(() => { slots.current.forEach((_, slot) => paintRef.current(slot)); }, [assets, selectedId]);
  useEffect(() => { state.current.key = "unset"; state.current.last.set(Infinity, 0, 0); }, [layout]);

  useFrame((_, delta) => {
    const s = state.current;
    s.timer += Math.min(delta, 0.1);
    if (s.timer < 0.35 || !mesh.current) return;
    s.timer = 0;
    if (camera.position.distanceToSquared(s.last) < 0.2 && s.key !== "unset") return;
    s.last.copy(camera.position);
    const wanted = camera.position.y > 30 ? [] : nearestChips(layout, camera.position.x, camera.position.z, NEAR_COUNT);
    const key = wanted.join(",");
    if (key === s.key) return;
    s.key = key;
    // Keep chips that stay visible in their cells; only newcomers are painted.
    const next: number[] = new Array(NEAR_COUNT).fill(-1);
    const keep = new Set(wanted);
    const placed = new Set<number>();
    slots.current.forEach((index, slot) => { if (keep.has(index)) { next[slot] = index; placed.add(index); } });
    const fresh: number[] = [];
    for (const index of wanted) {
      if (placed.has(index)) continue;
      const slot = next.indexOf(-1);
      if (slot < 0) break;
      next[slot] = index; fresh.push(slot);
    }
    slots.current = next;
    object.rotation.set(-Math.PI / 2, 0, 0);
    next.forEach((index, slot) => {
      if (index < 0) object.position.set(0, -50, 0);
      else object.position.set(layout.positions[index * 2]!, CHIP.plateTop + 0.0015, layout.positions[index * 2 + 1]! + CHIP.plateZ);
      object.updateMatrix();
      mesh.current!.setMatrixAt(slot, object.matrix);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    for (const slot of fresh) {
      paintRef.current(slot);
      const index = next[slot]!;
      const asset = latest.current[index];
      if (!asset || peekTokenLogo(asset.id)) continue;
      void loadTokenLogo(asset.id).then((image) => { if (image && alive.current && slots.current[slot] === index) paintRef.current(slot); });
    }
  });
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, NEAR_COUNT]} frustumCulled={false} raycast={() => null}>
      <planeGeometry args={[CHIP.plateW, CHIP.plateD]}>
        <primitive object={cells} attach="attributes-cell" />
      </planeGeometry>
      <shaderMaterial uniforms={uniforms} vertexShader={vertexShader} fragmentShader={fragmentShader} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
    </instancedMesh>
  );
}

export function ChipLabels({ assets, layout, selectedId }: { assets: MarketAsset[]; layout: WorldLayout; selectedId: string | null }) {
  return <group name="chip-labels"><FarLabels assets={assets} layout={layout} /><NearLabels assets={assets} layout={layout} selectedId={selectedId} /></group>;
}
