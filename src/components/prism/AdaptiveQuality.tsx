import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { nextQuality, QUALITY_PROFILES, type QualityLevel } from "@/lib/scene-quality";

export function AdaptiveQuality({
  level,
  automatic,
  onChange,
}: {
  level: QualityLevel;
  automatic: boolean;
  onChange: (level: QualityLevel) => void;
}) {
  const { gl, scene, camera, setDpr } = useThree();
  const sample = useRef({ milliseconds: 0, frames: 0, held: 0, warmup: 0 });
  useEffect(() => {
    setDpr(QUALITY_PROFILES[level].dpr);
    const host = gl.domElement.closest("main");
    host?.setAttribute("data-quality-level", level);
    host?.setAttribute("data-quality-mode", automatic ? "auto" : "manual");
    sample.current.milliseconds = 0;
    sample.current.frames = 0;
    sample.current.held = 0;
  }, [level, automatic, gl, setDpr]);
  useFrame((_, delta) => {
    if (document.hidden || !automatic || !scene.environment) return;
    const a = sample.current;
    // The first frames include catalog assembly, environment capture and shader compilation.
    a.warmup += delta;
    if (a.warmup < 4 || delta > 1) return;
    a.held += delta;
    a.milliseconds += delta * 1000;
    a.frames++;
    if (a.milliseconds < 3000) return;
    const next = nextQuality(level, a.milliseconds / a.frames, a.held);
    a.milliseconds = 0;
    a.frames = 0;
    if (next !== level) onChange(next);
    if (import.meta.env.DEV)
      Object.assign(window, {
        __prismQuality: {
          level,
          automatic,
          dpr: gl.getPixelRatio(),
          camera: camera.position.toArray(),
        },
      });
  });
  return null;
}
