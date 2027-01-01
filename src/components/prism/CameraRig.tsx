import { useCallback, useEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { MarketAsset } from "@/lib/market-model";
import { navigationAxes } from "@/lib/market-atlas";
import {
  advanceTourTime, clampPitch, LOOK_SENSITIVITY, smoothInput, SPRINT_SPEED, tourPose, WALK_EYE_HEIGHT, walkStep, wheelZoomFactor,
  type ExplorationMode,
} from "@/lib/market-navigation";
import { chartFocusDistance, mergeMotion, zoomFov, type TouchMotion } from "@/lib/scene-quality";
import type { WorldLayout } from "@/lib/world-layout";

/** Where the free camera rests when no token is selected. */
export type WorldView = { kind: "home" } | { kind: "core" } | { kind: "zone"; index: number };

export function CameraRig({
  assets,
  layout,
  view,
  selectedId,
  resetKey,
  mode,
  tourPlaying,
  touchKeys,
  inputLocked,
  motion,
}: {
  assets: MarketAsset[];
  layout: WorldLayout;
  view: WorldView;
  selectedId: string | null;
  resetKey: number;
  mode: ExplorationMode;
  tourPlaying: boolean;
  touchKeys: RefObject<Set<string>>;
  inputLocked: boolean;
  motion: RefObject<TouchMotion>;
}) {
  const { camera, size, invalidate, gl } = useThree();
  const keys = useRef(new Set<string>());
  const direction = useMemo(() => new THREE.Vector3(), []);
  const right = useMemo(() => new THREE.Vector3(), []);
  const move = useMemo(() => new THREE.Vector3(), []);
  const elapsed = useRef(0);
  const board = useMemo(() => ({ width: layout.width, depth: layout.depth }), [layout]);
  const yaw = useRef(0);
  const pitch = useRef(0);
  const walkVelocity = useRef({ forward: 0, strafe: 0 });
  const step = useCallback(
    (delta: number) => {
      if (inputLocked) return;
      if (motion.current.zoom && camera instanceof THREE.PerspectiveCamera) {
        camera.fov = zoomFov(camera.fov, Math.exp(motion.current.zoom * 0.14));
        camera.updateProjectionMatrix();
        motion.current.zoom = 0;
        invalidate();
      }
      if (mode === "tour") {
        if (!tourPlaying) return;
        elapsed.current = advanceTourTime(elapsed.current, delta, tourPlaying);
        camera.position.set(...tourPose(board, elapsed.current));
        camera.lookAt(0, 0, 0);
        invalidate();
        return;
      }
      const merged = new Set([...keys.current, ...(touchKeys.current ?? [])]);
      const keyboard = navigationAxes(merged);
      const axes = mergeMotion(keyboard.forward, keyboard.strafe, motion.current);
      if (motion.current.lookX || motion.current.lookY) {
        yaw.current -= motion.current.lookX * Math.min(delta, 0.05) * 1.7;
        pitch.current = clampPitch(
          pitch.current - motion.current.lookY * Math.min(delta, 0.05) * 1.7,
        );
        camera.rotation.set(pitch.current, yaw.current, 0, "YXZ");
      }
      if (mode === "walk") {
        const dt = Math.min(delta, 0.05);
        walkVelocity.current.forward = smoothInput(walkVelocity.current.forward, axes.forward, dt);
        walkVelocity.current.strafe = smoothInput(walkVelocity.current.strafe, axes.strafe, dt);
        if (!walkVelocity.current.forward && !walkVelocity.current.strafe) return;
        const speed =
          merged.has("ShiftLeft") || merged.has("ShiftRight") ? SPRINT_SPEED : undefined;
        camera.position.set(
          ...walkStep(
            [camera.position.x, camera.position.y, camera.position.z],
            yaw.current,
            walkVelocity.current.forward,
            walkVelocity.current.strafe,
            dt,
            board,
            speed,
          ),
        );
        camera.rotation.set(pitch.current, yaw.current, 0, "YXZ");
        invalidate();
        return;
      }
      if (!axes.forward && !axes.strafe) return;
      camera.getWorldDirection(direction);
      direction.normalize();
      right.crossVectors(direction, camera.up).normalize();
      move
        .set(0, 0, 0)
        .addScaledVector(direction, axes.forward)
        .addScaledVector(right, axes.strafe);
      if (move.lengthSq() > 1) move.normalize();
      move.multiplyScalar(Math.min(delta, 0.05) * Math.max(5, camera.position.y * 0.5));
      camera.position.add(move);
      invalidate();
    },
    [
      mode,
      tourPlaying,
      board,
      camera,
      invalidate,
      touchKeys,
      direction,
      right,
      move,
      inputLocked,
      motion,
    ],
  );
  const lastIntent = useRef<string | null>(null);
  useEffect(() => {
    // Only deliberate navigation resets the camera, never a resize or roster refresh.
    const intent = JSON.stringify([mode, selectedId, view, resetKey]);
    if (lastIntent.current === intent) return;
    lastIntent.current = intent;
    keys.current.clear();
    touchKeys.current?.clear();
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = 48;
      camera.updateProjectionMatrix();
    }
    walkVelocity.current = { forward: 0, strafe: 0 };
    const index = assets.findIndex((asset) => asset.id === selectedId);
    const p: [number, number, number] = index >= 0 ? [layout.positions[index * 2] ?? 0, 0, layout.positions[index * 2 + 1] ?? 0] : [0, 0, 0];
    const aspect = size.width / Math.max(1, size.height);
    const look = (position: [number, number, number], target: [number, number, number]) => {
      camera.position.set(...position);
      camera.lookAt(...target);
      const euler = new THREE.Euler().setFromQuaternion(camera.quaternion, "YXZ");
      yaw.current = euler.y;
      pitch.current = euler.x;
    };
    if (mode === "tour") {
      elapsed.current = 0;
      look(tourPose(board, 0), [0, 0, 0]);
    } else if (index >= 0) {
      // Face the token's terminal, which stands just behind its chip.
      if (mode === "walk") look([p[0], 3.8, p[2] - 1.2 + chartFocusDistance(aspect)], [p[0], 3.8, p[2] - 1.2]);
      else look([p[0], 8.6, p[2] + 9.6], [p[0], 3.5, p[2] - 1.2]);
    } else if (mode === "walk") {
      look([5, WALK_EYE_HEIGHT, 9], [0.5, 1.9, 0]);
    } else if (view.kind === "zone" && layout.zones[view.index]) {
      const zone = layout.zones[view.index]!;
      const [bx, bz] = zone.base;
      if (zone.side < 0) look([bx + 5, 6.5, bz + 10], [bx + 4.5, 0.4, bz - 8]);
      else look([bx + 5, 8.5, bz + 18], [bx + 3.5, 0.4, bz + 2]);
    } else if (view.kind === "core") {
      const back = Math.max(1, 1.45 / aspect);
      look([3.6 * back, 6, 10.5 * back], [0, 4.3, -2]);
    } else {
      const back = Math.max(1, 1.5 / aspect);
      look([15 * back, Math.min(28, 13.5 * back), 30 * back], [0, 2.2, -3]);
    }
    invalidate();
  }, [
    assets.length,
    layout,
    board,
    view,
    selectedId,
    resetKey,
    camera,
    size.width,
    size.height,
    mode,
    invalidate,
    touchKeys,
  ]);
  useEffect(() => {
    if (inputLocked) {
      keys.current.clear();
      touchKeys.current?.clear();
      walkVelocity.current = { forward: 0, strafe: 0 };
      return;
    }
    const down = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement)?.closest("input,textarea,select,.pro-workspace")) return;
      if (
        ["Equal", "Minus", "NumpadAdd", "NumpadSubtract"].includes(event.code) &&
        camera instanceof THREE.PerspectiveCamera
      ) {
        event.preventDefault();
        camera.fov = zoomFov(camera.fov, ["Equal", "NumpadAdd"].includes(event.code) ? 0.88 : 1.14);
        camera.updateProjectionMatrix();
        invalidate();
      }
      if (["KeyW", "KeyA", "KeyS", "KeyD"].includes(event.code)) event.preventDefault();
      if (["KeyW", "KeyA", "KeyS", "KeyD", "ShiftLeft", "ShiftRight"].includes(event.code)) {
        keys.current.add(event.code);
        invalidate();
      }
    };
    const up = (event: KeyboardEvent) => {
      keys.current.delete(event.code);
    };
    const clear = () => {
      keys.current.clear();
      touchKeys.current?.clear();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
    };
  }, [invalidate, touchKeys, inputLocked, camera]);
  useEffect(() => {
    if (mode === "tour" || inputLocked) return;
    const canvas = gl.domElement;
    const pointers = new Map<number, { x: number; y: number }>();
    let x = 0,
      y = 0,
      pinch = 0;
    const ray = new THREE.Raycaster();
    const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const anchor = new THREE.Vector3();
    const zoom = (factor: number, px: number, py: number) => {
      if (mode !== "orbit") {
        if (camera instanceof THREE.PerspectiveCamera) {
          camera.fov = zoomFov(camera.fov, factor);
          camera.updateProjectionMatrix();
          invalidate();
        }
        return;
      }
      const rect = canvas.getBoundingClientRect();
      ray.setFromCamera(
        new THREE.Vector2(
          ((px - rect.left) / rect.width) * 2 - 1,
          1 - ((py - rect.top) / rect.height) * 2,
        ),
        camera,
      );
      if (!ray.ray.intersectPlane(ground, anchor)) return;
      const next = camera.position.clone().sub(anchor).multiplyScalar(factor).add(anchor);
      if (next.y < 0.8 || next.y > 500) return;
      camera.position.copy(next);
      invalidate();
    };
    const down = (event: PointerEvent) => {
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      x = event.clientX;
      y = event.clientY;
      pinch = 0;
      canvas.setPointerCapture(event.pointerId);
    };
    const drag = (event: PointerEvent) => {
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        if (!a || !b) return;
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0)
          zoom(
            Math.max(0.85, Math.min(1.15, pinch / Math.max(1, distance))),
            (a.x + b.x) / 2,
            (a.y + b.y) / 2,
          );
        pinch = distance;
        return;
      }
      yaw.current -= (event.clientX - x) * LOOK_SENSITIVITY;
      pitch.current = clampPitch(pitch.current - (event.clientY - y) * LOOK_SENSITIVITY);
      x = event.clientX;
      y = event.clientY;
      camera.rotation.set(pitch.current, yaw.current, 0, "YXZ");
      invalidate();
    };
    const up = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      pinch = 0;
      const remaining = [...pointers.values()][0];
      if (remaining) {
        x = remaining.x;
        y = remaining.y;
      }
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      zoom(wheelZoomFactor(event.deltaY, event.deltaMode), event.clientX, event.clientY);
    };
    canvas.addEventListener("wheel", wheel, { passive: false });
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", drag);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    return () => {
      canvas.removeEventListener("wheel", wheel);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", drag);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
    };
  }, [mode, camera, gl, invalidate, inputLocked]);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const debug = {
      state: () => ({
        mode,
        position: camera.position.toArray(),
        rotation: camera.rotation.toArray(),
        elapsed: elapsed.current,
        tourPlaying,
      }),
      sim: (seconds: number) => {
        for (let t = 0; t < Math.min(10, seconds); t += 0.05) step(0.05);
      },
      key: (code: string, held: boolean) => {
        if (held) keys.current.add(code);
        else keys.current.delete(code);
      },
    };
    const host = window as unknown as { __prismCamera?: typeof debug };
    host.__prismCamera = debug;
    return () => {
      delete host.__prismCamera;
    };
  }, [mode, tourPlaying, camera, step]);
  useFrame((_, delta) => step(delta));
  return null;
}

