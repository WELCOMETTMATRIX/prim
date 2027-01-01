export type Contract = { address: string; network: string; type: string };
export type TokenIdentity = { id: string; name: string; symbol: string; type: string; network: string; contracts: Contract[]; links: { type: string; url: string }[]; source: string; fetchedAt: string };
export type NewsItem = { id: string; title: string; url: string; publishedAt: string | null; source: string };
export type NewsFeed = { items: NewsItem[]; fetchedAt: string; source: string; warning: string | null };
export type IntelEvent = { title: string; kind: string; token: string | null; evidence: string; at: number };
export function safePublicUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try { const u = new URL(value); return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password ? u.href : null; } catch { return null; }
}
export function normalizeIdentity(row: Record<string, unknown>): TokenIdentity {
  const contracts: Contract[] = [];
  for (const c of Array.isArray(row['contracts']) ? row['contracts'] : []) {
    if (c && typeof c.contract === 'string' && c.contract) contracts.push({ address: c.contract, network: typeof c.platform === 'string' ? c.platform : 'Unreported network', type: typeof c.type === 'string' ? c.type : 'token' });
  }
  if (!contracts.length && typeof row['contract'] === 'string' && row['contract']) contracts.push({ address: row['contract'], network: String(row['platform'] ?? 'Unreported network'), type: 'token' });
  const links: TokenIdentity['links'] = [];
  const add = (type: string, value: unknown) => { const url = safePublicUrl(value); if (url && !links.some(l => l.url === url)) links.push({ type, url }); };
  for (const [type, urls] of Object.entries((row['links'] ?? {}) as Record<string, unknown>)) if (Array.isArray(urls)) urls.forEach(url => add(type, url));
  for (const l of Array.isArray(row['links_extended']) ? row['links_extended'] : []) if (l) add(String(l.type ?? 'link'), l.url);
  const type = String(row['type'] ?? 'unknown');
  return { id: String(row['id'] ?? ''), name: String(row['name'] ?? ''), symbol: String(row['symbol'] ?? ''), type, network: type === 'coin' ? String(row['name'] ?? 'Native blockchain') : contracts.map(c => c.network).filter((v,i,a) => a.indexOf(v) === i).join(', ') || 'Not reported by provider', contracts, links, source: 'CoinPaprika', fetchedAt: new Date().toISOString() };
}
export function analyzeHeadline(item: NewsItem, tokens: { id: string; name: string; symbol: string }[]): IntelEvent {
  const text = item.title.toLowerCase();
  const match = tokens.find(t => t.name.length >= 4 && new RegExp(`\\b${t.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(text));
  const risk = /\b(hack|exploit|breach|fraud|lawsuit|liquidation)\b/.test(text);
  const development = /\b(launch|upgrade|approval|adoption|partnership)\b/.test(text);
  return { title: item.title, token: match?.id ?? null, kind: risk ? 'Risk keyword' : development ? 'Development keyword' : 'News indexed', evidence: `${item.source} · ${match ? `Name match: ${match.name}` : 'Market-wide / no exact name match'} · headline rules, not a prediction`, at: Date.now() };
}
