import { describe, expect, it } from "vitest";
import { CATEGORIES, type CategoryId } from "@/lib/trust";
import {
  buildWorldLayout,
  dockPoint,
  onChip,
  pointAlong,
  SECTOR_BAYS,
  spiderRoute,
  type Point,
} from "@/lib/world-layout";
import { allocateSpiders, SpiderState, SwarmSim } from "@/lib/swarm-sim";

const counts: Record<CategoryId, number> = {
  layer1: 147,
  infra: 126,
  defi: 182,
  ai: 68,
  gaming: 100,
  rwa: 60,
  exchange: 24,
  alt: 205,
  meme: 99,
  stable: 72,
  watch: 3575,
};
const categories = CATEGORIES.flatMap((c) => Array.from({ length: counts[c.id] }, () => c.id));
const layout = buildWorldLayout(categories);

const run = (sim: SwarmSim, seconds: number, check?: () => void) => {
  for (let t = 0; t < seconds; t += 0.05) {
    sim.step(0.05);
    check?.();
  }
};

describe("Swarm coverage", () => {
  it("keeps every sector staffed and inside its own parking bays", () => {
    const allocation = allocateSpiders(layout, SECTOR_BAYS * 11);
    expect(allocation).toHaveLength(11);
    expect(allocation.reduce((sum, count) => sum + count, 0)).toBe(SECTOR_BAYS * 11);
    expect(allocation.every((count) => count >= 24 && count <= SECTOR_BAYS)).toBe(true);
  });

  it("gives a token-heavy sector its share before empty sectors take the rest", () => {
    const board = buildWorldLayout([
      ...Array.from({ length: 120 }, () => "defi" as const),
      ...Array.from({ length: 2300 }, () => "watch" as const),
    ]);
    const allocation = allocateSpiders(board, 300);
    const watch = board.zones.find((zone) => zone.category === "watch")!;
    const empty = board.zones.find((zone) => zone.count === 0)!;
    expect(allocation.reduce((sum, count) => sum + count, 0)).toBe(300);
    expect(allocation[watch.index]).toBeGreaterThan(allocation[empty.index]!);
    expect(allocation.every((count) => count >= 24 && count <= SECTOR_BAYS)).toBe(true);
  });

  it("routes cross-sector trips along the avenue lanes without crossing chips, the core or the board edge", () => {
    const board = buildWorldLayout([
      ...Array.from({ length: 120 }, () => "defi" as const),
      ...Array.from({ length: 700 }, () => "watch" as const),
    ]);
    const out: Point = [0, 0];
    let crossings = 0,
      coreHits = 0,
      outside = 0;
    const watch = board.zones.find((zone) => zone.category === "watch")!;
    for (let i = watch.start; i < board.total; i += 29) {
      for (const origin of board.zones) {
        const route = spiderRoute(
          board,
          i,
          dockPoint(origin, i % SECTOR_BAYS),
          ((i + origin.index) % 5) / 2 - 1,
          origin.index,
        );
        expect(route.length).toBeLessThanOrEqual(10);
        for (let s = 0; s < 320; s += 0.13) {
          pointAlong(route, s, out);
          if (onChip(board, out[0], out[1], 0.04)) crossings++;
          if (Math.hypot(out[0], out[1]) < 3.4) coreHits++;
          if (Math.abs(out[0]) > board.width / 2 || Math.abs(out[1]) > board.depth / 2) outside++;
        }
      }
    }
    expect(crossings).toBe(0);
    expect(coreHits).toBe(0);
    expect(outside).toBe(0);
  });

  it("lets spiders from one sector collect chips that belong to another", () => {
    const board = buildWorldLayout([
      ...Array.from({ length: 40 }, () => "layer1" as const),
      ...Array.from({ length: 40 }, () => "meme" as const),
    ]);
    const sim = new SwarmSim(board, allocateSpiders(board, SECTOR_BAYS * 2));
    const prices = Float64Array.from({ length: board.total }, (_, i) => 1 + i);
    sim.ingestMarket(prices, new Float32Array(board.total));
    let borrowed = 0;
    run(sim, 240, () => {
      for (let s = 0; s < sim.count; s++) {
        if (sim.state[s] === SpiderState.Idle || sim.state[s] === SpiderState.Patrolling) continue;
        const token = sim.target[s]!;
        if (token >= 0 && board.zoneOf[token] !== sim.zone[s]) borrowed++;
      }
    });
    expect(borrowed).toBeGreaterThan(0);
    const distantReading = sim.bases.some((base, zone) =>
      base.readings.some((reading) => board.zoneOf[reading.token] !== zone),
    );
    expect(distantReading).toBe(true);
    expect(new Set(sim.sampled).size).toBe(board.total);
  });

  it("keeps every walker moving at browser frame timing instead of jamming in crowds", () => {
    const sim = new SwarmSim(layout, allocateSpiders(layout, SECTOR_BAYS * 11));
    const prices = Float64Array.from({ length: layout.total }, (_, i) => 1 + i);
    sim.ingestMarket(prices, new Float32Array(layout.total));
    const dt = 1 / 60;
    const windowFrames = 60;
    const walking = (state: number) =>
      state === SpiderState.Outbound ||
      state === SpiderState.Returning ||
      state === SpiderState.Patrolling;
    const travel = new Float32Array(sim.count);
    const windowStartState = new Uint8Array(sim.count);
    const stalledWindows = new Uint16Array(sim.count);
    let maxStall = 0;
    for (let frame = 0; frame < 60 * 90; frame++) {
      const prevX = Float32Array.from(sim.x),
        prevZ = Float32Array.from(sim.z);
      sim.step(dt);
      for (let s = 0; s < sim.count; s++)
        travel[s]! += Math.hypot(sim.x[s]! - prevX[s]!, sim.z[s]! - prevZ[s]!);
      if (frame % windowFrames !== windowFrames - 1) continue;
      for (let s = 0; s < sim.count; s++) {
        const state = sim.state[s]!;
        const walkedAllWindow = state === windowStartState[s] && walking(state);
        stalledWindows[s] = walkedAllWindow && travel[s]! < 0.5 ? stalledWindows[s]! + 1 : 0;
        if (stalledWindows[s]! > maxStall) maxStall = stalledWindows[s]!;
        windowStartState[s] = state;
        travel[s] = 0;
      }
    }
    // A crowd may hold a walker for a single second; gridlock would hold it for many.
    expect(maxStall).toBeLessThan(2);
    expect(sim.totals().delivered).toBeGreaterThan(100);
    expect(sim.totals().coveredSectors).toBeGreaterThan(5);
  }, 120_000);

  it("covers every chip of a watchlist-dominated board, keeping walkers off chips and inside the board", () => {
    const sim = new SwarmSim(layout, allocateSpiders(layout, SECTOR_BAYS * 11));
    const prices = Float64Array.from({ length: layout.total }, (_, i) => 1 + i);
    sim.ingestMarket(prices, new Float32Array(layout.total));
    let onChips = 0,
      outside = 0;
    const seen = new Uint8Array(layout.total);
    let covered = 0;
    for (let t = 0; t < 1200 && covered < layout.total; t += 0.05) {
      sim.step(0.05);
      for (const token of sim.sampled)
        if (!seen[token]) {
          seen[token] = 1;
          covered++;
        }
      sim.sampled.length = 0;
      for (let s = 0; s < sim.count; s += 5) {
        if (onChip(layout, sim.x[s]!, sim.z[s]!, 0.02)) onChips++;
        if (Math.abs(sim.x[s]!) > layout.width / 2 || Math.abs(sim.z[s]!) > layout.depth / 2)
          outside++;
      }
    }
    expect(onChips).toBe(0);
    expect(outside).toBe(0);
    expect(sim.totals().coveredSectors).toBe(11);
    expect(covered).toBe(layout.total);
  }, 300_000);
});
