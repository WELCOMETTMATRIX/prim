import { XMLParser } from "fast-xml-parser";
import { normalizeIdentity, safePublicUrl, type NewsItem } from "./engine-data";

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Accept, Content-Type",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};
export const json = (data: unknown, status = 200) => Response.json(data, { status, headers: CORS });
export const options = () => new Response(null, { status: 204, headers: CORS });

export async function provider(path: string) {
  const r = await fetch(`https://api.coinpaprika.com/v1${path}`, { signal: AbortSignal.timeout(12_000), headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error(r.status === 429 ? "CoinPaprika request limit reached" : "CoinPaprika unavailable");
  return r.json();
}
export async function identity(id: string) {
  return normalizeIdentity(await provider(`/coins/${id}`));
}

const FEEDS = [
  { source: "CoinDesk", url: "https://www.coindesk.com/arc/outboundfeeds/rss/" },
  { source: "Cointelegraph", url: "https://cointelegraph.com/rss" },
  { source: "Decrypt", url: "https://decrypt.co/feed" },
] as const;

async function readFeed(feed: (typeof FEEDS)[number]): Promise<NewsItem[]> {
  const r = await fetch(feed.url, { signal: AbortSignal.timeout(8_000), headers: { Accept: "application/rss+xml, application/xml, text/xml" } });
  if (!r.ok) throw new Error(`${feed.source} feed unavailable`);
  const body = await r.text();
  if (body.length > 2_000_000) throw new Error(`${feed.source} feed exceeds safe size`);
  const parsed = new XMLParser({ processEntities: false, ignoreAttributes: true }).parse(body);
  const rows = parsed?.rss?.channel?.item;
  return (Array.isArray(rows) ? rows : rows ? [rows] : []).slice(0, 30).flatMap((row: Record<string, unknown>) => {
    const url = safePublicUrl(row["link"]);
    const title = typeof row["title"] === "string"
      ? row["title"].replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").replace(/&#0?39;|&apos;|&#8217;|&#8216;/g, "'").replace(/&quot;|&#8220;|&#8221;/g, '"').replace(/<[^>]*>/g, "").trim().slice(0, 300)
      : "";
    if (!url || !title) return [];
    const date = Date.parse(String(row["pubDate"] ?? ""));
    return [{ id: url, title, url, source: feed.source, publishedAt: Number.isFinite(date) ? new Date(date).toISOString() : null }];
  });
}

/** Headlines from every reachable feed; one failing publisher never empties the stream. */
export async function news() {
  const results = await Promise.allSettled(FEEDS.map(readFeed));
  const items = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    .sort((a, b) => Date.parse(b.publishedAt ?? "") - Date.parse(a.publishedAt ?? "") || 0)
    .slice(0, 40);
  const online = FEEDS.filter((_, i) => results[i]?.status === "fulfilled").map((f) => f.source);
  if (!online.length) throw new Error("News feeds unavailable");
  return {
    items, source: `${online.join(", ")} RSS`, fetchedAt: new Date().toISOString(),
    warning: items.length ? (online.length < FEEDS.length ? `Unavailable now: ${FEEDS.filter((f) => !online.includes(f.source)).map((f) => f.source).join(", ")}` : null) : "No headlines supplied",
  };
}

export async function guarded(run: () => Promise<unknown>) {
  try {
    return json(await run());
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Public provider unavailable", data: null, fetchedAt: new Date().toISOString() }, 502);
  }
}
