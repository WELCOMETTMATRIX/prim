import { describe, expect, it } from "vitest";
import { CATEGORIES, type CategoryId } from "@/lib/trust";
import {
  buildWorldLayout,
  dockPoint,
  chipPosition,
  nearestChips,
  onChip,
  orderByCategory,
  pointAlong,
  spiderRoute,
  CHIP_D,
  CHIP_W,
  SECTOR_BAYS,
  type Point,
} from "@/lib/world-layout";
import { SpiderState, SwarmSim, allocateSpiders } from "@/lib/swarm-sim";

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
  watch: 90,
};
const categories = CATEGORIES.flatMap((c) => Array.from({ length: counts[c.id] }, () => c.id));
const layout = buildWorldLayout(categories);

describe("Board plan", () => {
  it("gives every token its own chip inside its category zone", () => {
    const seen = new Set<string>();
    for (let i = 0; i < layout.total; i++) {
      const [x, z] = chipPosition(layout, i);
      seen.add(`${x.toFixed(3)},${z.toFixed(3)}`);
      const zone = layout.zones[layout.zoneOf[i]!]!;
      expect(zone.category).toBe(categories[i]);
      expect(x).toBeGreaterThan(zone.x0);
      expect(x).toBeLessThan(zone.x1);
      expect(Math.sign(z)).toBe(zone.side);
    }
    expect(seen.size).toBe(layout.total);
  });
  it("keeps meme, stable and alt tokens in separate zones", () => {
    expect(layout.zones.map((z) => z.category).sort()).toEqual(CATEGORIES.map((c) => c.id).sort());
    const mixed = orderByCategory([
      { category: "meme" as const, n: 1 },
      { category: "layer1" as const, n: 2 },
      { category: "meme" as const, n: 3 },
    ]);
    expect(mixed.map((m) => m.n)).toEqual([2, 1, 3]);
    expect(() => buildWorldLayout(["meme", "defi", "meme"])).toThrow();
  });
  it("places one base beside each category and cables it to the core", () => {
    expect(layout.cables).toHaveLength(layout.zones.length);
    for (const zone of layout.zones) {
      expect(zone.base[0]).toBeLessThan(zone.x0);
      expect(onChip(layout, zone.base[0], zone.base[1], 1)).toBe(false);
      const cable = layout.cables[zone.index]!;
      expect(Math.hypot(...cable.points[0]!)).toBeLessThan(6);
      expect(cable.points.at(-1)![0]).toBeCloseTo(zone.base[0]);
    }
  });
  it("never routes a spider across a chip", () => {
    const out: Point = [0, 0];
    let crossings = 0;
    for (let i = 0; i < layout.total; i += 3)
      for (const lateral of [-1, -0.3, 0.4, 1]) {
        const zone = layout.zones[layout.zoneOf[i]!]!;
        const route = spiderRoute(layout, i, [zone.corridorX, zone.side * 9.2], lateral);
        for (let s = 0; s < 80; s += 0.11) {
          pointAlong(route, s, out);
          if (onChip(layout, out[0], out[1], 0.04)) crossings++;
        }
        const port = route.at(-1)!;
        const [x, z] = chipPosition(layout, i);
        expect(Math.abs(port[0] - x)).toBeLessThan(CHIP_W / 2);
        expect(Math.abs(port[1] - z)).toBeLessThan(CHIP_D / 2 + 0.3);
      }
    expect(crossings).toBe(0);
  });
  it("fits a watchlist of thousands of chips, with clear walking routes and parking bays", () => {
    const big = buildWorldLayout([
      ...Array.from({ length: 120 }, () => "defi" as const),
      ...Array.from({ length: 2300 }, () => "watch" as const),
    ]);
    const zone = big.zones.find((entry) => entry.category === "watch")!;
    expect(zone.count).toBe(2300);
    expect(zone.depth).toBeLessThan(110);
    const out: Point = [0, 0];
    let crossings = 0;
    for (let i = 120; i < big.total; i += 37) {
      const route = spiderRoute(big, i, dockPoint(zone, i % SECTOR_BAYS), 0.6);
      for (let s = 0; s < 220; s += 0.13) {
        pointAlong(route, s, out);
        if (onChip(big, out[0], out[1], 0.04)) crossings++;
      }
    }
    for (let slot = 0; slot < SECTOR_BAYS; slot++) {
      const [x, z] = dockPoint(zone, slot);
      if (onChip(big, x, z, 0.2) || Math.abs(z) > big.depth / 2) crossings++;
    }
    expect(crossings).toBe(0);
    expect(allocateSpiders(big, SECTOR_BAYS * 2).every((n) => n >= 4 && n <= SECTOR_BAYS)).toBe(
      true,
    );
  });
  it("gives every bay to exactly one worker, with clear floor to the nearest neighbour", () => {
    for (const zone of layout.zones) {
      const bays = Array.from({ length: SECTOR_BAYS }, (_, slot) => dockPoint(zone, slot));
      for (let a = 0; a < bays.length; a++)
        for (let b = a + 1; b < bays.length; b++) {
          const gap = Math.hypot(bays[a]![0] - bays[b]![0], bays[a]![1] - bays[b]![1]);
          expect(gap).toBeGreaterThan(0.75);
        }
    }
  });
  it("allocates a full crew to all 11 sectors, one worker per bay", () => {
    const counts = allocateSpiders(layout, SECTOR_BAYS * 11);
    expect(layout.zones).toHaveLength(11);
    expect(counts).toHaveLength(11);
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(SECTOR_BAYS * 11);
    expect(counts.every((count) => count === SECTOR_BAYS)).toBe(true);
  });
  it("steps and moves the full crew simulation", () => {
    const sim = new SwarmSim(layout, allocateSpiders(layout, SECTOR_BAYS * 11));
    sim.step(0.05);
    const startingX = sim.x[0]!;
    for (let i = 0; i < 40; i++) sim.step(0.05);
    expect(sim.count).toBe(SECTOR_BAYS * 11);
    expect(sim.totals().patrolling).toBe(SECTOR_BAYS * 11);
    expect(sim.x[0]).not.toBe(startingX);
    expect(sim.time).toBeCloseTo(2.05);
  });
  it("rejects a budget that exceeds the configured sector capacity", () => {
    expect(() => allocateSpiders(layout, 6000)).toThrow(/sector capacity/);
    expect(() => allocateSpiders(layout, Number.NaN)).toThrow(/non-negative integer/);
  });
  it("finds the nearest chips to any point", () => {
    const [x, z] = chipPosition(layout, 500);
    expect(nearestChips(layout, x, z, 4)[0]).toBe(500);
    expect(nearestChips(layout, 0, 0, 30)).toHaveLength(30);
  });
});

describe("Swarm pipeline", () => {
  const prices = Float64Array.from({ length: layout.total }, (_, i) => 1 + i);
  const changes = new Float32Array(layout.total);
  const run = (sim: SwarmSim, seconds: number, check?: () => void) => {
    for (let t = 0; t < seconds; t += 0.05) {
      sim.step(0.05);
      check?.();
    }
  };

  it("dispatches no spider until the work order arrives over the cable", () => {
    const sim = new SwarmSim(layout, allocateSpiders(layout, 300));
    run(sim, 2);
    expect(sim.totals().busy).toBe(0);
    sim.ingestMarket(prices, changes);
    sim.step(0.05);
    expect(sim.totals().busy).toBe(0);
    expect(sim.packets.length).toBe(layout.zones.length);
    run(sim, 12);
    expect(sim.totals().busy).toBeGreaterThan(100);
  });
  it("moves workers through empty sectors on patrol and honors pause", () => {
    const patrolLayout = buildWorldLayout(["meme"]);
    const sim = new SwarmSim(patrolLayout, allocateSpiders(patrolLayout, 44));
    const startX = sim.x[0]!;
    sim.step(1, true);
    expect(sim.time).toBe(0);
    run(sim, 8);
    expect(sim.totals().patrolling).toBeGreaterThan(0);
    expect(sim.x[0]).not.toBe(startX);
  });
  it("bounds resumed steps after a long interruption", () => {
    const interruptionLayout = buildWorldLayout(["layer1"]);
    const sim = new SwarmSim(interruptionLayout, allocateSpiders(interruptionLayout, 11));
    sim.step(60, true);
    expect(sim.time).toBe(0);
    sim.step(60);
    expect(sim.time).toBe(0.05);
    sim.step(0.05);
    expect(sim.time).toBeCloseTo(0.1);
  });
  it("prevents duplicate assignments from repeated work orders", () => {
    const oneToken = buildWorldLayout(["layer1"]);
    const sim = new SwarmSim(oneToken, allocateSpiders(oneToken, 44));
    sim.ingestMarket([2], [0.1]);
    sim.ingestMarket([2], [0.1]);
    let maximumAssigned = 0;
    run(sim, 40, () => {
      const assigned = [...sim.target].filter(
        (token, spider) =>
          token === 0 &&
          sim.state[spider] !== SpiderState.Idle &&
          sim.state[spider] !== SpiderState.Patrolling,
      ).length;
      maximumAssigned = Math.max(maximumAssigned, assigned);
    });
    expect(maximumAssigned).toBe(1);
  });
  it("transitions a worker through all work states before returning to patrol", () => {
    const oneToken = buildWorldLayout(["layer1"]);
    const sim = new SwarmSim(oneToken, allocateSpiders(oneToken, 44));
    sim.ingestMarket([2], [0.1]);
    const states = new Set<number>();
    run(sim, 40, () => sim.state.forEach((state) => states.add(state)));
    expect(states).toEqual(
      new Set([
        SpiderState.Idle,
        SpiderState.Outbound,
        SpiderState.Collecting,
        SpiderState.Returning,
        SpiderState.Unloading,
        SpiderState.Patrolling,
      ]),
    );
  });
  it("does not deliver a result when the quote disappears before collection", () => {
    const oneToken = buildWorldLayout(["layer1"]);
    const sim = new SwarmSim(oneToken, allocateSpiders(oneToken, 4));
    sim.ingestMarket([2], [0.1]);
    run(sim, 3);
    sim.ingestMarket([NaN], [NaN]);
    run(sim, 80);
    expect(sim.totals().failed).toBeGreaterThan(0);
    expect(sim.totals().delivered).toBe(0);
    expect(sim.bases.flatMap((base) => base.readings)).toHaveLength(0);
  });
  it("keeps every walking spider off the chips and inside the board", () => {
    const sim = new SwarmSim(layout, allocateSpiders(layout, 300));
    sim.ingestMarket(prices, changes);
    let onChips = 0,
      outside = 0;
    run(sim, 120, () => {
      for (let s = 0; s < sim.count; s++) {
        if (onChip(layout, sim.x[s]!, sim.z[s]!, 0.02)) onChips++;
        if (Math.abs(sim.x[s]!) > layout.width / 2 || Math.abs(sim.z[s]!) > layout.depth / 2)
          outside++;
      }
    });
    expect(onChips).toBe(0);
    expect(outside).toBe(0);
  });
  it("samples every chip and keeps patrolling unchanged real quotes", () => {
    const sim = new SwarmSim(layout, allocateSpiders(layout, 300));
    sim.ingestMarket(prices, changes);
    run(sim, 400);
    const totals = sim.totals();
    expect(totals.delivered).toBeGreaterThan(layout.total);
    expect(totals.processed).toBeGreaterThan(layout.total);
    expect(totals.busy).toBeGreaterThan(0);
    expect(new Set(sim.sampled).size).toBe(layout.total);
    // Unchanged quotes are re-read, not invented or treated as price movements.
    sim.ingestMarket(prices, changes);
    run(sim, 30);
    expect(sim.totals().delivered).toBeGreaterThan(totals.delivered);
  });
  it("shares only real samples between nearby same-zone peers", () => {
    const peerLayout = buildWorldLayout(Array.from({ length: 16 }, () => "meme" as const));
    const workers = peerLayout.zones.map((zone) => (zone.category === "meme" ? 8 : 0));
    const sim = new SwarmSim(peerLayout, workers);
    run(sim, 10);
    expect(sim.exchanges).toBe(0);
    sim.ingestMarket(prices, changes);
    let links = 0;
    run(sim, 120, () => {
      for (const link of sim.peerLinks) {
        links++;
        expect(sim.zone[link.from]).toBe(sim.zone[link.to]);
        expect(link.price).toBe(prices[link.token]);
      }
      expect(sim.peerLinks.length).toBeLessThanOrEqual(sim.count);
    });
    expect(links).toBeGreaterThan(0);
    expect(sim.exchanges).toBeGreaterThan(0);
  });
  it("carries the real quote of the chip it visited", () => {
    const sim = new SwarmSim(layout, allocateSpiders(layout, 300));
    sim.ingestMarket(prices, changes);
    run(sim, 60);
    const readings = sim.bases.flatMap((b) => b.readings);
    expect(readings.length).toBeGreaterThan(10);
    for (const r of readings) expect(r.price).toBe(prices[r.token]);
    expect([...sim.state].some((s) => s === SpiderState.Returning)).toBe(true);
  });
});
