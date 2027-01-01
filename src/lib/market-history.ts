export const CHART_RANGES = ["24H", "7D", "30D", "1Y", "ALL"] as const;
export type ChartRange = (typeof CHART_RANGES)[number];
export type HistoryAsset = { id: string; name: string; symbol: string };
export type CandlePoint = { time: number; open: number; high: number; low: number; close: number; volume?: number };
export type LinePoint = { time: number; value: number; volume?: number };
export type ProfessionalHistory = {
  kind: "candles" | "line";
  candles: CandlePoint[];
  points: LinePoint[];
  volumes?: LinePoint[];
  source: string;
  complete: boolean;
  note?: string;
};

const BINANCE = "https://api.binance.com/api/v3/klines";
const GECKO = "https://api.coingecko.com/api/v3";
const PAPRIKA = "https://api.coinpaprika.com/v1";

// Symbol-only exchange matching is unsafe: unrelated assets can share a ticker.
// These provider identities have an explicitly verified Binance spot pair.
const BINANCE_PAIRS: Record<string, string> = {
  "btc-bitcoin": "BTCUSDT",
  "eth-ethereum": "ETHUSDT",
  "bnb-binance-coin": "BNBUSDT",
  "sol-solana": "SOLUSDT",
  "xrp-xrp": "XRPUSDT",
  "doge-dogecoin": "DOGEUSDT",
  "ada-cardano": "ADAUSDT",
  "link-chainlink": "LINKUSDT",
  "ltc-litecoin": "LTCUSDT",
  "bch-bitcoin-cash": "BCHUSDT",
  "avax-avalanche": "AVAXUSDT",
  "dot-polkadot": "DOTUSDT",
  "uni-uniswap": "UNIUSDT",
  "aave-new": "AAVEUSDT",
  "pepe-pepe": "PEPEUSDT",
  "shib-shiba-inu": "SHIBUSDT",
  "near-near-protocol": "NEARUSDT",
  "etc-ethereum-classic": "ETCUSDT",
};

async function readJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const deadline = AbortSignal.timeout(12_000);
  const response = await fetch(url, { signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
  if (!response.ok) throw new Error(response.status === 429 ? "Public provider rate limit reached" : `Provider responded with ${response.status}`);
  return response.json();
}

function finite(value: unknown) {
  if (value == null || value === "" || typeof value === "boolean") return Number.NaN;
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : Number.NaN;
}

function chronological<T extends { time: number }>(points: T[]): T[] {
  return [...new Map(points.map((point) => [point.time, point])).values()].sort((a, b) => a.time - b.time);
}

function volumeField(value: number) {
  return Number.isFinite(value) && value >= 0 ? { volume: value } : {};
}

export function parseBinanceKlines(rows: unknown): CandlePoint[] {
  if (!Array.isArray(rows)) return [];
  return chronological(rows.flatMap((row): CandlePoint[] => {
    if (!Array.isArray(row) || row.length < 8) return [];
    const time = finite(row[0]) / 1000;
    const open = finite(row[1]);
    const high = finite(row[2]);
    const low = finite(row[3]);
    const close = finite(row[4]);
    const volume = finite(row[7]);
    if (![time, open, high, low, close].every(Number.isFinite) || time <= 0 || open <= 0 || close <= 0 || high < Math.max(open, close) || low > Math.min(open, close) || low <= 0) return [];
    return [{ time: Math.floor(time), open, high, low, close, ...volumeField(volume) }];
  }));
}

export function parseGeckoOhlc(rows: unknown): CandlePoint[] {
  if (!Array.isArray(rows)) return [];
  return chronological(rows.flatMap((row): CandlePoint[] => {
    if (!Array.isArray(row) || row.length < 5) return [];
    const time = finite(row[0]) / 1000;
    const open = finite(row[1]);
    const high = finite(row[2]);
    const low = finite(row[3]);
    const close = finite(row[4]);
    if (![time, open, high, low, close].every(Number.isFinite) || time <= 0 || open <= 0 || close <= 0 || high < Math.max(open, close) || low > Math.min(open, close) || low <= 0) return [];
    return [{ time: Math.floor(time), open, high, low, close }];
  }));
}

export function parseGeckoVolumes(rows: unknown): LinePoint[] {
  if (!rows || typeof rows !== "object") return [];
  const volumes = (rows as Record<string, unknown>)["total_volumes"];
  if (!Array.isArray(volumes)) return [];
  return chronological(volumes.flatMap((row): LinePoint[] => {
    if (!Array.isArray(row) || row.length < 2) return [];
    const time = finite(row[0]) / 1000;
    const value = finite(row[1]);
    if (!Number.isFinite(time) || time <= 0 || !Number.isFinite(value) || value < 0) return [];
    return [{ time: Math.floor(time), value }];
  }));
}

export function parsePaprikaLine(rows: unknown): LinePoint[] {
  if (!Array.isArray(rows)) return [];
  return chronological(rows.flatMap((row): LinePoint[] => {
    if (!row || typeof row !== "object") return [];
    const record = row as Record<string, unknown>;
    const time = Date.parse(String(record["timestamp"] ?? "")) / 1000;
    const value = finite(record["price"]);
    const volume = finite(record["volume_24h"]);
    if (!Number.isFinite(time) || time <= 0 || !Number.isFinite(value) || value <= 0) return [];
    return [{ time: Math.floor(time), value, ...volumeField(volume) }];
  }));
}

export function parsePaprikaOhlc(rows: unknown): CandlePoint[] {
  if (!Array.isArray(rows)) return [];
  return chronological(rows.flatMap((row): CandlePoint[] => {
    if (!row || typeof row !== "object") return [];
    const record = row as Record<string, unknown>;
    const time = Date.parse(String(record["time_open"] ?? "")) / 1000;
    const open = finite(record["open"]);
    const high = finite(record["high"]);
    const low = finite(record["low"]);
    const close = finite(record["close"]);
    const volume = finite(record["volume"]);
    if (![time, open, high, low, close].every(Number.isFinite) || time <= 0 || open <= 0 || close <= 0 || high < Math.max(open, close) || low > Math.min(open, close) || low <= 0) return [];
    return [{ time: Math.floor(time), open, high, low, close, ...volumeField(volume) }];
  }));
}

function binanceConfig(range: ChartRange) {
  if (range === "24H") return { interval: "1h", limit: 24, duration: 24 * 3_600_000 };
  if (range === "7D") return { interval: "4h", limit: 42, duration: 7 * 86_400_000 };
  if (range === "30D") return { interval: "1d", limit: 30, duration: 30 * 86_400_000 };
  return { interval: "1d", limit: range === "ALL" ? 1000 : 365, duration: 365 * 86_400_000 };
}

async function loadBinance(asset: HistoryAsset, range: ChartRange, signal?: AbortSignal): Promise<ProfessionalHistory> {
  const pair = BINANCE_PAIRS[asset.id];
  if (!pair) throw new Error("No identity-verified exchange pair");
  const config = binanceConfig(range);
  const byTime = new Map<number, CandlePoint>();
  let startTime = range === "ALL" ? 0 : Date.now() - config.duration;
  let complete = true;
  const pages = range === "ALL" ? 8 : 1;
  for (let page = 0; page < pages; page += 1) {
    const query = new URLSearchParams({ symbol: pair, interval: config.interval, limit: String(config.limit), startTime: String(startTime) });
    const raw = await readJson(`${BINANCE}?${query}`, signal);
    const candles = parseBinanceKlines(raw);
    if (!candles.length) break;
    candles.forEach((candle) => byTime.set(candle.time, candle));
    const last = candles.at(-1);
    if (range !== "ALL" || candles.length < config.limit || !last) {
      complete = candles.length < config.limit || range !== "ALL";
      break;
    }
    startTime = last.time * 1000 + 1;
    if (startTime >= Date.now() - 86_400_000) break;
    if (page === pages - 1) complete = false;
  }
  const candles = [...byTime.values()].sort((a, b) => a.time - b.time);
  if (!candles.length) throw new Error("No exchange candles");
  return {
    kind: "candles",
    candles,
    points: [],
    source: `Binance · ${pair.slice(0, -4)}/USDT`,
    complete,
    ...(complete ? {} : { note: "The chart shows the complete public response available within the pagination limit." }),
  };
}

type GeckoCoin = { id: string; symbol: string; name: string };
let geckoCache: GeckoCoin[] | undefined;
let geckoPending: Promise<GeckoCoin[]> | undefined;

function normalizedIdentity(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function matchGeckoCoin(asset: HistoryAsset, coins: GeckoCoin[]): string | undefined {
  const name = normalizedIdentity(asset.name);
  const symbol = normalizedIdentity(asset.symbol);
  const matches = coins.filter((coin) => normalizedIdentity(coin.name) === name && normalizedIdentity(coin.symbol) === symbol);
  if (matches.length === 1) return matches[0]?.id;
  const providerSuffix = asset.id.split("-").slice(1).join("-");
  return matches.find((coin) => coin.id === asset.id || coin.id === providerSuffix)?.id;
}

async function loadGeckoCoins(signal?: AbortSignal) {
  if (geckoCache) return geckoCache;
  if (!geckoPending) {
    geckoPending = readJson(`${GECKO}/coins/list?include_platform=false`, signal).then((rows) => {
      if (!Array.isArray(rows)) throw new Error("Invalid token registry");
      return rows.filter((row): row is GeckoCoin => Boolean(row && typeof row.id === "string" && typeof row.symbol === "string" && typeof row.name === "string"));
    });
  }
  try {
    const coins = await geckoPending;
    geckoCache = coins;
    return coins;
  } catch (error) {
    geckoPending = undefined;
    throw error;
  }
}

async function loadGecko(asset: HistoryAsset, range: ChartRange, signal?: AbortSignal): Promise<ProfessionalHistory> {
  const coins = await loadGeckoCoins(signal);
  const id = matchGeckoCoin(asset, coins);
  if (!id) throw new Error("No verified token identity match");
  const days = range === "24H" ? 1 : range === "7D" ? 7 : range === "30D" ? 30 : 365;
  const encodedId = encodeURIComponent(id);
  const [ohlcRows, marketRows] = await Promise.all([
    readJson(`${GECKO}/coins/${encodedId}/ohlc?vs_currency=usd&days=${days}`, signal),
    readJson(`${GECKO}/coins/${encodedId}/market_chart?vs_currency=usd&days=${days}`, signal).catch((error) => {
      if (signal?.aborted) throw error;
      return null;
    }),
  ]);
  const candles = parseGeckoOhlc(ohlcRows);
  if (!candles.length) throw new Error("No public candles");
  const volumes = parseGeckoVolumes(marketRows);
  return {
    kind: "candles",
    candles,
    points: [],
    ...(volumes.length ? { volumes } : {}),
    source: "CoinGecko · identity-matched OHLC",
    complete: range !== "ALL",
    note: range === "ALL"
      ? "CoinGecko’s public feed limits this ALL view to the past 365 days. No older values are invented."
      : "Provider-generated OHLC intervals; volume uses the matching public market series.",
  };
}

async function loadPaprika(asset: HistoryAsset, range: ChartRange, signal?: AbortSignal): Promise<ProfessionalHistory> {
  const hours = range === "24H" ? 23 : range === "7D" ? 7 * 24 : range === "30D" ? 30 * 24 : 365 * 24 - 1;
  const start = new Date(Date.now() - hours * 3_600_000).toISOString();
  const interval = range === "24H" ? "1h" : "24h";
  let partial = false;
  let rows: unknown;
  try {
    rows = await readJson(`${PAPRIKA}/tickers/${encodeURIComponent(asset.id)}/historical?start=${encodeURIComponent(start)}&interval=${interval}`, signal);
  } catch (error) {
    if (signal?.aborted || range === "24H") throw error;
    partial = true;
    const recent = new Date(Date.now() - 23 * 3_600_000).toISOString();
    rows = await readJson(`${PAPRIKA}/tickers/${encodeURIComponent(asset.id)}/historical?start=${encodeURIComponent(recent)}&interval=1h`, signal);
  }
  const points = parsePaprikaLine(rows);
  if (!points.length) throw new Error("No public price history");
  const complete = range !== "ALL" && !partial;
  return {
    kind: "line",
    candles: [],
    points,
    source: "CoinPaprika · sampled prices",
    complete,
    note: partial ? "Only the latest day is accessible on this public plan. This is partial coverage, not the requested full window. Volume is rolling 24h."
      : range === "ALL"
      ? "The public plan provides the latest 365 days only; this is not the token’s complete lifetime."
      : "Sampled prices, not exchange candles. Volume is the reported rolling 24-hour value.",
  };
}

async function loadPaprikaToday(asset: HistoryAsset, range: ChartRange, signal?: AbortSignal): Promise<ProfessionalHistory> {
  if (range !== "24H") throw new Error("Current-day candles only apply to 24H");
  const rows = await readJson(`${PAPRIKA}/coins/${encodeURIComponent(asset.id)}/ohlcv/today/`, signal);
  const candles = parsePaprikaOhlc(rows);
  if (!candles.length) throw new Error("No current-day candle");
  return {
    kind: "candles",
    candles,
    points: [],
    source: "CoinPaprika · current-day OHLC",
    complete: false,
    note: "One real current-day provider candle. Intraday history is unavailable, so no additional candles are invented.",
  };
}

export function historyRefreshMs(range: ChartRange) {
  return range === "24H" ? 30_000 : 120_000;
}

export async function loadProfessionalHistory(asset: HistoryAsset, range: ChartRange, signal?: AbortSignal): Promise<ProfessionalHistory> {
  // Give genuine candles a short preference window; sampled lines remain a prompt fallback.
  const sampledFallback = loadPaprika(asset, range, signal).then(async (history) => {
    await new Promise((resolve) => setTimeout(resolve, 750));
    return history;
  });
  try {
    return await Promise.any([loadBinance, loadGecko].map(loader => loader(asset, range, signal)).concat(sampledFallback));
  } catch (error) {
    if (signal?.aborted) throw error;
    try {
      return await loadPaprikaToday(asset, range, signal);
    } catch {
      if (signal?.aborted) throw signal.reason;
      throw new Error(`No public ${range} history is available for ${asset.name}. This listing remains in the network, but the providers have not supplied chart samples. Try another window or retry later; no prices are invented.`);
    }
  }
}

export function historyCoverage(history: ProfessionalHistory) {
  const first = history.candles[0]?.time ?? history.points[0]?.time;
  const last = history.candles.at(-1)?.time ?? history.points.at(-1)?.time;
  if (!first || !last) return "No dated samples";
  const format = (time: number) => new Date(time * 1000).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
  return `${format(first)} — ${format(last)} · ${history.candles.length || history.points.length} SAMPLES`;
}
