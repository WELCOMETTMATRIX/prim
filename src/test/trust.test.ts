import { describe, expect, it } from "vitest";
import { classify, gradeFor, screenToken, type TrustInput } from "@/lib/trust";
import { buildRegistry, extraTickers } from "@/lib/registry.server";
import { decodeAbiString, chainForPlatform } from "@/lib/rpc.server";

const now = Date.parse("2026-12-31T12:00:00Z");
const solid: TrustInput = { price: 10, volume24h: 5_000_000, marketCap: 400_000_000, change24h: 1.2, change7d: -3, fromAthPercent: -40, firstDataAt: "2021-01-01T00:00:00Z", lastUpdated: "2026-12-31T11:55:00Z", tags: [] };
const reason = (patch: Partial<TrustInput>) => { const r = screenToken({ ...solid, ...patch }, now); return !r.listed ? r.reason : r.verified ? "verified" : `watch:${r.reason}`; };

describe("Token trust screening", () => {
  it("verifies only tokens trading at least $25,000 a day", () => {
    expect(reason({ volume24h: 24_999 })).toBe("watch:low-liquidity");
    expect(reason({ volume24h: 25_000 })).toBe("verified");
  });
  it("keeps tokens that fail a trust check on the watchlist, unverified and graded U", () => {
    expect(reason({ marketCap: 900_000 })).toBe("watch:low-market-cap");
    expect(reason({ firstDataAt: "2026-12-20T00:00:00Z" })).toBe("watch:too-new");
    expect(reason({ firstDataAt: null })).toBe("watch:unconfirmed-history");
    expect(reason({ lastUpdated: null })).toBe("watch:unconfirmed-history");
    const thin = screenToken({ ...solid, volume24h: 40 }, now);
    expect(thin.listed && !thin.verified && [thin.trust.grade, thin.trust.score < 40, thin.trust.checks[0]?.pass]).toEqual(["U", true, false]);
  });
  it("keeps suspicious and incomplete records listed with explicit warnings", () => {
    expect(reason({ price: NaN })).toBe("watch:no-quote");
    expect(reason({ lastUpdated: "2026-12-29T00:00:00Z" })).toBe("watch:stale-quote");
    expect(reason({ marketCap: 0 })).toBe("watch:no-market-cap");
    expect(reason({ volume24h: 5_000_000_000 })).toBe("watch:wash-trading-pattern");
    expect(reason({ change7d: -90 })).toBe("watch:price-collapse");
    expect(reason({ tags: ["defunct"] })).toBe("watch:defunct");
  });
  it("scores large, liquid, long-lived tokens above small young ones", () => {
    const big = screenToken({ ...solid, volume24h: 2e9, marketCap: 5e11, firstDataAt: "2012-01-01T00:00:00Z" }, now);
    const small = screenToken({ ...solid, volume24h: 60_000, marketCap: 3e6, firstDataAt: "2026-06-01T00:00:00Z" }, now);
    expect(big.listed && big.trust.grade).toBe("AAA");
    expect(big.listed && small.listed && big.trust.score > small.trust.score).toBe(true);
    expect(big.listed && big.trust.checks.map((c) => c.id)).toEqual(["liquidity", "size", "record", "turnover", "stability"]);
    expect([gradeFor(90), gradeFor(72), gradeFor(60), gradeFor(41)]).toEqual(["AAA", "AA", "A", "B"]);
  });
  it("separates meme, stable and alt categories by provider tags", () => {
    expect(classify(["erc20", "meme-coin"])).toBe("meme");
    expect(classify(["dog-meme-coin", "proof-of-work"])).toBe("meme");
    expect(classify(["stablecoin", "defi"])).toBe("stable");
    expect(classify(["smart-contracts", "defi", "layer-1-l1"])).toBe("layer1");
    expect(classify(["erc20", "defi", "decentralized-exchange-dex"])).toBe("defi");
    expect(classify(["erc20", "oracles", "real-world-assets-rwa"])).toBe("infra");
    expect(classify(["erc20", "artificial-intelligence"])).toBe("ai");
    expect(classify(["proof-of-work", "mining"])).toBe("layer1");
    expect(classify([])).toBe("alt");
    expect(classify([], "usdc-usd-coin")).toBe("stable");
  });
  it("builds a registry that reports what it excluded and why", () => {
    const row = (id: string, volume: number) => ({ id, name: id, symbol: id, rank: 1, first_data_at: "2020-01-01T00:00:00Z", last_updated: "2026-12-31T11:59:00Z", quotes: { USD: { price: 1, volume_24h: volume, market_cap: 5e7, percent_change_24h: 1, percent_change_7d: 1, percent_from_price_ath: -30 } } });
    const wash = { ...row("wash", 9e8) };
    const first = [row("good", 1e6), row("thin", 100), row("good", 1e6), wash];
    const second = extraTickers(first, [
      { nameid: "good", name: "Good", symbol: "GOOD", price_usd: "1", market_cap_usd: "5000000", volume24: 90000 },
      { nameid: "Other Coin!", name: "Other", symbol: "oth", rank: 3100, price_usd: "0.5", market_cap_usd: "5000000", volume24: 90000, percent_change_24h: "1", percent_change_7d: "2" },
      { nameid: "other-again", name: "Other", symbol: "OTH2", price_usd: "0.5", market_cap_usd: "1", volume24: 0 },
    ]);
    expect(second.map((t) => t.id)).toEqual(["lore-othercoin"]);
    const registry = buildRegistry([...first, ...second], new Map([["good", ["meme-coin"]], ["thin", ["meme-coin"]]]), now);
    expect(registry.tokens.map((t) => [t.id, t.category, t.group, t.verified, t.watchReason])).toEqual([
      ["good", "meme", "Meme", true, null],
      ["thin", "watch", "Watch", false, "low-liquidity"],
      ["wash", "watch", "Watch", false, "wash-trading-pattern"],
      ["lore-othercoin", "watch", "Watch", false, "unconfirmed-history"],
    ]);
    expect(registry.tokens[1]).toMatchObject({ type: "meme", typeLabel: "Meme Tokens" });
    expect(registry.screening).toMatchObject({ scanned: 4, listed: 4, verified: 1, watch: 3, excluded: {} });
    expect(registry.excludedById.get("wash")).toBe("watch:wash-trading-pattern");
  });
});

describe("Node replies", () => {
  it("decodes the symbol a contract reports, and rejects unprintable data", () => {
    const abi = "0x" + "20".padStart(64, "0") + "04".padStart(64, "0") + "50455045".padEnd(64, "0");
    expect(decodeAbiString(abi)).toBe("PEPE");
    expect(decodeAbiString("0x" + "4d4b52".padEnd(64, "0"))).toBe("MKR");
    expect(decodeAbiString("0x")).toBeNull();
    expect(decodeAbiString("0x" + "20".padStart(64, "0") + "02".padStart(64, "0") + "0a3c".padEnd(64, "0"))).toBeNull();
  });
  it("maps provider platforms to the right chain and ignores unknown ones", () => {
    expect(chainForPlatform("eth-ethereum")?.id).toBe("ethereum");
    expect(chainForPlatform("bnb-bnb")?.id).toBe("bsc");
    expect(chainForPlatform("sol-solana")).toBeUndefined();
    expect(chainForPlatform("xyz-unknown")).toBeUndefined();
  });
});
