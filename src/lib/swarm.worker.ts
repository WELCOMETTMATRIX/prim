import { analyze } from './intel/indicators';
import { analyzeHeadline, type NewsItem, type IntelEvent } from './engine-data';
type Coin = { id: string; name: string; symbol: string; price: number; change: number; volume: number; marketCap: number };
let tokens: Coin[] = [];
let processed = 0;
let events: IntelEvent[] = [];
const seen = new Set<string>();
self.onmessage = (message: MessageEvent<{ type: string; tokens?: Coin[]; news?: NewsItem[]; id?: string; history?: number[] }>) => {
  const start = performance.now(); const data = message.data;
  let jobs = 0;
  if (data.type === 'market' && data.tokens) {
    tokens = data.tokens;
    // One pass per provider refresh, not one timer per spider. Invalid quotes stay unknown.
    events = [...events.filter(e => e.kind !== "Reported movement"), ...tokens.filter(t => Number.isFinite(t.change) && Math.abs(t.change) >= 10).slice(0, 12).map(t => ({ title: `${t.symbol} ${t.change > 0 ? '+' : ''}${t.change.toFixed(2)}% / 24H`, token: t.id, kind: 'Reported movement', evidence: 'CoinPaprika 24h percentage; not an intraday anomaly or prediction', at: Date.now() }))];
    jobs += tokens.length;
  }
  if (data.type === 'news') {
    for (const item of (data.news ?? []).slice(0, 40)) {
      if (seen.has(item.id)) continue;
      seen.add(item.id); events.unshift(analyzeHeadline(item, tokens)); jobs++;
    }
    if (seen.size > 200) for (const key of [...seen].slice(0, seen.size - 200)) seen.delete(key);
  }
  if (data.type === 'history' && data.history && data.id) {
    const token = tokens.find(t => t.id === data.id);
    if (token && data.history.length >= 24) {
      const result = analyze(data.history.slice(-168), { price: token.price, volume: token.volume, marketCap: token.marketCap, library: [], now: Date.now() });
      if (result) events.unshift({ title: `${token.symbol} · RSI ${result.rsi?.toFixed(1) ?? 'unknown'} · ${result.regime}`, token: token.id, kind: 'Original indicators', evidence: 'Real hourly provider samples · '+ (result.patterns.join(' · ') || 'No pattern detected') + ' · not financial advice', at: Date.now() });
      jobs++;
    }
  }
  events = events.slice(0, 24); processed += jobs;
  self.postMessage({ assigned: tokens.length, processed, batchJobs: jobs, batchMs: performance.now() - start, events, at: Date.now() });
};
