import { describe, expect, it } from "vitest";
import { emptyObservation, tokenKey } from "@/lib/intel/types";
import { detect } from "@/lib/intel/scam-engine";
import { assess, mergeFindings } from "@/lib/intel/trust-engine";
import { SecurityLedger } from "@/lib/intel/security-ledger";
import { readMint, readExtensions } from "@/lib/intel/adapters.server";
import { readReceipts, TOPIC_TRANSFER } from "@/lib/intel/evm.server";
import { allocateSpiders } from "@/lib/swarm-sim";
import { buildWorldLayout, SECTOR_BAYS } from "@/lib/world-layout";
const address = "0x1111111111111111111111111111111111111111";
const obs = () =>
  emptyObservation("ethereum", address, "erc20", "node.example", "2027-01-01T10:00:00Z");
describe("Evidence-based security", () => {
  it("never treats missing observations as safe", () => {
    const profile = assess(obs(), []);
    expect(profile.status).toBe("insufficient_data");
    expect(profile.score).toBeNull();
    expect(profile.missing).toContain("Transfer simulation not read");
  });
  it("does not call claim wording and a link a confirmed scam", () => {
    const o = obs();
    o.name = "Claim reward at reward.example.com";
    const findings = detect(o);
    expect(findings.some((f) => f.rule === "metadata.phishing-lure")).toBe(true);
    expect(findings.every((f) => !f.proof)).toBe(true);
    expect(assess(o, findings).status).toBe("suspicious");
  });
  it("does not claim a honeypot from plain transfer failures and existing pools", () => {
    const o = obs();
    o.selectors = ["f9f92be4"];
    o.market = {
      source: "DEX",
      liquidityUsd: 50000,
      volume24hUsd: 5000,
      pools: 1,
      deepestDex: "DEX",
    };
    o.transferProbe = {
      attempted: 3,
      reverted: 3,
      sample: [1, 2, 3].map((n) => ({
        holder: String(n),
        ok: false,
        reason: "execution reverted",
      })),
    };
    const findings = detect(o);
    expect(assess(o, findings).status).toBe("high_risk");
    expect(findings.every((f) => !f.proof)).toBe(true);
    expect(findings.find((f) => f.rule === "transfer.honeypot")?.title).not.toContain("can buy");
  });
  it("records timestamps, rule version and exact chain identity with every finding", () => {
    const o = obs();
    o.selectors = ["40c10f19"];
    o.block = 100;
    const f = detect(o)[0]!;
    expect(f).toMatchObject({
      token: tokenKey(o.chain, o.address),
      block: 100,
      detectedAt: o.observedAt,
      lastSeenAt: o.observedAt,
      state: "active",
      proof: false,
    });
    expect(f.evidence.length).toBeGreaterThan(0);
    expect(f.confidence).toBeGreaterThan(0);
    expect(f.ruleVersion).toBeTruthy();
  });
  it("does not resolve earlier risks when a rescan is incomplete", () => {
    const ledger = new SecurityLedger();
    const o = obs();
    o.selectors = ["40c10f19"];
    ledger.update(o);
    const next = obs();
    next.unavailable = ["Implementation code"];
    const p = ledger.update(next);
    expect(p.findings.find((f) => f.rule === "supply.mintable")?.state).toBe("active");
  });
  it("retains first-seen times and resolves rules on a complete rescan", () => {
    const o = obs();
    o.selectors = ["40c10f19"];
    const first = detect(o);
    const next = { ...o, observedAt: "2027-01-01T11:00:00Z" };
    expect(mergeFindings(first, detect(next))[0]?.detectedAt).toBe(o.observedAt);
    expect(mergeFindings(first, [])[0]?.state).toBe("resolved");
  });
  it("does not compare supplies across different token identities", () => {
    const o = obs();
    o.totalSupply = "200";
    const previous = {
      ...o,
      address: "0x2222222222222222222222222222222222222222",
      totalSupply: "100",
    };
    expect(detect(o, { previous }).some((f) => f.rule === "supply.jump")).toBe(false);
  });
  it("bounds session history", () => {
    const ledger = new SecurityLedger(2);
    [1, 2, 3].forEach((n) => ledger.update({ ...obs(), address: `0x${String(n).repeat(40)}` }));
    expect(ledger.size).toBe(2);
  });
  it("does not invent revoked Solana authorities when fields are missing", () => {
    const o = readMint(
      "mint",
      { data: { parsed: { type: "mint", info: { supply: "100", decimals: 6 } } } },
      "node",
      "now",
    )!;
    expect(o.mintAuthority).toBeUndefined();
    expect(o.freezeAuthority).toBeUndefined();
    expect(assess(o, detect(o)).positives).not.toContain("No freeze authority");
  });
  it("reads actual Token-2022 controls and fees", () => {
    expect(
      readExtensions([
        {
          extension: "transferFeeConfig",
          state: { newerTransferFee: { transferFeeBasisPoints: 1500 } },
        },
      ]),
    ).toEqual([{ name: "transferFeeConfig", detail: "15%" }]);
  });
  it("discovers transfer contracts by chain address without market data", () => {
    const into = new Map();
    readReceipts(
      [
        {
          logs: [
            { address, topics: [TOPIC_TRANSFER, `0x${"0".repeat(64)}`, `0x${"1".repeat(64)}`] },
          ],
        },
      ],
      100,
      into,
    );
    expect(into.get(address)).toMatchObject({ standard: "erc20", minted: true, block: 100 });
  });
});
describe("Bounded spider allocation", () => {
  it.each([0, 1, 7, 20, 340])(
    "never exceeds budget %i, including underfunded minimums",
    (budget) => {
      const layout = buildWorldLayout(["layer1", "meme", "stable", "watch"]);
      const counts = allocateSpiders(layout, budget);
      expect(counts.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(budget);
      expect(counts.every((n) => Number.isInteger(n) && n >= 0 && n <= SECTOR_BAYS)).toBe(true);
    },
  );
  it.each([180, 340])("staffs every active sector within the production budget %i", (budget) => {
    const layout = buildWorldLayout([
      "layer1",
      "infra",
      "defi",
      "ai",
      "gaming",
      "rwa",
      "exchange",
      "alt",
      "meme",
      "stable",
      "watch",
    ]);
    const counts = allocateSpiders(layout, budget);
    expect(counts).toHaveLength(11);
    expect(counts.every((count) => count > 0)).toBe(true);
    expect(counts.reduce((sum, count) => sum + count, 0)).toBeLessThanOrEqual(budget);
  });
  it("fills every parking bay of every sector and never puts two workers in one bay", () => {
    const layout = buildWorldLayout([
      "layer1",
      "infra",
      "defi",
      "ai",
      "gaming",
      "rwa",
      "exchange",
      "alt",
      "meme",
      "stable",
      "watch",
    ]);
    const counts = allocateSpiders(layout, SECTOR_BAYS * 11);
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(SECTOR_BAYS * 11);
    expect(counts.every((count) => count === SECTOR_BAYS)).toBe(true);
  });
});
