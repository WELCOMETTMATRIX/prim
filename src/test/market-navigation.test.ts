import { describe, expect, it } from "vitest";
import { advanceTourTime, clampPitch, smoothInput, SPRINT_SPEED, tourPose, WALK_EYE_HEIGHT, walkStep, wheelZoomFactor } from "@/lib/market-navigation";
const board = { width: 40, depth: 30 };
describe("all exploration modes", () => {
  it("scales zoom by wheel magnitude and normalizes line-based scroll", () => {
    expect(wheelZoomFactor(1)).toBeCloseTo(Math.exp(0.0015), 10);
    expect(wheelZoomFactor(16)).toBe(wheelZoomFactor(1, 1));
    expect(wheelZoomFactor(5000)).toBeCloseTo(Math.exp(0.18), 10);
    expect(wheelZoomFactor(-120) * wheelZoomFactor(120)).toBeCloseTo(1, 10);
  });
  it("walks forward along the camera's heading and right along screen right", () => {
    const forward = walkStep([0, 9, 0], 0, 1, 0, .05, board);
    expect(forward[0]).toBe(0);
    expect(forward[1]).toBe(WALK_EYE_HEIGHT);
    expect(forward[2]).toBeCloseTo(-.18, 10);
    expect(walkStep([0, 9, 0], Math.PI / 2, 1, 0, .05, board)[0]).toBeCloseTo(-.18);
    expect(walkStep([0, 9, 0], 0, 0, 1, .05, board)[0]).toBeCloseTo(.18);
  });
  it("keeps diagonal speed consistent and walking within the board", () => {
    const p = walkStep([0, 0, 0], 0, 1, 1, .05, board);
    expect(Math.hypot(p[0], p[2])).toBeCloseTo(.18);
    const edge = walkStep([999, 0, 999], 0, 0, 0, .05, board);
    expect(edge[0]).toBe(board.width / 2 + 4);
    expect(edge[2]).toBe(board.depth / 2 + 4);
  });
  it("keeps first-person look within comfortable vertical limits", () => {
    expect(clampPitch(10)).toBe(1.25); expect(clampPitch(-10)).toBe(-1.25);
  });
  it("moves the tour around the full network and stays fixed at a paused time", () => {
    expect(tourPose(board, 3)).not.toEqual(tourPose(board, 0));
    expect(advanceTourTime(3, .05, false)).toBe(3);
    expect(advanceTourTime(3, .05, true)).toBe(3.05);
    expect(tourPose(board, 0).every(Number.isFinite)).toBe(true);
  });
  it("starts at a ground-level eye height and sprints faster than walking", () => {
    expect(WALK_EYE_HEIGHT).toBe(2.1);
    const walked = walkStep([0, 0, 0], 0, 1, 0, .05, board);
    const sprinted = walkStep([0, 0, 0], 0, 1, 0, .05, board, SPRINT_SPEED);
    expect(Math.abs(sprinted[2])).toBeGreaterThan(Math.abs(walked[2]));
  });
  it("accelerates smoothly and settles fully after input is released", () => {
    const accelerated = smoothInput(0, 1, .05);
    expect(accelerated).toBeGreaterThan(0);
    expect(accelerated).toBeLessThan(1);
    expect(smoothInput(.001, 0, .05)).toBe(0);
  });
});
