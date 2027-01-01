import type { MarketAsset, MarketPerformance, MetricKey, RangeKey } from "./market-model";
import { categoryInfo, isCategoryId, type CategoryId, type Trust } from "./trust";
import { orderByCategory } from "./world-layout";

export type CatalogAsset = MarketAsset & { rank: number; source: "CoinPaprika"; performance: MarketPerformance; category: CategoryId; trust: Trust; verified: boolean; watchReason: string | null; updatedAt?: string };
export type RegistryRow = {
  id: string; name: string; symbol: string; rank: number; category: string; price: number; volume24h: number; marketCap: number;
  change24h: number | null; change7d: number | null; change30d: number | null; change1y: number | null; updatedAt: string; trust: Trust; verified?: boolean; watchReason?: string | null; typeLabel?: string;
};
export type Screening = { scanned: number; listed: number; verified?: number; watch?: number; excluded: Record<string, number> };
export type CatalogFeed = { assets: CatalogAsset[]; warning: string | null; screening: Screening | null; fetchedAt: string | null };

const API = "/api/public/v1/market";
const orNaN = (value: number | null | undefined) => (typeof value === "number" && Number.isFinite(value) ? value : NaN);

async function readJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const deadline = AbortSignal.timeout(20_000);
  const response = await fetch(url, { signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
  if (!response.ok) throw new Error(response.status === 429 ? "Market provider is busy. Try again shortly." : "Market provider unavailable. Please retry.");
  return response.json();
}

/** One screened registry row as a chip in the world. Unreported values stay unknown, never zero. */
export function toAsset(row: RegistryRow): CatalogAsset {
  const category = isCategoryId(row.category) ? row.category : "alt";
  return {
    id: row.id, name: row.name, symbol: row.symbol, sector: row.verified === false && row.typeLabel ? `Unverified · ${row.typeLabel}` : categoryInfo(category).label, category, trust: row.trust,
    verified: row.verified !== false, watchReason: row.watchReason ?? null,
    rank: row.rank, source: "CoinPaprika", price: orNaN(row.price), change: orNaN(row.change24h),
    marketCap: orNaN(row.marketCap), volume: orNaN(row.volume24h),
    performance: { day: orNaN(row.change24h), week: orNaN(row.change7d), month: orNaN(row.change30d), year: orNaN(row.change1y) },
    priceSeries: [], volumeSeries: [], volatilitySeries: [], historyByRange: {},
    ...(row.updatedAt ? { updatedAt: row.updatedAt } : {}),
  };
}

/** The screened registry, grouped by category and ranked inside each one. */
export async function loadCatalogFeed(signal?: AbortSignal): Promise<CatalogFeed> {
  const body = (await readJson(`${API}?limit=6000&include=watch&compact=1`, signal)) as { data?: RegistryRow[]; screening?: Screening; fetchedAt?: string; warning?: string };
  if (!Array.isArray(body.data) || !body.data.length) throw new Error("No verified tokens returned. Please retry.");
  const assets = orderByCategory(body.data.filter((row) => row && row.id && row.symbol && row.trust).map(toAsset));
  return { assets, warning: body.warning ?? null, screening: body.screening ?? null, fetchedAt: body.fetchedAt ?? null };
}

export function historySeries(rows: unknown): Record<MetricKey, number[]> {
  if (!Array.isArray(rows)) throw new Error("Historical prices unavailable for this listing and window.");
  const valid = rows.filter((row) => row && typeof row.price === "number" && Number.isFinite(row.price) && row.price > 0);
  const price: number[] = valid.map((row) => row.price);
  return {
    price,
    volume: valid.flatMap((row) => typeof row.volume_24h === "number" && Number.isFinite(row.volume_24h) ? [row.volume_24h] : []),
    volatility: price.slice(1).map((value, index) => { const previous = price[index]; return previous ? Math.abs(value / previous - 1) * 100 : 0; }),
  };
}

export async function loadTokenHistory(id: string, range: RangeKey, signal?: AbortSignal): Promise<Record<MetricKey, number[]>> {
  if (id.startsWith("lore-")) throw new Error("No price history is on record for this unverified token.");
  // The free provider permits hourly history within the latest day and daily history for longer windows.
  const hours = range === "24H" ? 23 : range === "7D" ? 7 * 24 : 30 * 24;
  const start = new Date(Date.now() - hours * 3_600_000).toISOString();
  const path = `/tickers/${encodeURIComponent(id)}/historical?start=${encodeURIComponent(start)}&interval=${range === "24H" ? "1h" : "24h"}`;
  return historySeries(await readJson(`${API}?path=${encodeURIComponent(path)}`, signal));
}
