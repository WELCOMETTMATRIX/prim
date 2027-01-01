export type BoardSize = { width: number; depth: number };
export type ExplorationMode = "orbit" | "walk" | "tour";
export const WALK_EYE_HEIGHT = 2.1;
export const WALK_SPEED = 3.6;
export const SPRINT_SPEED = 6.4;
export const WALK_RESPONSE = 14;
export const LOOK_SENSITIVITY = 0.004;
export function clampPitch(pitch: number) { return Math.max(-1.25, Math.min(1.25, pitch)); }
export function walkStep(position: [number, number, number], yaw: number, forward: number, strafe: number, delta: number, board: BoardSize, speed = WALK_SPEED): [number, number, number] {
  const magnitude = Math.max(1, Math.hypot(forward, strafe));
  const step = speed * Math.max(0, Math.min(delta, 0.05)) / magnitude;
  const { width, depth } = board;
  return [
    Math.max(-width / 2 - 4, Math.min(width / 2 + 4, position[0] + (Math.cos(yaw) * strafe - Math.sin(yaw) * forward) * step)),
    WALK_EYE_HEIGHT,
    Math.max(-depth / 2 - 4, Math.min(depth / 2 + 4, position[2] + (-Math.sin(yaw) * strafe - Math.cos(yaw) * forward) * step)),
  ];
}
export function smoothInput(current: number, target: number, delta: number) {
  const blend = 1 - Math.exp(-WALK_RESPONSE * Math.max(0, Math.min(delta, 0.05)));
  const next = current + (target - current) * blend;
  return target === 0 && Math.abs(next) < 0.002 ? 0 : next;
}

export function advanceTourTime(elapsed: number, delta: number, playing: boolean) {
  return playing ? elapsed + Math.max(0, Math.min(delta, 0.05)) : elapsed;
}
export function tourPose(board: BoardSize, elapsed: number): [number, number, number] {
  const { width, depth } = board;
  const angle = elapsed * 0.12;
  // Stay under the hall ceiling and inside the haze, however large the board grows.
  return [Math.sin(angle) * Math.min(95, width / 2 + 12), Math.min(26, Math.max(16, Math.max(width, depth) * 0.42)), Math.cos(angle) * Math.min(95, depth / 2 + 12)];
}

/** Delta-scaled zoom is gentle for a wheel and a high-frequency trackpad alike. */
export function wheelZoomFactor(delta: number, mode = 0) {
  const pixels = delta * (mode === 1 ? 16 : mode === 2 ? 100 : 1);
  return Math.exp(Math.max(-120, Math.min(120, pixels)) * 0.0015);
}
