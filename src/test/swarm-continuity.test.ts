import { describe, expect, it } from "vitest";
import type { CatalogAsset } from "@/lib/token-catalog";
import { resumeSwarm, saveSwarmCheckpoint } from "@/lib/swarm-checkpoint";
import { allocateSpiders, SwarmSim } from "@/lib/swarm-sim";
import type { CategoryId } from "@/lib/trust";
import { WorldSession } from "@/lib/world-session";
import { buildWorldLayout, SECTOR_BAYS } from "@/lib/world-layout";

function asset(id: string, category: CategoryId, price = 1): CatalogAsset {
  return {
    id,
    symbol: id.toUpperCase(),
    name: `${id} token`,
    sector: category,
    price,
    change: 0,
    marketCap: 0,
    volume: 0,
    priceSeries: [],
    volumeSeries: [],
    volatilitySeries: [],
    rank: 1,
    source: "CoinPaprika",
    performance: { day: 0, week: 0, month: 0, year: 0 },
    category,
    trust: { score: 0, grade: "U", checks: [] },
    verified: false,
    watchReason: null,
  };
}

const run = (sim: SwarmSim, seconds: number) => {
  for (let t = 0; t < seconds; t += 0.05) sim.step(0.05);
};

const trips = (sim: SwarmSim) => sim.trips.reduce((sum, count) => sum + count, 0);

describe("Swarm continuity", () => {
  it("carries the crew over when a changed screened list rebuilds the board", () => {
    const session = new WorldSession();
    const world = session.update(
      [asset("a", "layer1", 2), asset("b", "meme", 3)],
      SECTOR_BAYS * 2,
    )!;
    world.sim.ingestMarket(
      world.assets.map((entry) => entry.price),
      world.assets.map((entry) => entry.change),
    );
    run(world.sim, 40);
    const before = world.sim.totals();
    expect(before.delivered).toBeGreaterThan(0);

    const rebuilt = session.update(
      [asset("a", "layer1", 5), asset("b", "meme", 3), asset("c", "layer1", 7)],
      SECTOR_BAYS * 2,
    )!;
    expect(rebuilt.sim).not.toBe(world.sim);
    const after = rebuilt.sim.totals();
    expect(after.delivered).toBeGreaterThanOrEqual(before.delivered);
    expect(after.uptime).toBeGreaterThanOrEqual(before.uptime);
    expect(rebuilt.sim.core.processed).toBe(world.sim.core.processed);
    expect(trips(rebuilt.sim)).toBe(trips(world.sim));

    rebuilt.sim.ingestMarket(
      rebuilt.assets.map((entry) => entry.price),
      rebuilt.assets.map((entry) => entry.change),
    );
    run(rebuilt.sim, 40);
    expect(rebuilt.sim.totals().delivered).toBeGreaterThan(before.delivered);
  });

  it("resumes a saved snapshot on the same board without losing records or positions", () => {
    const layout = buildWorldLayout([
      ...Array.from({ length: 8 }, () => "layer1" as const),
      ...Array.from({ length: 6 }, () => "meme" as const),
    ]);
    const allocation = allocateSpiders(layout, SECTOR_BAYS * 2);
    const sim = new SwarmSim(layout, allocation);
    const prices = Float64Array.from({ length: layout.total }, (_, i) => 1 + i);
    sim.ingestMarket(prices, new Float32Array(layout.total));
    run(sim, 40);
    const before = sim.totals();
    expect(trips(sim)).toBeGreaterThan(0);

    // The snapshot has to survive being written to storage and read back.
    const snapshot = JSON.parse(JSON.stringify(sim.snapshot()));
    const resumed = new SwarmSim(layout, allocation);
    resumed.restore(snapshot, (old) => old, true);

    expect(resumed.totals().delivered).toBe(before.delivered);
    expect(resumed.totals().uptime).toBeCloseTo(before.uptime, 4);
    expect(resumed.core.sent).toBe(sim.core.sent);
    expect(trips(resumed)).toBe(trips(sim));
    expect(resumed.exchanges).toBe(sim.exchanges);
    for (let s = 0; s < sim.count; s++) {
      expect(resumed.trips[s]).toBe(sim.trips[s]);
      expect(resumed.x[s]).toBeCloseTo(snapshot.spiders[s].x, 4);
      expect(resumed.z[s]).toBeCloseTo(snapshot.spiders[s].z, 4);
    }

    resumed.ingestMarket(prices, new Float32Array(layout.total));
    run(resumed, 40);
    expect(resumed.totals().delivered).toBeGreaterThan(before.delivered);
  });

  it("resumes the saved swarm in a fresh session after a reload", () => {
    window.localStorage.clear();
    const session = new WorldSession();
    const feed = [asset("a", "layer1", 2), asset("b", "meme", 3)];
    const world = session.update(feed, SECTOR_BAYS * 2)!;
    world.sim.ingestMarket(
      world.assets.map((entry) => entry.price),
      world.assets.map((entry) => entry.change),
    );
    run(world.sim, 40);
    const before = world.sim.totals();
    expect(before.delivered).toBeGreaterThan(0);
    expect(saveSwarmCheckpoint(world)).toBe(true);

    const next = new WorldSession().update(
      [asset("a", "layer1", 2), asset("b", "meme", 3)],
      SECTOR_BAYS * 2,
    )!;
    next.sim.ingestMarket(
      next.assets.map((entry) => entry.price),
      next.assets.map((entry) => entry.change),
    );
    const { resumed } = resumeSwarm(next);
    expect(resumed).toBe(true);
    expect(next.sim.totals().delivered).toBeGreaterThanOrEqual(before.delivered);
    expect(next.sim.totals().uptime).toBeGreaterThanOrEqual(before.uptime);
    expect(trips(next.sim)).toBe(trips(world.sim));

    run(next.sim, 40);
    expect(next.sim.totals().delivered).toBeGreaterThan(before.delivered);
  });
});
