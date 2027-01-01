import { afterEach, describe, expect, it, vi } from "vitest";
import { historyCoverage, historyRefreshMs, loadProfessionalHistory, matchGeckoCoin, parseBinanceKlines, parseGeckoOhlc, parseGeckoVolumes, parsePaprikaLine, parsePaprikaOhlc } from "@/lib/market-history";

afterEach(() => vi.unstubAllGlobals());
describe("verified professional history", () => {
  it("sorts and deduplicates genuine exchange candles and keeps quote volume", () => {
    const row = (time: number, close = "12") => [time, "10", "15", "8", close, "3", 0, "40"];
    expect(parseBinanceKlines([row(2000000), row(1000000), row(2000000, "13")])).toEqual([
      { time: 1000, open: 10, high: 15, low: 8, close: 12, volume: 40 },
      { time: 2000, open: 10, high: 15, low: 8, close: 13, volume: 40 },
    ]);
  });
  it("rejects invalid OHLC envelopes and absent volume without manufacturing zero", () => {
    expect(parseBinanceKlines([[1000000, 10, 9, 8, 12, 0, 0, 20]])).toEqual([]);
    expect(parseGeckoOhlc([[1000000, 10, 15, 11, 12]])).toEqual([]);
    expect(parseBinanceKlines([[1000000, 10, 15, 8, 12, 0, 0, null]])[0]).not.toHaveProperty("volume");
    expect(parseGeckoVolumes({ total_volumes: [[1000000, null]] })).toEqual([]);
  });
  it("preserves sampled lines as lines and validates chronological data", () => {
    expect(parsePaprikaLine([{ timestamp: "2026-01-02", price: 2, volume_24h: null }, { timestamp: "2026-01-01", price: 1 }, { timestamp: "invalid", price: 8 }]).map((point) => point.value)).toEqual([1, 2]);
  });
  it("validates real current-day OHLC without manufacturing missing candles", () => {
    expect(parsePaprikaOhlc([{ time_open: "2026-12-16T00:00:00Z", open: 10, high: 15, low: 8, close: 12, volume: 40 }])).toEqual([
      { time: Date.parse("2026-12-16T00:00:00Z") / 1000, open: 10, high: 15, low: 8, close: 12, volume: 40 },
    ]);
    expect(parsePaprikaOhlc([{ time_open: "2026-12-16T00:00:00Z", open: 10, high: 9, low: 8, close: 12 }])).toEqual([]);
  });
  it("never matches a provider coin by symbol alone", () => {
    const asset = { id: "abc-real", symbol: "ABC", name: "Real Token" };
    expect(matchGeckoCoin(asset, [{ id: "fake", symbol: "abc", name: "Other Token" }])).toBeUndefined();
    expect(matchGeckoCoin(asset, [{ id: "real", symbol: "abc", name: "Real Token" }])).toBe("real");
  });
  it("falls back to available sampled data but marks ALL as partial", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("api.coinpaprika.com") && url.includes("interval=1h")) return new Response(JSON.stringify([{ timestamp: "2026-12-15", price: 3, volume_24h: 4 }]));
      return new Response("{}", { status: 402 });
    }));
    const history = await loadProfessionalHistory({ id: "unique-token", name: "Unique", symbol: "UNIQ" }, "ALL");
    expect(history.kind).toBe("line");
    expect(history.candles).toEqual([]);
    expect(history.complete).toBe(false);
    expect(history.note).toContain("latest day");
    expect(historyCoverage(history)).toContain("1 SAMPLES");
  });
  it("does not let a stalled exchange hide another provider's usable history", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("binance")) return new Promise<Response>(() => {});
      if (url.includes("coinpaprika")) return new Response(JSON.stringify([{ timestamp: "2026-12-15", price: 3 }]));
      return new Response("{}", { status: 404 });
    }));
    const history = await loadProfessionalHistory({ id: "btc-bitcoin", name: "Bitcoin", symbol: "BTC" }, "24H");
    expect(history.source).toContain("CoinPaprika");
    expect(history.points[0]?.value).toBe(3);
  });
  it("explains missing chart samples without inventing prices", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("[]")));
    await expect(loadProfessionalHistory({ id: "unique-no-data", name: "No Data", symbol: "NONE" }, "30D")).rejects.toThrow("providers have not supplied chart samples");
  });
  it("does not request Binance history for an unrelated token sharing BTC", async () => {
    const fetchMock = vi.fn(async (_url: string) => new Response("{}", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadProfessionalHistory({ id: "btc-unrelated", name: "Unrelated", symbol: "BTC" }, "24H")).rejects.toThrow("No public 24H history");
    expect(fetchMock.mock.calls.some((args) => String(args[0]).includes("binance"))).toBe(false);
  });
  it("refreshes the live 24H candle window every 30 seconds", () => {
    expect(historyRefreshMs("24H")).toBe(30_000);
    expect(historyRefreshMs("30D")).toBe(120_000);
  });
  it("prefers genuine exchange candles over a faster sampled line", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("binance")) {
        await new Promise(resolve => setTimeout(resolve, 20));
        return new Response(JSON.stringify([[1765900800000, "10", "15", "8", "12", "3", 0, "40"]]));
      }
      if (url.includes("coinpaprika")) return new Response(JSON.stringify([{ timestamp: "2026-12-16", price: 11 }]));
      return new Response("{}", { status: 404 });
    }));
    const history = await loadProfessionalHistory({ id: "btc-bitcoin", name: "Bitcoin", symbol: "BTC" }, "24H");
    expect(history.kind).toBe("candles");
    expect(history.candles[0]?.close).toBe(12);
    expect(history.source).toContain("Binance");
  });
  it("uses a real current-day candle only when richer history is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("coinpaprika") && url.includes("/ohlcv/today/")) {
        return new Response(JSON.stringify([{ time_open: "2026-12-16T00:00:00Z", open: 0.0075, high: 0.0076, low: 0.0074, close: 0.00755 }]));
      }
      if (url.includes("coinpaprika")) return new Response("[]");
      return new Response("{}", { status: 404 });
    }));
    const history = await loadProfessionalHistory({ id: "lava-lavacake-finance", name: "Lavacake Finance", symbol: "LAVA" }, "24H");
    expect(history.kind).toBe("candles");
    expect(history.candles).toHaveLength(1);
    expect(history.candles[0]?.close).toBe(0.00755);
    expect(history.complete).toBe(false);
    expect(history.note).toContain("no additional candles are invented");
  });
});
