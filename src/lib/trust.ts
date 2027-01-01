/**
 * Token screening rules. Pure functions over public market fields: no network, no storage.
 * The screen lowers risk; it cannot prove a token is safe and is not financial advice.
 */

export const MIN_DAILY_VOLUME_USD = 25_000;
export const MIN_MARKET_CAP_USD = 1_000_000;
export const MIN_AGE_DAYS = 30;
export const MAX_QUOTE_AGE_HOURS = 24;
export const MAX_TURNOVER = 10;
export const MIN_TRUST_SCORE = 40;

export type CategoryId =
  | "layer1" | "stable" | "meme" | "defi" | "ai" | "gaming" | "infra" | "rwa" | "exchange" | "alt" | "watch";
export type CategoryGroup = "Alt" | "Meme" | "Stable" | "Watch";
export type Category = { id: CategoryId; label: string; short: string; group: CategoryGroup; about: string };

/** World order: the alt sectors first, then meme and stable assets, then the unverified watchlist. */
export const CATEGORIES: readonly Category[] = [
  { id: "layer1", label: "Layer 1 Networks", short: "L1", group: "Alt", about: "Native coins of base blockchains" },
  { id: "infra", label: "Layer 2 & Infrastructure", short: "INFRA", group: "Alt", about: "Scaling, oracles, storage and DePIN" },
  { id: "defi", label: "DeFi", short: "DEFI", group: "Alt", about: "Exchanges, lending and yield protocols" },
  { id: "ai", label: "AI & Agents", short: "AI", group: "Alt", about: "Artificial-intelligence and agent tokens" },
  { id: "gaming", label: "Gaming & Metaverse", short: "GAME", group: "Alt", about: "Games, NFTs and virtual worlds" },
  { id: "rwa", label: "Real-World Assets", short: "RWA", group: "Alt", about: "Tokenized and asset-backed tokens" },
  { id: "exchange", label: "Exchange Tokens", short: "CEX", group: "Alt", about: "Tokens issued by trading venues" },
  { id: "alt", label: "Other Altcoins", short: "ALT", group: "Alt", about: "Payments, utility and uncategorized alts" },
  { id: "meme", label: "Meme Tokens", short: "MEME", group: "Meme", about: "Community and meme-driven tokens" },
  { id: "stable", label: "Stablecoins", short: "STABLE", group: "Stable", about: "Tokens designed to hold a peg" },
  { id: "watch", label: "Unverified Watchlist", short: "WATCH", group: "Watch", about: "On record, but failed a trust check" },
];
const CATEGORY_BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]));
export function categoryInfo(id: CategoryId): Category {
  return CATEGORY_BY_ID.get(id) ?? CATEGORIES[7]!;
}
export function isCategoryId(value: unknown): value is CategoryId {
  return typeof value === "string" && CATEGORY_BY_ID.has(value as CategoryId);
}

const has = (tags: readonly string[], ...names: string[]) => names.some((n) => tags.includes(n));
const TOKEN_STANDARD = /(^erc20$|-token$|-token-|-ecosystem$)/;
const NATIVE_HINTS = ["proof-of-work", "proof-of-stake", "smart-contracts", "cryptocurrency", "platform", "mining", "masternode", "dpos"];

/** Large assets the provider leaves untagged. */
const KNOWN: Record<string, CategoryId> = {
  "usdc-usd-coin": "stable",
  "bnb-binance-coin": "layer1",
  "bnb-bnb": "layer1",
};

/** One category per token, by the provider's own tags. Earlier rules win. */
export function classify(tags: readonly string[], id = ""): CategoryId {
  const known = KNOWN[id];
  if (known) return known;
  if (has(tags, "stablecoin")) return "stable";
  if (tags.some((t) => t.includes("meme")) || has(tags, "pumpfun-ecosystem")) return "meme";
  if (has(tags, "layer-1-l1")) return "layer1";
  if (has(tags, "artificial-intelligence", "ai-agents")) return "ai";
  if (has(tags, "oracles", "layer-2-l2", "depin")) return "infra";
  if (has(tags, "real-world-assets-rwa", "tokenized-assets")) return "rwa";
  if (has(tags, "gaming", "play-to-earn-p2e", "metaverse", "nft-tokens")) return "gaming";
  if (has(tags, "defi", "decentralized-exchange-dex", "yield-farming", "lending-borrowing", "derivatives")) return "defi";
  if (has(tags, "exchange", "centralized-exchange-cex")) return "exchange";
  if (has(tags, "layer-2-l2", "depin", "oracle", "blockchain-service", "interoperability", "big-data-data-storage", "web3")) return "infra";
  if (!tags.some((t) => TOKEN_STANDARD.test(t)) && has(tags, ...NATIVE_HINTS)) return "layer1";
  return "alt";
}

export type TrustInput = {
  price: number;
  volume24h: number;
  marketCap: number;
  change24h: number;
  change7d: number;
  fromAthPercent: number;
  firstDataAt: string | null;
  lastUpdated: string | null;
  tags: readonly string[];
};
export type TrustGrade = "AAA" | "AA" | "A" | "B" | "U";
export type TrustCheck = { id: string; label: string; pass: boolean; detail: string };
export type Trust = { score: number; grade: TrustGrade; checks: TrustCheck[] };
/**
 * `verified` tokens pass every rule. Every identified token remains
 * listed, unverified (grade U) when a rule fails. Market anomalies never prove fraud.
 */
export type Screening =
  | { listed: true; verified: true; trust: Trust }
  | { listed: true; verified: false; reason: string; trust: Trust }
  | { listed: false; reason: string };

const DAY = 86_400_000;
const finite = (v: number) => Number.isFinite(v);
/** 0 at `low`, 1 at `high`, on a log scale. */
function logScale(value: number, low: number, high: number) {
  if (!(value > 0)) return 0;
  return Math.max(0, Math.min(1, Math.log(value / low) / Math.log(high / low)));
}
const usd = (v: number) => (v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}K` : `$${Math.round(Math.max(0, v))}`);

export function gradeFor(score: number): TrustGrade {
  return score >= 85 ? "AAA" : score >= 70 ? "AA" : score >= 55 ? "A" : "B";
}

/**
 * Rules decide market verification, never catalog membership or a scam verdict.
 * Liquidity 25, size 25, track record 20, stability 15, turnover health 15.
 */
export function screenToken(input: TrustInput, now: number): Screening {
  const quoteAge = input.lastUpdated ? (now - Date.parse(input.lastUpdated)) / 3_600_000 : NaN;
  const volume = finite(input.volume24h) && input.volume24h > 0 ? input.volume24h : 0;
  const turnover = finite(input.marketCap) && input.marketCap > 0 ? volume / input.marketCap : NaN;
  const warning = input.tags.includes("defunct") ? "defunct"
    : !finite(input.price) || input.price <= 0 ? "no-quote"
    : quoteAge > MAX_QUOTE_AGE_HOURS || quoteAge < 0 ? "stale-quote"
    : !finite(input.marketCap) || input.marketCap <= 0 ? "no-market-cap"
    : turnover > MAX_TURNOVER ? "wash-trading-pattern"
    : finite(input.change7d) && input.change7d <= -85 ? "price-collapse" : null;

  const ageDays = input.firstDataAt ? (now - Date.parse(input.firstDataAt)) / DAY : NaN;
  const liquidity = 25 * logScale(volume, MIN_DAILY_VOLUME_USD, 100_000_000);
  const size = 25 * logScale(input.marketCap, MIN_MARKET_CAP_USD, 10_000_000_000);
  const record = 20 * logScale(ageDays, MIN_AGE_DAYS, 5 * 365);
  const swing = Math.max(finite(input.change24h) ? Math.abs(input.change24h) / 40 : 0.5, finite(input.change7d) ? Math.abs(input.change7d) / 80 : 0.5);
  const drawdown = finite(input.fromAthPercent) ? Math.max(0, (-input.fromAthPercent - 60) / 39) : 0.5;
  const stability = 15 * Math.max(0, 1 - Math.min(1, swing) * 0.6 - Math.min(1, drawdown) * 0.4);
  // Healthy markets trade a small share of their value each day; extremes in either direction score lower.
  const turnoverHealth = 15 * (finite(turnover) ? (turnover > 1 ? Math.max(0, 1 - Math.log10(turnover)) : logScale(turnover, 0.0002, 0.01)) : 0);
  const score = Math.max(0, Math.min(100, Math.round(liquidity + size + record + stability + turnoverHealth)));

  const reason = warning ?? (!(volume >= MIN_DAILY_VOLUME_USD) ? "low-liquidity"
    : !(input.marketCap >= MIN_MARKET_CAP_USD) ? "low-market-cap"
    : ageDays < MIN_AGE_DAYS ? "too-new"
    : !finite(ageDays) || !finite(quoteAge) ? "unconfirmed-history"
    : score < MIN_TRUST_SCORE ? "low-trust-score" : null);

  const checks: TrustCheck[] = [
    { id: "liquidity", label: "Daily liquidity", pass: volume >= MIN_DAILY_VOLUME_USD, detail: `${usd(volume)} traded in 24h (minimum ${usd(MIN_DAILY_VOLUME_USD)})` },
    { id: "size", label: "Market size", pass: input.marketCap >= MIN_MARKET_CAP_USD, detail: `${usd(input.marketCap)} market cap (minimum ${usd(MIN_MARKET_CAP_USD)})` },
    { id: "record", label: "Track record", pass: ageDays >= 365, detail: finite(ageDays) ? `${ageDays >= 730 ? `${(ageDays / 365).toFixed(1)} years` : `${Math.round(ageDays)} days`} of price history` : "No price history on record" },
    { id: "turnover", label: "Turnover pattern", pass: turnover <= 1 && volume > 0, detail: finite(turnover) ? `${(turnover * 100).toFixed(1)}% of market cap traded daily; unusually high turnover is not proof of wash trading` : "Turnover unknown: market cap unreported" },
    { id: "stability", label: "Price stability", pass: swing < 0.5 && drawdown < 0.75, detail: `${finite(input.change7d) ? `${input.change7d.toFixed(1)}% in 7d` : "7d change unreported"}${finite(input.fromAthPercent) ? `, ${input.fromAthPercent.toFixed(0)}% from peak` : ""}` },
  ];
  if (reason) return { listed: true, verified: false, reason, trust: { score: Math.min(score, MIN_TRUST_SCORE - 1), grade: "U", checks } };
  return { listed: true, verified: true, trust: { score, grade: gradeFor(score), checks } };
}
