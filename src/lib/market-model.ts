import type { CategoryId, Trust } from "./trust";

export const RANGE_POINTS = { "24H": 24, "7D": 42, "30D": 72 } as const;

export type RangeKey = keyof typeof RANGE_POINTS;
export type MetricKey = "price" | "volume" | "volatility";
export type MarketPerformance = { day: number; week: number; month: number; year: number };

export type MarketAsset = {
  id: string;
  symbol: string;
  name: string;
  sector: string;
  price: number;
  change: number;
  marketCap: number;
  volume: number;
  priceSeries: number[];
  volumeSeries: number[];
  volatilitySeries: number[];
  performance?: MarketPerformance;
  historyByRange?: Partial<Record<RangeKey, Record<MetricKey, number[]>>>;
  category?: CategoryId;
  trust?: Trust;
};

type AssetSeed = Omit<MarketAsset, "priceSeries" | "volumeSeries" | "volatilitySeries"> & {
  seed: number;
  movement: number;
};

const ASSET_SEEDS: AssetSeed[] = [
  { id: "bitcoin", symbol: "BTC", name: "Bitcoin", sector: "Store of value", price: 64280.42, change: 2.84, marketCap: 1.27e12, volume: 28.4e9, seed: 11, movement: 0.032 },
  { id: "ethereum", symbol: "ETH", name: "Ethereum", sector: "Smart contracts", price: 3248.16, change: 1.67, marketCap: 390.2e9, volume: 14.8e9, seed: 23, movement: 0.044 },
  { id: "solana", symbol: "SOL", name: "Solana", sector: "High-speed network", price: 142.78, change: -1.32, marketCap: 66.1e9, volume: 4.2e9, seed: 37, movement: 0.062 },
  { id: "chainlink", symbol: "LINK", name: "Chainlink", sector: "Oracle network", price: 17.42, change: 4.16, marketCap: 10.8e9, volume: 612e6, seed: 41, movement: 0.054 },
  { id: "avalanche", symbol: "AVAX", name: "Avalanche", sector: "App-specific chains", price: 28.64, change: -2.08, marketCap: 11.3e9, volume: 438e6, seed: 59, movement: 0.058 },
];

const hash = (seed: number, index: number) => {
  const value = Math.sin(seed * 127.1 + index * 311.7) * 43758.5453;
  return value - Math.floor(value);
};

function makePriceSeries(asset: AssetSeed) {
  const start24 = asset.price / (1 + asset.change / 100);
  const start30 = start24 * (1 - asset.movement * 1.8);
  return Array.from({ length: RANGE_POINTS["30D"] }, (_, index) => {
    const firstSection = index <= 48;
    const t = firstSection ? index / 48 : (index - 48) / 23;
    const from = firstSection ? start30 : start24;
    const to = firstSection ? start24 : asset.price;
    const baseline = from + (to - from) * t;
    const envelope = Math.sin(Math.PI * t);
    const wave = Math.sin(index * 0.63 + asset.seed) * 0.55 + Math.sin(index * 0.21 + asset.seed * 0.4) * 0.3;
    const noise = (hash(asset.seed, index) - 0.5) * 0.7;
    return Math.max(0.000001, baseline + asset.price * asset.movement * envelope * (wave + noise));
  });
}

function makeVolumeSeries(asset: AssetSeed) {
  return Array.from({ length: RANGE_POINTS["30D"] }, (_, index) => {
    const rhythm = 0.76 + Math.sin(index * 0.37 + asset.seed) * 0.14;
    const noise = hash(asset.seed + 7, index) * 0.42;
    return asset.volume * (rhythm + noise) / 24;
  });
}

function makeVolatilitySeries(asset: AssetSeed) {
  return Array.from({ length: RANGE_POINTS["30D"] }, (_, index) => {
    const wave = Math.abs(Math.sin(index * 0.29 + asset.seed * 0.3));
    return 0.8 + asset.movement * 75 * (0.35 + wave * 0.65) + hash(asset.seed + 13, index) * 0.7;
  });
}

/** A fixed exhibit dataset: deterministic, offline and never presented as live prices. */
export function createMarketAssets(): MarketAsset[] {
  return ASSET_SEEDS.map(({ seed: _seed, movement: _movement, ...asset }, index) => {
    const seed = ASSET_SEEDS[index];
    if (!seed) throw new Error("Missing market seed");
    return {
      ...asset,
      priceSeries: makePriceSeries(seed),
      volumeSeries: makeVolumeSeries(seed),
      volatilitySeries: makeVolatilitySeries(seed),
    };
  });
}

export function seriesForRange(series: number[], range: RangeKey) {
  return series.slice(-RANGE_POINTS[range]);
}

export function metricSeries(asset: MarketAsset, metric: MetricKey, range: RangeKey) {
  if (asset.historyByRange) return asset.historyByRange[range]?.[metric] ?? [];
  const source = metric === "price" ? asset.priceSeries : metric === "volume" ? asset.volumeSeries : asset.volatilitySeries;
  return seriesForRange(source, range);
}

export function normalizeSeries(series: number[]) {
  if (!series.length) return [];
  const min = Math.min(...series);
  const max = Math.max(...series);
  if (Math.abs(max - min) < Number.EPSILON) return series.map(() => 0.5);
  return series.map((value) => (value - min) / (max - min));
}

export function rangeChange(asset: MarketAsset, range: RangeKey) {
  const series = metricSeries(asset, "price", range);
  const first = series[0];
  const last = series.at(-1);
  if (first == null || last == null || first === 0) return 0;
  return (last / first - 1) * 100;
}

export function formatPrice(value: number) {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: value < 10 ? 2 : 2,
    maximumFractionDigits: value < 0.01 ? 8 : value < 2 ? 4 : 2,
  });
}

export function formatCompact(value: number) {
  if (!Number.isFinite(value)) return "—";
  const absolute = Math.abs(value);
  if (absolute >= 1e12) return `$${(value / 1e12).toFixed(2)}T`;
  if (absolute >= 1e9) return `$${(value / 1e9).toFixed(1)}B`;
  if (absolute >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
  if (absolute >= 1e3) return `$${(value / 1e3).toFixed(1)}K`;
  return formatPrice(value);
}

export function formatMetric(value: number, metric: MetricKey) {
  if (!Number.isFinite(value)) return "—";
  if (metric === "volatility") return `${value.toFixed(2)}%`;
  return metric === "volume" ? formatCompact(value) : formatPrice(value);
}
