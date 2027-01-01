import { provider } from "./engine-api.server";
import {
  CATEGORIES, MAX_QUOTE_AGE_HOURS, MAX_TURNOVER, MIN_AGE_DAYS, MIN_DAILY_VOLUME_USD, MIN_MARKET_CAP_USD, MIN_TRUST_SCORE,
  categoryInfo, classify, screenToken, type CategoryGroup, type CategoryId, type Trust,
} from "./trust";

export type VerifiedToken = {
  id: string; name: string; symbol: string; rank: number;
  category: CategoryId; categoryLabel: string; group: CategoryGroup;
  price: number; volume24h: number; marketCap: number;
  change24h: number | null; change7d: number | null; change30d: number | null; change1y: number | null;
  updatedAt: string; firstDataAt: string | null; trust: Trust;
  /** False for watchlist tokens: on record, but failing the rule named in `watchReason`. */
  verified: boolean; watchReason: string | null;
  /** What the token is, even when it sits on the watchlist. */
  type: CategoryId; typeLabel: string; provider: "CoinPaprika" | "CoinLore";
};
export type Registry = {
  source: string; fetchedAt: string; refreshSeconds: number; warning?: string; stale?: boolean;
  screening: { scanned: number; listed: number; verified: number; watch: number; excluded: Record<string, number>; rules: Record<string, number | string> };
  tokens: VerifiedToken[]; excludedById: Map<string, string>;
};

type TickerRow = {
  provider?: "CoinLore"; id?: string; name?: string; symbol?: string; rank?: number; first_data_at?: string; last_updated?: string;
  quotes?: { USD?: Record<string, number | string | null> };
};
type TagRow = { id?: string; coins?: string[] };
type LoreRow = { nameid?: string; name?: string; symbol?: string; rank?: number; price_usd?: string; market_cap_usd?: string; volume24?: number | string; percent_change_24h?: string; percent_change_7d?: string };

const LORE_TTL = 10 * 60_000;
const LORE_PAGES = 40;
let loreCache: { at: number; rows: LoreRow[] } | undefined;
const parsed = (v: unknown) => { const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN; return Number.isFinite(n) ? n : NaN; };
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The wider market beyond the first source's 2,000 rows. A failure only shortens the watchlist. */
async function loadLore(): Promise<LoreRow[]> {
  if (loreCache && Date.now() - loreCache.at < LORE_TTL) return loreCache.rows;
  const pages: PromiseSettledResult<LoreRow[]>[] = [];
  const deadline = AbortSignal.timeout(8_000);
  // Leave two outbound slots for quotes and tags; each request owns its work.
  for (let start = 0; start < LORE_PAGES && !deadline.aborted; start += 4) {
    pages.push(...await Promise.allSettled(Array.from({ length: Math.min(4, LORE_PAGES - start) }, async (_, offset) => {
    const i = start + offset;
    const r = await fetch(`https://api.coinlore.net/api/tickers/?start=${i * 100}&limit=100`, { signal: deadline, headers: { Accept: "application/json" } });
    if (!r.ok) throw new Error("CoinLore unavailable");
    const body = (await r.json()) as { data?: LoreRow[] };
    return Array.isArray(body.data) ? body.data : [];
    })));
  }
  const rows = pages.flatMap((p) => (p.status === "fulfilled" ? p.value : []));
  if (!rows.length) return loreCache && Date.now() - loreCache.at < LORE_TTL ? loreCache.rows : [];
  loreCache = { at: Date.now(), rows };
  return rows;
}

/** Second-source rows the first source does not already cover, as ticker rows. They carry no history, so they can never be verified. */
export function extraTickers(tickers: TickerRow[], lore: LoreRow[]): TickerRow[] {
  const symbols = new Set(tickers.map((t) => (t.symbol ?? "").toUpperCase()));
  const names = new Set(tickers.map((t) => plain(t.name ?? "")));
  const out: TickerRow[] = [];
  for (const row of lore) {
    const symbol = (row.symbol ?? "").toUpperCase().trim(), name = (row.name ?? "").trim();
    const slug = (row.nameid ?? "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 90);
    if (!symbol || !name || !slug || symbols.has(symbol) || names.has(plain(name))) continue;
    symbols.add(symbol); names.add(plain(name));
    out.push({
      id: `lore-${slug}`, name, symbol, rank: 100_000 + (row.rank ?? out.length), provider: "CoinLore",
      quotes: { USD: { price: parsed(row.price_usd), volume_24h: parsed(row.volume24), market_cap: parsed(row.market_cap_usd), percent_change_24h: parsed(row.percent_change_24h), percent_change_7d: parsed(row.percent_change_7d) } },
    });
  }
  return out;
}

const REGISTRY_TTL = 20_000;
const TAGS_TTL = 6 * 3_600_000;
// Per-isolate memory only: a cold worker simply refetches. Nothing is written to storage.
let tagCache: { at: number; byCoin: Map<string, string[]> } | undefined;
let registryCache: { at: number; registry: Registry } | undefined;

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);
const orNull = (v: number) => (Number.isFinite(v) ? v : null);

async function loadTags() {
  if (tagCache && Date.now() - tagCache.at < TAGS_TTL) return tagCache.byCoin;
  try {
    const rows = (await provider("/tags?additional_fields=coins")) as TagRow[];
    const byCoin = new Map<string, string[]>();
    for (const tag of Array.isArray(rows) ? rows : []) {
      if (!tag.id) continue;
      for (const coin of tag.coins ?? []) {
        const list = byCoin.get(coin);
        if (list) list.push(tag.id);
        else byCoin.set(coin, [tag.id]);
      }
    }
    tagCache = { at: Date.now(), byCoin };
    return byCoin;
  } catch (error) {
    // Categories degrade to the last known tags; quotes and screening still work.
    if (tagCache) return tagCache.byCoin;
    throw error;
  }
}

export function buildRegistry(tickers: TickerRow[], tagsByCoin: Map<string, string[]>, now: number): Registry {
  const excluded: Record<string, number> = {};
  const excludedById = new Map<string, string>();
  const tokens: VerifiedToken[] = [];
  const seen = new Set<string>();
  for (const row of tickers) {
    const q = row.quotes?.USD;
    if (!row.id || !row.name || !row.symbol || seen.has(row.id)) continue;
    seen.add(row.id);
    const tags = tagsByCoin.get(row.id) ?? [];
    const result = screenToken({
      price: num(q?.["price"]), volume24h: num(q?.["volume_24h"]), marketCap: num(q?.["market_cap"]),
      change24h: num(q?.["percent_change_24h"]), change7d: num(q?.["percent_change_7d"]),
      fromAthPercent: num(q?.["percent_from_price_ath"]),
      firstDataAt: row.first_data_at ?? null, lastUpdated: row.last_updated ?? null, tags,
    }, now);
    if (!result.listed) {
      excluded[result.reason] = (excluded[result.reason] ?? 0) + 1;
      excludedById.set(row.id, result.reason);
      continue;
    }
    // Watchlisted rows stay on record; remember why they are unverified.
    if (!result.verified) excludedById.set(row.id, `watch:${result.reason}`);
    const type = classify(tags, row.id);
    const category = result.verified ? type : "watch";
    const info = categoryInfo(category);
    tokens.push({
      id: row.id, name: row.name, symbol: row.symbol.toUpperCase(), rank: row.rank && row.rank > 0 ? row.rank : 999_999,
      category, categoryLabel: info.label, group: info.group,
      price: num(q?.["price"]), volume24h: num(q?.["volume_24h"]), marketCap: num(q?.["market_cap"]),
      change24h: orNull(num(q?.["percent_change_24h"])), change7d: orNull(num(q?.["percent_change_7d"])),
      change30d: orNull(num(q?.["percent_change_30d"])), change1y: orNull(num(q?.["percent_change_1y"])),
      updatedAt: row.last_updated ?? "", firstDataAt: row.first_data_at ?? null, trust: result.trust,
      verified: result.verified, watchReason: result.verified ? null : result.reason,
      type, typeLabel: categoryInfo(type).label, provider: row.provider ?? "CoinPaprika",
    });
  }
  tokens.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  return {
    source: "CoinPaprika quotes and tags plus CoinLore quotes, screened by the PRISM trust rules",
    fetchedAt: new Date(now).toISOString(), refreshSeconds: 30,
    screening: {
      scanned: seen.size, listed: tokens.length, verified: tokens.filter((t) => t.verified).length, watch: tokens.filter((t) => !t.verified).length, excluded,
      rules: {
        minDailyVolumeUsd: MIN_DAILY_VOLUME_USD, minMarketCapUsd: MIN_MARKET_CAP_USD, minAgeDays: MIN_AGE_DAYS,
        maxQuoteAgeHours: MAX_QUOTE_AGE_HOURS, maxDailyTurnover: MAX_TURNOVER, minTrustScore: MIN_TRUST_SCORE,
        note: "Verified tokens pass every rule. Watchlist tokens are on record but fail one and are marked unverified. Rule-based screening of public market data. Missing data and unusual turnover do not prove fraud. It is not an audit and not financial advice.",
      },
    },
    tokens, excludedById,
  };
}

export async function loadRegistry(): Promise<Registry> {
  if (registryCache && Date.now() - registryCache.at < REGISTRY_TTL) return registryCache.registry;
  const [quotes, tags, lore] = await Promise.all([
    (provider("/tickers?quotes=USD") as Promise<TickerRow[]>).catch(() => null),
    loadTags().catch(() => new Map<string, string[]>()),
    loadLore().catch(() => []),
  ]);
  const tickers = Array.isArray(quotes) ? quotes : [];
  if (!tickers.length && registryCache && Date.now() - registryCache.at < 15 * 60_000) {
    // Keep the last screened board, never relabel an old reading as live.
    return { ...registryCache.registry, stale: true,
      warning: `Live quotes unavailable; showing screened readings from ${registryCache.registry.fetchedAt}. Retrying automatically.` };
  }
  if (!tickers.length && !lore.length) throw new Error("Market sources are temporarily unavailable. Retrying automatically.");
  const registry = buildRegistry([...tickers, ...extraTickers(tickers, lore)], tags, Date.now());
  if (!registry.tokens.length) throw new Error("No tokens passed screening in the available market data.");
  if (!tickers.length) {
    registry.source = "CoinLore quotes, screened by the PRISM trust rules";
    registry.warning = "Primary quotes unavailable; secondary-source records remain unverified. Retrying automatically.";
  }

  if (tickers.length) registryCache = { at: Date.now(), registry };
  return registry;
}

export function categorySummary(registry: Registry) {
  return CATEGORIES.map((category) => {
    const tokens = registry.tokens.filter((t) => t.category === category.id);
    const sum = (pick: (t: VerifiedToken) => number) => tokens.reduce((total, t) => total + pick(t), 0);
    return {
      ...category, tokens: tokens.length,
      averageTrust: tokens.length ? Math.round(sum((t) => t.trust.score) / tokens.length) : null,
      marketCap: sum((t) => t.marketCap), volume24h: sum((t) => t.volume24h),
      leaders: tokens.slice(0, 5).map((t) => ({ id: t.id, symbol: t.symbol, trust: t.trust.grade })),
    };
  });
}
