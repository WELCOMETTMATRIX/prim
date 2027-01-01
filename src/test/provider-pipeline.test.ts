import { NETWORKS } from "@/lib/intel/networks";
import { CHAINS } from "@/lib/rpc.server";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); vi.useRealTimers(); });

describe("Keyless provider pipeline", () => {
  it("keeps concurrent registry requests independent, with a bounded wider-market fan-out", async () => {
    let active = 0, peak = 0;
    const fetcher = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      active++; peak = Math.max(peak, active);
      await Promise.resolve();
      active--;
      if (url.includes("/tags")) throw new Error("Tags offline");
      if (url.includes("coinlore")) return Response.json({ data: [] });
      return Response.json([{ id: "btc-bitcoin", name: "Bitcoin", symbol: "BTC", rank: 1,
        first_data_at: "2010-01-01", last_updated: new Date().toISOString(),
        quotes: { USD: { price: 100, volume_24h: 1e7, market_cap: 1e9, percent_change_24h: 1, percent_change_7d: 1 } } }]);
    });
    vi.stubGlobal("fetch", fetcher);
    const { loadRegistry } = await import("@/lib/registry.server");
    const results = await Promise.all([loadRegistry(), loadRegistry()]);
    // Each request owns a quote fetch, even if the other is still loading.
    expect(fetcher.mock.calls.filter(([url]) => String(url).includes("coinpaprika.com/v1/tickers"))).toHaveLength(2);
    expect(results.map(r => r.tokens[0]?.id)).toEqual(["btc-bitcoin", "btc-bitcoin"]);
    expect(peak).toBeLessThanOrEqual(12); // six outbound slots per request
    expect(results[0]?.tokens[0]?.verified).toBe(true);
  });

  it("loads screened unverified secondary records when the primary source fails on a cold start", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      if (String(input).includes("coinpaprika")) return new Response("", { status: 429 });
      return Response.json({ data: [{ nameid: "secondary", name: "Secondary", symbol: "SEC", rank: 1,
        price_usd: "2", market_cap_usd: "100000000", volume24: 1000000, percent_change_24h: "1", percent_change_7d: "1" }] });
    }));
    const { loadRegistry } = await import("@/lib/registry.server");
    const registry = await loadRegistry();
    expect(registry.tokens).toHaveLength(1);
    expect(registry.tokens[0]).toMatchObject({ id: "lore-secondary", verified: false, category: "watch", trust: { grade: "U" } });
    expect(registry.warning).toContain("Primary quotes unavailable");
    expect(registry.screening.verified).toBe(0);
  });

  it("keeps recent screened readings during an outage without inventing freshness, then expires them", async () => {
    vi.useFakeTimers();
    const now = new Date("2027-01-01T10:00:00Z"); vi.setSystemTime(now);
    let online = true;
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      if (String(input).includes("coinlore")) return Response.json({ data: [] });
      if (!online || String(input).includes("/tags")) throw new Error("Offline");
      return Response.json([{ id: "btc-bitcoin", name: "Bitcoin", symbol: "BTC", rank: 1,
        first_data_at: "2010-01-01", last_updated: now.toISOString(),
        quotes: { USD: { price: 100, volume_24h: 1e7, market_cap: 1e9, percent_change_24h: 1, percent_change_7d: 1 } } }]);
    }));
    const { loadRegistry } = await import("@/lib/registry.server");
    const fresh = await loadRegistry(); online = false;
    vi.setSystemTime(now.getTime() + 31_000);
    const fallback = await loadRegistry();
    expect(fallback.stale).toBe(true);
    expect(fallback.fetchedAt).toBe(fresh.fetchedAt);
    expect(fallback.tokens).toEqual(fresh.tokens);
    expect(fallback.warning).toContain("Retrying automatically");
    vi.setSystemTime(now.getTime() + 16 * 60_000);
    await expect(loadRegistry()).rejects.toThrow("Market sources are temporarily unavailable");
    online = true;
    expect((await loadRegistry()).stale).not.toBe(true);
  });

  it("bounds slow secondary work below the browser deadline and keeps primary tokens", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).includes("coinlore")) return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("deadline")), { once: true });
      });
      if (String(input).includes("/tags")) return Response.json([]);
      return Response.json([{ id: "btc-bitcoin", name: "Bitcoin", symbol: "BTC", rank: 1,
        first_data_at: "2010-01-01", last_updated: new Date().toISOString(),
        quotes: { USD: { price: 100, volume_24h: 1e7, market_cap: 1e9, percent_change_24h: 1, percent_change_7d: 1 } } }]);
    }));
    // Use a shorter real deadline while asserting the requested production budget.
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    const spy = vi.spyOn(AbortSignal, "timeout").mockImplementation(ms => timeout(ms === 8000 ? 25 : ms));
    try {
      const { loadRegistry } = await import("@/lib/registry.server");
      expect((await loadRegistry()).tokens[0]?.verified).toBe(true);
      expect(spy).toHaveBeenCalledWith(8000);
      expect((fetch as ReturnType<typeof vi.fn>).mock.calls.filter(([url]) => String(url).includes("coinlore"))).toHaveLength(4);
    } finally { spy.mockRestore(); }
  });

  it("does not share in-flight node requests and reports real node results", async () => {
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      await Promise.resolve();
      if (String(input).includes("/blocks/tip/height")) return new Response("100");
      if (String(input).includes("/block-height/0")) return new Response("000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f");
      const chain = CHAINS.find(c => c.endpoints.includes(String(input)));
      const calls = JSON.parse(String(init?.body)) as { id: number; method: string }[];
      return Response.json(calls.map(call => ({ id: call.id, result: call.method === "getSlot" ? 100 : call.method === "getGenesisHash" ? "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d" : call.method === "eth_chainId" ? `0x${NETWORKS.find(n => n.id === chain?.id)?.chainId?.toString(16)}` : "0x64" })));
    });
    vi.stubGlobal("fetch", fetcher);
    const { networkStatus } = await import("@/lib/rpc.server");
    const results = await Promise.all([networkStatus(), networkStatus()]);
    expect(fetcher).toHaveBeenCalledTimes(20);
    for (const result of results) {
      expect(result.online).toBe(9);
      expect(result.nodes.every(node => node.blockHeight === 100)).toBe(true);
    }
  });
});
