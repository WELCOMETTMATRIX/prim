import { afterEach, describe, expect, it, vi } from "vitest";
import { buildRegistry } from "@/lib/registry.server";
const mocks = vi.hoisted(() => ({ identity: vi.fn(), registry: vi.fn() }));
vi.mock("@/lib/engine-api.server", () => ({ identity: mocks.identity }));
vi.mock("@/lib/registry.server", async (original) => ({ ...await original<typeof import("@/lib/registry.server")>(), loadRegistry: mocks.registry }));
import { tokenDetail } from "@/lib/token-detail.server";
afterEach(() => vi.resetAllMocks());
describe("Token detail outage recovery", () => {
  it("keeps a screened record when metadata fails without inventing contracts or freshness", async () => {
    const now = Date.now();
    const registry = buildRegistry([{ id: "btc-bitcoin", name: "Bitcoin", symbol: "BTC", rank: 1,
      first_data_at: "2010-01-01", last_updated: new Date(now).toISOString(),
      quotes: { USD: { price: 100, volume_24h: 1e7, market_cap: 1e9, percent_change_24h: 1, percent_change_7d: 1 } } }], new Map(), now);
    mocks.identity.mockRejectedValue(new Error("Provider unavailable"));
    mocks.registry.mockResolvedValue({ ...registry, stale: true });
    const detail = await tokenDetail("btc-bitcoin");
    expect(detail.verified).toBe(true);
    expect(detail.trust).toEqual(registry.tokens[0]?.trust);
    expect(detail.contracts).toEqual([]);
    expect(detail.links).toEqual([]);
    expect(detail.fetchedAt).toBe(registry.fetchedAt);
    expect(detail.stale).toBe(true);
    expect(detail.warning).toContain("metadata unavailable");
  });
  it("does not invent a record if neither metadata nor the screened registry supplies it", async () => {
    mocks.identity.mockRejectedValue(new Error("Offline"));
    mocks.registry.mockRejectedValue(new Error("Offline"));
    await expect(tokenDetail("missing-token")).rejects.toThrow("temporarily unavailable");
  });
});
