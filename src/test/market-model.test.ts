import { describe, expect, it } from "vitest";
import {
  RANGE_POINTS,
  createMarketAssets,
  metricSeries,
  normalizeSeries,
  rangeChange,
  seriesForRange,
} from "@/lib/market-model";

describe("PRISM market model", () => {
  it("creates the same complete exhibit dataset every time", () => {
    const first = createMarketAssets();
    const second = createMarketAssets();
    expect(first).toHaveLength(5);
    expect(first).toEqual(second);
    expect(first.every((asset) => asset.priceSeries.length === RANGE_POINTS["30D"])).toBe(true);
  });

  it.each([["24H", 24], ["7D", 42], ["30D", 72]] as const)("selects the %s range without changing its latest value", (range, count) => {
    const [asset] = createMarketAssets();
    expect(asset).toBeDefined();
    if (!asset) return;
    const selected = seriesForRange(asset.priceSeries, range);
    expect(selected).toHaveLength(count);
    expect(selected.at(-1)).toBe(asset.priceSeries.at(-1));
  });

  it("preserves the displayed 24 hour change at the range boundary", () => {
    for (const asset of createMarketAssets()) {
      expect(rangeChange(asset, "24H")).toBeCloseTo(asset.change, 5);
    }
  });

  it.each(["price", "volume", "volatility"] as const)("normalizes %s into safe cube heights", (metric) => {
    const [asset] = createMarketAssets();
    expect(asset).toBeDefined();
    if (!asset) return;
    const normalized = normalizeSeries(metricSeries(asset, metric, "7D"));
    expect(normalized.every((value) => value >= 0 && value <= 1)).toBe(true);
  });

  it("keeps a flat series visible instead of dividing by zero", () => {
    expect(normalizeSeries([4, 4, 4])).toEqual([0.5, 0.5, 0.5]);
  });
});
