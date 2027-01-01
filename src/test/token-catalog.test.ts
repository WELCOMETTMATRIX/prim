import { describe, expect, it, vi } from "vitest";
import { historySeries, loadCatalogFeed, toAsset, type RegistryRow } from "@/lib/token-catalog";
import { formatPrice } from "@/lib/market-model";
import { tokenLogoUrl } from "@/lib/token-logos";

const row = (id: string, category: string, rank: number, extra: Partial<RegistryRow> = {}): RegistryRow => ({ id, name: id, symbol: id.toUpperCase(), rank, category, price: 2, volume24h: 1e6, marketCap: 1e8, change24h: 1, change7d: null, change30d: null, change1y: null, updatedAt: "2026-12-31T00:00:00Z", trust: { score: 70, grade: "AA", checks: [] }, ...extra });
describe("Verified token catalog", () => {
  it("loads only the screened registry and groups it by category, ranked inside each", async () => {
    const fetcher = vi.fn(async (_url: string) => Response.json({ data: [row("pepe", "meme", 1), row("btc", "layer1", 2), row("doge", "meme", 3), row("eth", "layer1", 4)], screening: { scanned: 9, listed: 4, excluded: { "low-liquidity": 5 } } }));
    vi.stubGlobal("fetch", fetcher);
    try {
      const feed = await loadCatalogFeed();
      expect(fetcher.mock.calls[0]?.[0]).toBe("/api/public/v1/market?limit=6000&include=watch&compact=1");
      expect(feed.assets.map((a) => a.id)).toEqual(["btc", "eth", "pepe", "doge"]);
      expect(feed.assets.map((a) => a.sector)).toEqual(["Layer 1 Networks", "Layer 1 Networks", "Meme Tokens", "Meme Tokens"]);
      expect(feed.screening?.excluded).toEqual({ "low-liquidity": 5 });
    } finally { vi.unstubAllGlobals(); }
  });
  it("surfaces provider fallback warnings alongside screened records", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: [row("btc", "layer1", 1)], warning: "Live quotes unavailable; showing screened readings." })));
    try { expect((await loadCatalogFeed()).warning).toContain("Live quotes unavailable"); } finally { vi.unstubAllGlobals(); }
  });
  it("fails loudly instead of showing unscreened tokens when the registry is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 502 })));
    try { await expect(loadCatalogFeed()).rejects.toThrow("Market provider unavailable"); } finally { vi.unstubAllGlobals(); }
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: [] })));
    try { await expect(loadCatalogFeed()).rejects.toThrow("No verified tokens"); } finally { vi.unstubAllGlobals(); }
  });
  it("keeps each token's trust score and never invents missing figures", () => {
    const asset = toAsset(row("x", "not-a-category", 5, { change7d: null }));
    expect(asset.trust.grade).toBe("AA");
    expect(asset.category).toBe("alt");
    expect(Number.isNaN(asset.performance.week)).toBe(true);
    expect(asset.priceSeries).toEqual([]);
  });
  it("uses only reported historical prices and computes absolute sample returns", () => {
    expect(historySeries([{ price: 100, volume_24h: 20 }, { price: -4 }, { price: 125 }])).toEqual({ price: [100, 125], volume: [20], volatility: [25] });
    expect(() => historySeries(null)).toThrow();
  });
  it("preserves small-token price precision", () => { expect(formatPrice(0.00001234)).toBe("$0.00001234"); });
  it("loads logos by unique provider identity rather than an ambiguous ticker", () => {
    expect(tokenLogoUrl("btc-bitcoin")).toBe("/api/public/token-logo/btc-bitcoin");
  });
});
