/** Pure, deterministic market analytics. Every output is derived from real price series. */

export type Scenario = {
  side: "bull" | "bear";
  probability: number; // 0..1, from historical analogue outcomes
  confidence: number; // 0..1, from sample size and analogue similarity
  expectedMove: number; // median forward return of supporting analogues (%)
  samples: number;
  evidence: string[];
  invalidation: string;
};

export type Analysis = {
  at: number;
  rsi: number | null;
  hourlyVol: number; // stdev of hourly returns (%)
  trend24: number; // % change across last 24 points
  clv: number; // close location in 24h range, -1..1
  breakout: "up" | "down" | null;
  consolidation: boolean;
  squeeze: boolean;
  regime: "accumulation" | "distribution" | "neutral";
  volToMcap: number | null;
  patterns: string[];
  scenarios: Scenario[];
};

const fin = (n: number) => Number.isFinite(n);

export function returns(series: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < series.length; i++) {
    const a = series[i - 1] ?? 0;
    const b = series[i] ?? 0;
    if (a > 0 && b > 0) out.push((b / a - 1) * 100);
  }
  return out;
}

export function stdev(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = xs.reduce((s, x) => s + x, 0) / xs.length;
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}

/** Wilder RSI. */
export function rsi(series: number[], period = 14): number | null {
  if (series.length <= period) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = (series[i] ?? 0) - (series[i - 1] ?? 0);
    if (d >= 0) gain += d; else loss -= d;
  }
  gain /= period; loss /= period;
  for (let i = period + 1; i < series.length; i++) {
    const d = (series[i] ?? 0) - (series[i - 1] ?? 0);
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
  }
  if (loss === 0) return gain === 0 ? 50 : 100;
  return 100 - 100 / (1 + gain / loss);
}

/** Bollinger band width as % of the mean over a window ending at `end`. */
function bandWidth(series: number[], end: number, n = 20): number {
  const w = series.slice(Math.max(0, end - n), end);
  const m = w.reduce((s, x) => s + x, 0) / (w.length || 1);
  return m > 0 ? (4 * stdev(w)) / m : 0;
}

/** z-normalised returns of a window, used as a pattern fingerprint. */
export function fingerprint(series: number[], start: number, len: number): number[] | null {
  const r = returns(series.slice(start, start + len + 1));
  if (r.length !== len) return null;
  const s = stdev(r) || 1;
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  return r.map((x) => (x - m) / s);
}

const dist = (a: number[], b: number[]) => Math.sqrt(a.reduce((s, x, i) => s + (x - (b[i] ?? 0)) ** 2, 0) / a.length);

export type Analogue = { source: string; distance: number; forward: number };

/**
 * k-nearest historical analogues: compares the latest `win` hours with every
 * earlier window in this token's history and in peer tokens' histories, and
 * returns what happened `horizon` hours afterwards.
 */
export function findAnalogues(
  series: number[],
  library: { id: string; series: number[] }[],
  win = 12,
  horizon = 6,
  k = 16,
): Analogue[] {
  const target = fingerprint(series, series.length - win - 1, win);
  if (!target) return [];
  const cands: Analogue[] = [];
  const scan = (id: string, s: number[], limit: number) => {
    for (let st = 0; st + win + horizon < limit; st += 2) {
      const fp = fingerprint(s, st, win);
      if (!fp) continue;
      const now = s[st + win] ?? 0;
      const fut = s[st + win + horizon] ?? 0;
      if (now <= 0 || fut <= 0) continue;
      cands.push({ source: id, distance: dist(target, fp), forward: (fut / now - 1) * 100 });
    }
  };
  scan("self", series, series.length - win - 1);
  for (const p of library) scan(p.id, p.series, p.series.length);
  cands.sort((a, b) => a.distance - b.distance);
  return cands.slice(0, k);
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length ? (s.length % 2 ? s[m] ?? 0 : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2) : 0;
};

export function buildScenarios(series: number[], analogues: Analogue[]): Scenario[] {
  if (analogues.length < 6) return [];
  const w = analogues.map((a) => 1 / (0.15 + a.distance));
  const tw = w.reduce((s, x) => s + x, 0);
  const pUp = analogues.reduce((s, a, i) => s + (a.forward > 0 ? w[i] ?? 0 : 0), 0) / tw;
  // Laplace-smoothed so small samples never claim certainty.
  const n = analogues.length;
  const prob = (pUp * n + 1) / (n + 2);
  const avgDist = analogues.reduce((s, a) => s + a.distance, 0) / n;
  const conf = Math.max(0.05, Math.min(0.9, (n / (n + 8)) * Math.exp(-avgDist * 0.9)));
  const recent = series.slice(-24);
  const lo = Math.min(...recent);
  const hi = Math.max(...recent);
  const ups = analogues.filter((a) => a.forward > 0).map((a) => a.forward);
  const downs = analogues.filter((a) => a.forward <= 0).map((a) => a.forward);
  const peers = new Set(analogues.map((a) => a.source).filter((s) => s !== "self")).size;
  const selfN = analogues.filter((a) => a.source === "self").length;
  const fmt = (v: number) => (v >= 1 ? v.toFixed(2) : v.toPrecision(4));
  const base = [`${n} closest 12h analogues (${selfN} own history, ${n - selfN} from ${peers} peer tokens)`, `Mean pattern distance ${avgDist.toFixed(2)}σ`];
  return [
    { side: "bull", probability: prob, confidence: conf, expectedMove: median(ups.length ? ups : [0]), samples: ups.length, evidence: [...base, `${ups.length}/${n} analogues rose over the next 6h`], invalidation: `Close below 24h low $${fmt(lo)}` },
    { side: "bear", probability: 1 - prob, confidence: conf, expectedMove: median(downs.length ? downs : [0]), samples: downs.length, evidence: [...base, `${downs.length}/${n} analogues fell over the next 6h`], invalidation: `Close above 24h high $${fmt(hi)}` },
  ];
}

export function analyze(
  series: number[],
  opts: { price: number; volume: number; marketCap: number; library: { id: string; series: number[] }[]; now: number },
): Analysis | null {
  const s = series.filter((x) => fin(x) && x > 0);
  if (s.length < 30) return null;
  if (opts.price > 0) s.push(opts.price);
  const r = returns(s);
  const hourlyVol = stdev(r.slice(-72));
  const last24 = s.slice(-25);
  const lo = Math.min(...last24);
  const hi = Math.max(...last24);
  const price = s[s.length - 1] ?? 0;
  const prior = s.slice(-49, -1);
  const pHi = Math.max(...prior);
  const pLo = Math.min(...prior);
  const breakout = price > pHi * 1.002 ? "up" : price < pLo * 0.998 ? "down" : null;
  const rangePct = lo > 0 ? ((hi - lo) / lo) * 100 : 0;
  const consolidation = !breakout && rangePct < Math.max(1.2, hourlyVol * 3);
  const widths: number[] = [];
  for (let e = 20; e <= s.length; e += 2) widths.push(bandWidth(s, e));
  const cur = bandWidth(s, s.length);
  const squeeze = widths.length > 10 && widths.filter((w) => w < cur).length / widths.length < 0.15;
  const clv = hi > lo ? ((price - lo) - (hi - price)) / (hi - lo) : 0;
  const trend24 = ((price / (last24[0] ?? price)) - 1) * 100;
  const volToMcap = opts.marketCap > 0 ? opts.volume / opts.marketCap : null;
  const heavy = volToMcap != null && volToMcap > 0.12;
  const regime = heavy && clv > 0.4 && trend24 > -1 ? "accumulation" : heavy && clv < -0.4 && trend24 < 1 ? "distribution" : "neutral";
  const R = rsi(s);
  const patterns: string[] = [];
  if (breakout === "up") patterns.push(`Breakout above 48h high ($${pHi.toPrecision(5)})`);
  if (breakout === "down") patterns.push(`Breakdown below 48h low ($${pLo.toPrecision(5)})`);
  if (consolidation) patterns.push(`Consolidating in ${rangePct.toFixed(2)}% 24h range`);
  if (squeeze) patterns.push("Volatility squeeze: band width in bottom 15% of 7d");
  if (R != null && R > 70) patterns.push(`Overbought RSI ${R.toFixed(0)}`);
  if (R != null && R < 30) patterns.push(`Oversold RSI ${R.toFixed(0)}`);
  if (regime !== "neutral") patterns.push(`${regime === "accumulation" ? "Accumulation" : "Distribution"}: vol/mcap ${(volToMcap! * 100).toFixed(1)}%, closing ${regime === "accumulation" ? "high" : "low"} in range`);
  const scenarios = buildScenarios(s, findAnalogues(s, opts.library));
  return { at: opts.now, rsi: R, hourlyVol, trend24, clv, breakout, consolidation, squeeze, regime, volToMcap, patterns, scenarios };
}

/** Live-tick anomaly: how many hourly sigmas the move since `ref` represents, scaled by elapsed time. */
export function moveSigma(ref: number, now: number, elapsedMs: number, hourlyVol: number): number {
  if (ref <= 0 || now <= 0 || hourlyVol <= 0) return 0;
  const move = (now / ref - 1) * 100;
  const hours = Math.max(elapsedMs / 3_600_000, 1 / 60);
  return move / (hourlyVol * Math.sqrt(hours));
}

/** Paper portfolio that follows resolved swarm predictions: each call stakes `frac` of equity in the predicted direction. */
export function paperEquity(preds: { t: number; pUp: number; outcome?: number }[], start = 10_000, frac = 0.1) {
  const done = preds.filter((p) => p.outcome != null).sort((a, b) => a.t - b.t);
  let eq = start; const curve = [{ t: done[0]?.t ?? 0, eq }];
  for (const p of done) {
    const dir = p.pUp > 0.5 ? 1 : -1;
    eq += eq * frac * dir * ((p.outcome ?? 0) / 100);
    curve.push({ t: p.t, eq });
  }
  return { equity: eq, pnl: eq - start, curve, trades: done.length };
}

/** User-defined device alert rule. `base` is the price when the rule was created (for % move rules). */
export type UserRule = { id: string; tokenId: string; symbol: string; kind: "above" | "below" | "move" | "spider"; value: number; base: number; created: number; firedAt?: number; repeat?: boolean };

/** True when a price rule's condition is met. Spider rules are evaluated by the engine on spider alerts. */
export function ruleHit(r: Pick<UserRule, "kind" | "value" | "base">, price: number): boolean {
  if (!(price > 0)) return false;
  if (r.kind === "above") return price >= r.value;
  if (r.kind === "below") return price <= r.value;
  if (r.kind === "move") return r.base > 0 && Math.abs(price / r.base - 1) * 100 >= r.value;
  return false;
}
