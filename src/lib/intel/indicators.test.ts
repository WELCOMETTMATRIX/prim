import { describe, expect, it } from "vitest";
import { analyze, moveSigma, rsi } from "./indicators";

const ramp = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i));

describe("indicators", () => {
  it("RSI is 100 for a strictly rising series", () => {
    expect(rsi(ramp(30, (i) => 100 + i))).toBe(100);
  });
  it("flags an upside breakout above the prior 48h high", () => {
    const s = ramp(168, (i) => 100 + Math.sin(i / 3));
    const a = analyze(s, { price: 110, volume: 0, marketCap: 0, library: [], now: 0 });
    expect(a?.breakout).toBe("up");
  });
  it("scenario probabilities sum to 1 and never reach certainty", () => {
    const s = ramp(168, (i) => 100 + Math.sin(i / 4) * 3 + i * 0.05);
    const a = analyze(s, { price: 0, volume: 0, marketCap: 0, library: [], now: 0 });
    const [b, r] = a?.scenarios ?? [];
    expect((b?.probability ?? 0) + (r?.probability ?? 0)).toBeCloseTo(1);
    expect(b?.probability ?? 0).toBeLessThan(1);
    expect(b?.probability ?? 1).toBeGreaterThan(0);
  });
  it("a 3% move in 1h with 1%/h volatility is 3 sigma", () => {
    expect(moveSigma(100, 103, 3_600_000, 1)).toBeCloseTo(3);
  });
});

import { paperEquity } from "./indicators";
describe("paperEquity", () => {
  it("long call that rises 10% with 10% stake gains 1%", () => {
    expect(paperEquity([{ t: 1, pUp: 0.7, outcome: 10 }]).equity).toBeCloseTo(10_100);
  });
  it("short call profits when price falls", () => {
    expect(paperEquity([{ t: 1, pUp: 0.3, outcome: -10 }]).equity).toBeCloseTo(10_100);
  });
  it("ignores unresolved predictions", () => {
    expect(paperEquity([{ t: 1, pUp: 0.7 }]).trades).toBe(0);
  });
});

import { ruleHit } from "./indicators";
describe("ruleHit", () => {
  it("above triggers at or over target", () => { expect(ruleHit({ kind: "above", value: 100, base: 90 }, 100)).toBe(true); expect(ruleHit({ kind: "above", value: 100, base: 90 }, 99.9)).toBe(false); });
  it("below triggers at or under target", () => { expect(ruleHit({ kind: "below", value: 50, base: 60 }, 49)).toBe(true); expect(ruleHit({ kind: "below", value: 50, base: 60 }, 51)).toBe(false); });
  it("move triggers on absolute % move from base", () => { expect(ruleHit({ kind: "move", value: 5, base: 100 }, 94.9)).toBe(true); expect(ruleHit({ kind: "move", value: 5, base: 100 }, 104)).toBe(false); });
  it("spider rules never fire on price", () => { expect(ruleHit({ kind: "spider", value: 0, base: 1 }, 1)).toBe(false); });
});
