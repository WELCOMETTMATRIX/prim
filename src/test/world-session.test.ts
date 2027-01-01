import { describe, expect, it } from "vitest";
import type { CatalogAsset } from "@/lib/token-catalog";
import { WorldSession } from "@/lib/world-session";

function asset(price: number): CatalogAsset {
  return {
    id: "token-1",
    symbol: "TST",
    name: "Test token",
    sector: "Layer 1",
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
    category: "layer1",
    trust: { score: 0, grade: "U", checks: [] },
    verified: false,
    watchReason: null,
  };
}

describe("Persistent world session", () => {
  it("keeps the simulation and spider positions across quote refreshes and empty feeds", () => {
    const session = new WorldSession();
    const original = [asset(1)];
    const initial = session.update(original, 32)!;
    initial.sim.x[0] = 123;

    expect(session.update(original, 32)).toBe(initial);
    const refreshed = session.update([asset(2)], 32)!;
    expect(refreshed.sim).toBe(initial.sim);
    expect(refreshed.layout).toBe(initial.layout);
    expect(refreshed.sim.x[0]).toBe(123);
    expect(session.update([], 32)).toBe(initial);
  });
});
