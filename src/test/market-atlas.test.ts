import { describe, expect, it } from "vitest";
import { findToken, navigationAxes, searchTokens } from "@/lib/market-atlas";
import { toAsset } from "@/lib/token-catalog";

const assets = Array.from({ length: 1201 }, (_, i) => toAsset({ id: `token-${i}`, name: `Token ${i}`, symbol: `T${i}`, rank: i + 1, category: "alt", price: 1, volume24h: 1e6, marketCap: 1e8, change24h: 2, change7d: -3, change30d: null, change1y: null, updatedAt: "", trust: { score: 60, grade: "A", checks: [] } }));
describe("token search and movement keys", () => {
  it("maps player keys to forward and screen-right movement without stuck opposing inputs", () => {
    expect(navigationAxes(new Set(["KeyW", "KeyD"]))).toEqual({ forward: 1, strafe: 1 });
    expect(navigationAxes(new Set(["KeyS", "KeyA"]))).toEqual({ forward: -1, strafe: -1 });
    expect(navigationAxes(new Set(["KeyW", "KeyS", "KeyD", "KeyA"]))).toEqual({ forward: 0, strafe: 0 });
  });
  it("finds distant tokens by provider identity and rejects ambiguous tickers", () => {
    expect(findToken(assets, "token-1200")?.id).toBe("token-1200");
    const first = assets[0];
    if (!first) throw new Error("Missing fixture");
    const duplicates = [first, { ...first, id: "other", name: "Other" }];
    expect(findToken(duplicates, first.symbol)).toBeUndefined();
    expect(findToken(duplicates, "other")?.id).toBe("other");
  });
  it("finds distant and shared-symbol tokens with ranked, selectable search results", () => {
    expect(searchTokens(assets, "token-1200")?.[0]?.id).toBe("token-1200");
    const first = assets[0];
    if (!first) throw new Error("Missing fixture");
    const duplicates = [first, { ...first, id: "other", name: "Other" }];
    expect(searchTokens(duplicates, first.symbol)).toHaveLength(2);
    expect(searchTokens(duplicates, "other")?.[0]?.id).toBe("other");
  });
});
