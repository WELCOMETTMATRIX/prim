import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer } from "@react-three/drei";
import { Bloom, EffectComposer, N8AO, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import type { NewsFeed } from "@/lib/engine-data";
import type { MarketAsset } from "@/lib/market-model";
import type { ExplorationMode } from "@/lib/market-navigation";
import { parseQuality, QUALITY_PROFILES, type QualityLevel, type TouchMotion } from "@/lib/scene-quality";
import type { SwarmSim } from "@/lib/swarm-sim";
import type { Screening } from "@/lib/token-catalog";
import type { WorldLayout } from "@/lib/world-layout";
import { AdaptiveQuality } from "./AdaptiveQuality";
import { Board } from "./Board";
import { CEILING_Y, Hall } from "./Hall";
import { CameraRig, type WorldView } from "./CameraRig";
import { ChipLabels } from "./ChipLabels";
import { Chips } from "./Chips";
import { SceneDiagnostics } from "./SceneDiagnostics";
import { SCENE } from "./scene-palette";
import type { NetworkFeed } from "./screens";
import { Swarm } from "./Swarm";
import { WorldChart } from "./WorldTerminal";

/** One key light whose shadow follows the camera, so nearby chips and spiders are always grounded. */
function StudioLight({ quality }: { quality: QualityLevel }) {
  const ref = useRef<THREE.DirectionalLight>(null);
  const last = useRef(new THREE.Vector3(Infinity, Infinity, Infinity));
  const { camera } = useThree();
  const forward = useRef(new THREE.Vector3());
  useFrame(() => {
    if (!ref.current || camera.position.distanceToSquared(last.current) < 4) return;
    last.current.copy(camera.position);
    // Centre the shadow where the camera is looking on the board, not under the camera.
    camera.getWorldDirection(forward.current);
    const reach = forward.current.y < -0.05 ? Math.min(40, camera.position.y / -forward.current.y) : 20;
    const x = camera.position.x + forward.current.x * reach, z = camera.position.z + forward.current.z * reach;
    ref.current.position.set(x + 14, 32, z + 10);
    ref.current.target.position.set(x, 0, z);
    ref.current.target.updateMatrixWorld();
  });
  const size = QUALITY_PROFILES[quality].shadows * 2;
  return (
    <directionalLight ref={ref} position={[14, 32, 10]} intensity={3.4} color="#f1f4ff" castShadow
      shadow-mapSize={[size, size]} shadow-normalBias={0.03} shadow-bias={-0.0004}
      shadow-camera-left={-26} shadow-camera-right={26} shadow-camera-top={26} shadow-camera-bottom={-26}
      shadow-camera-near={1} shadow-camera-far={80} />
  );
}

/** The camera stays inside the hall: never through the floor, never above the ceiling lights. */
function FloorGuard() {
  useFrame(({ camera }) => { camera.position.y = Math.max(0.7, Math.min(CEILING_Y - 4, camera.position.y)); });
  return null;
}

function ReadySignal({ onReady }: { onReady: () => void }) {
  const signalled = useRef(false);
  const frames = useRef(0);
  const { scene, gl, camera } = useThree();
  useEffect(() => {
    if (import.meta.env.DEV) Object.assign(window, { __three: { gl, scene, camera } });
  }, [gl, scene, camera]);
  useFrame(() => {
    if (!scene.environment || signalled.current || ++frames.current < 3) return;
    signalled.current = true;
    onReady();
  });
  return null;
}

export type MarketSceneProps = {
  assets: MarketAsset[]; layout: WorldLayout; sim: SwarmSim; view: WorldView;
  selectedId: string | null; selectedSpider: number | null; onSelect: (id: string) => void; onSpider: (index: number) => void;
  onClose: () => void; onReady: () => void; onCore: () => void;
  paused: boolean; resetKey: number; mode: ExplorationMode; tourPlaying: boolean; inputLocked: boolean;
  touchKeys: RefObject<Set<string>>; motion: RefObject<TouchMotion>;
  network: RefObject<NetworkFeed | undefined>; news: RefObject<NewsFeed | undefined>;
  screening: RefObject<Screening | null>; message: RefObject<string>;
  statsOutput: RefObject<HTMLOutputElement | null> | null; qualityOverride: string | undefined;
};

export default function MarketScene(props: MarketSceneProps) {
  const { assets, layout, sim, selectedId, paused } = props;
  const [adaptiveLevel, setAdaptiveLevel] = useState<QualityLevel>("high");
  const [hidden, setHidden] = useState(false);
  const quality = parseQuality(props.qualityOverride) ?? adaptiveLevel;
  const profile = QUALITY_PROFILES[quality];
  const onQuality = useCallback((level: QualityLevel) => setAdaptiveLevel(level), []);
  useEffect(() => {
    if (window.matchMedia("(any-pointer: coarse)").matches) setAdaptiveLevel("balanced");
    const update = () => setHidden(document.hidden);
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  const latestAssets = useRef(assets);
  latestAssets.current = assets;
  const flashes = useRef<number[]>([]);
  const selectedIndex = assets.findIndex((asset) => asset.id === selectedId);
  const selected = selectedIndex >= 0 ? assets[selectedIndex] : undefined;
  const selectedAt: [number, number] = [layout.positions[selectedIndex * 2] ?? 0, layout.positions[selectedIndex * 2 + 1] ?? 0];

  return (
    <Canvas
      shadows
      frameloop={hidden ? "never" : "always"}
      dpr={profile.dpr}
      camera={{ position: [15, 13.5, 30], fov: 48, near: 0.2, far: 620 }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      onCreated={({ gl }) => { gl.shadowMap.type = THREE.PCFShadowMap; }}
      fallback={<div className="scene-fallback">This device cannot draw the 3D engine. Try a browser with WebGL enabled.</div>}
    >
      <color attach="background" args={[SCENE.room]} />
      <fog attach="fog" args={[SCENE.room, 60, 250]} />
      <AdaptiveQuality level={quality} automatic={!parseQuality(props.qualityOverride)} onChange={onQuality} />
      <StudioLight quality={quality} />
      <Environment resolution={256} environmentIntensity={0.9}>
        <color attach="background" args={["#0a0e13"]} />
        <Lightformer intensity={3.2} position={[0, 20, 10]} rotation-x={Math.PI / 2} scale={[60, 14, 1]} color="#eaf1fb" />
        <Lightformer intensity={2.2} position={[-30, 8, 0]} rotation-y={Math.PI / 2} scale={[40, 5, 1]} color="#f1dcc0" />
        <Lightformer intensity={2.0} position={[30, 8, 0]} rotation-y={-Math.PI / 2} scale={[40, 5, 1]} color="#b8d7f0" />
        <Lightformer intensity={1.2} position={[0, 6, -30]} scale={[50, 4, 1]} color="#9fc4d8" />
      </Environment>

      <Hall layout={layout} />
      <Board layout={layout} assets={assets} />
      <Chips assets={assets} layout={layout} onSelect={props.onSelect} paused={paused} flashes={flashes} />
      <ChipLabels assets={assets} layout={layout} selectedId={selectedId} />
      <Swarm sim={sim} layout={layout} assets={latestAssets} flashes={flashes}
        network={props.network} news={props.news} screening={props.screening} message={props.message} onFocus={props.onCore}
        selectedSpider={props.selectedSpider} onSpider={props.onSpider} />

      {selected && (
        <>
          <mesh position={[selectedAt[0], 0.006, selectedAt[1]]} rotation-x={-Math.PI / 2} raycast={() => null}>
            <ringGeometry args={[0.84, 0.87, 64]} />
            <meshBasicMaterial color={SCENE.amber} toneMapped={false} depthWrite={false} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-3} />
          </mesh>
          <WorldChart key={selected.id} asset={selected} at={selectedAt} onClose={props.onClose} />
        </>
      )}

      <CameraRig assets={assets} layout={layout} view={props.view} selectedId={selectedId} resetKey={props.resetKey} mode={props.mode}
        tourPlaying={props.tourPlaying} touchKeys={props.touchKeys} inputLocked={props.inputLocked} motion={props.motion} />
      {props.statsOutput && <SceneDiagnostics output={props.statsOutput} />}
      <FloorGuard />
      <ReadySignal onReady={props.onReady} />
      <EffectComposer multisampling={profile.samples}>
        {quality === "ultra" || quality === "high" ? <N8AO aoRadius={0.4} intensity={1.6} distanceFalloff={1} halfRes /> : <></>}
        <Bloom luminanceThreshold={1.15} intensity={0.28} mipmapBlur />
        <Vignette offset={0.28} darkness={0.3} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>
    </Canvas>
  );
}
