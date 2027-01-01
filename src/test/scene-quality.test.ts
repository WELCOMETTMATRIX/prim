import { describe, it, expect } from "vitest";
import {
  retainChipDetail,
  effectiveChartStyle,
  stickVector,
  mergeMotion,
  chartFocusDistance,
  chipActivity,
  nextQuality,
  parseQuality,
  QUALITY_PROFILES,
  advanceActivity,
  fitLogo,
  zoomFov,
} from "@/lib/scene-quality";
import { worldSearchSchema } from "@/lib/world-search-state";
describe("professional world controls and presentation", () => {
  it("keeps chip detail stable while moving around the visibility boundary", () => {
    expect(retainChipDetail(24, 24, true)).toBe(true);
    expect(retainChipDetail(24, 24, false)).toBe(false);
    expect(retainChipDetail(28, 24, true)).toBe(false);
    expect(retainChipDetail(20, 24, false)).toBe(true);
  });
  it("never locks exploration when a professional chart has no selected token", () => {
    expect(effectiveChartStyle("pro", false)).toBe("world");
    expect(effectiveChartStyle("pro", true)).toBe("pro");
    expect(effectiveChartStyle(undefined, true)).toBe("world");
  });
  it("normalizes joystick movement and resets within its deadzone", () => {
    expect(stickVector(0, 0)).toEqual({ x: 0, y: 0 });
    expect(stickVector(44, 0)).toEqual({ x: 1, y: 0 });
    const v = stickVector(90, -90);
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(1);
    expect(v.y).toBeLessThan(0);
  });
  it("combines keyboard and touch without faster diagonal movement", () => {
    const v = mergeMotion(1, 0, { forward: 0, strafe: 1, lookX: 0, lookY: 0 });
    expect(Math.hypot(v.forward, v.strafe)).toBeCloseTo(1);
    expect(mergeMotion(1, 0, { forward: -1, strafe: 0, lookX: 0, lookY: 0 }).forward).toBe(0);
  });
  it("fits the full chart in portrait and landscape views", () => {
    for (const aspect of [0.4, 1, 1.8]) {
      const distance = chartFocusDistance(aspect);
      const height = 2 * distance * Math.tan((48 * Math.PI) / 360);
      expect(height).toBeGreaterThanOrEqual(6.2 - 1e-10);
      expect(height * aspect).toBeGreaterThanOrEqual(9.6 - 1e-10);
    }
  });
  it("keeps chip activity positive and animating across the entire registry", () => {
    for (const index of [0, 64, 12000]) {
      expect(chipActivity(0, index)).toBeGreaterThan(0);
      expect(chipActivity(1, index)).not.toBe(chipActivity(0, index));
    }
  });
  it("reduces quality one step only after sustained slow frames", () => {
    expect(nextQuality("ultra", 32, 7)).toBe("ultra");
    expect(nextQuality("ultra", 32, 8)).toBe("high");
    expect(nextQuality("performance", 90, 30)).toBe("performance");
  });
  it("raises quality only after sustained spare capacity", () => {
    expect(nextQuality("balanced", 15, 23)).toBe("balanced");
    expect(nextQuality("balanced", 15, 24)).toBe("high");
    expect(nextQuality("high", 20, 60)).toBe("high");
    expect(nextQuality("ultra", 15, 60)).toBe("ultra");
  });
  it("supports four bounded quality levels with automatic fallback", () => {
    expect(parseQuality("ULTRA")).toBe("ultra");
    expect(parseQuality("unknown")).toBeNull();
    expect(parseQuality()).toBeNull();
    for (const profile of Object.values(QUALITY_PROFILES)) {
      expect(profile.dpr).toBeLessThanOrEqual(2);
      expect(profile.dpr).toBeGreaterThanOrEqual(1);
    }
  });
  it("pauses chip activity without losing its animation phase", () => {
    expect(advanceActivity(2, 0.05, true)).toBe(2);
    expect(advanceActivity(2, 0.05, false)).toBe(2.05);
    expect(advanceActivity(2, 1, false)).toBe(2.05);
  });
  it("preserves wide and tall official logo proportions", () => {
    expect(fitLogo(200, 100, 96)).toEqual({ width: 96, height: 48 });
    expect(fitLogo(100, 200, 96)).toEqual({ width: 48, height: 96 });
  });
  it("accepts diagnostics links with numeric and boolean URL values", () => {
    expect(worldSearchSchema.parse({ stats: 1 }).stats).toBe("1");
    expect(worldSearchSchema.parse({ stats: true }).stats).toBe("true");
    expect(worldSearchSchema.parse({ stats: "" }).stats).toBe("");
  });
  it("zooms both ways without clipping the camera view", () => {
    expect(zoomFov(48, 0.88)).toBeLessThan(48);
    expect(zoomFov(48, 1.14)).toBeGreaterThan(48);
    expect(zoomFov(28, 0.1)).toBe(28);
    expect(zoomFov(72, 10)).toBe(72);
  });
});

describe('Bounded token identity pages', () => {
  it('keeps label memory bounded rather than allocating every registry page', async () => {
    const { badgePageIndices } = await import('@/lib/scene-quality');
    expect(badgePageIndices([0,256,512,768,1024,1280])).toEqual([0,1,2,3]);
  });
  it('always retains the selected token page even outside the nearest pages', async () => {
    const { badgePageIndices } = await import('@/lib/scene-quality');
    expect(badgePageIndices([0,256,512,768,1024], 12800)).toEqual([0,1,2,50]);
  });
});
