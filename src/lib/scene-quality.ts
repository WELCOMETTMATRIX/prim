export type TouchMotion = {
  forward: number;
  strafe: number;
  lookX: number;
  lookY: number;
  zoom?: number;
};
export function stickVector(x: number, y: number, radius = 44) {
  const magnitude = Math.hypot(x, y);
  if (magnitude < radius * 0.08) return { x: 0, y: 0 };
  const scale = Math.max(radius, magnitude);
  return { x: x / scale, y: y / scale };
}
export function mergeMotion(forward: number, strafe: number, touch: TouchMotion) {
  const f = Math.max(-1, Math.min(1, forward + touch.forward));
  const s = Math.max(-1, Math.min(1, strafe + touch.strafe));
  const length = Math.max(1, Math.hypot(f, s));
  return { forward: f / length, strafe: s / length };
}
export function chartFocusDistance(aspect: number, fov = 48) {
  const height = Math.max(6.2, 9.6 / Math.max(0.25, aspect));
  return height / (2 * Math.tan((fov * Math.PI) / 360));
}
export function chipActivity(time: number, index: number) {
  return 0.35 + 0.25 * (Math.sin(time * 1.7 + index * 0.61) * 0.5 + 0.5);
}

export const QUALITY_LEVELS = ["performance", "balanced", "high", "ultra"] as const;
export type QualityLevel = (typeof QUALITY_LEVELS)[number];
export const QUALITY_PROFILES = {
  performance: { dpr: 1, detailDistance: 12, contacts: 8, shadows: 512, samples: 2 },
  balanced: { dpr: 1, detailDistance: 18, contacts: 12, shadows: 512, samples: 2 },
  high: { dpr: 1.5, detailDistance: 24, contacts: 16, shadows: 1024, samples: 4 },
  ultra: { dpr: 2, detailDistance: 28, contacts: 24, shadows: 2048, samples: 4 },
} as const;

export function parseQuality(value?: string): QualityLevel | null {
  return QUALITY_LEVELS.find((level) => level === value?.toLowerCase()) ?? null;
}

/** Hold a tier through transient shader/network spikes; promote only after sustained headroom. */
export function nextQuality(
  level: QualityLevel,
  meanMs: number,
  heldSeconds: number,
): QualityLevel {
  const index = QUALITY_LEVELS.indexOf(level);
  if (!Number.isFinite(meanMs) || heldSeconds < 8) return level;
  if (meanMs > 25) return QUALITY_LEVELS[Math.max(0, index - 1)] ?? level;
  if (meanMs < 16.5 && heldSeconds >= 24) return QUALITY_LEVELS[Math.min(3, index + 1)] ?? level;
  return level;
}

export function advanceActivity(time: number, delta: number, paused: boolean) {
  return paused ? time : time + Math.max(0, Math.min(delta, 0.05));
}

/** Fit identity artwork without stretching or clipping transparent edges. */
export function fitLogo(width: number, height: number, box: number) {
  const scale = box / Math.max(1, width, height);
  return { width: width * scale, height: height * scale };
}

export function zoomFov(fov: number, factor: number) {
  return Math.max(28, Math.min(72, fov * factor));
}

/** An absent or stale selected token must never leave exploration locked. */
export function effectiveChartStyle(
  requested: string | undefined,
  hasSelectedToken: boolean,
): "world" | "pro" {
  return requested === "pro" && hasSelectedToken ? "pro" : "world";
}

/** Keep fine details steady across the distance boundary instead of flashing between levels. */
export function retainChipDetail(distance: number, threshold: number, wasDetailed: boolean) {
  return distance < threshold * (wasDetailed ? 1.15 : 0.85);
}

/** Four reusable label pages bound startup GPU memory; selected identity always stays resident. */
export function badgePageIndices(indices: number[], selectedIndex = -1, pageSize = 256, capacity = 4) {
  const pages = selectedIndex >= 0 ? [Math.floor(selectedIndex / pageSize)] : [];
  for (const index of indices) {
    const page = Math.floor(index / pageSize);
    if (index >= 0 && !pages.includes(page)) pages.push(page);
    if (pages.length >= capacity) break;
  }
  return pages.slice(0, Math.max(0, capacity)).sort((a,b) => a-b);
}
