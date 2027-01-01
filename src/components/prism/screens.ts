import type { NewsFeed } from "@/lib/engine-data";
import { formatPrice, type MarketAsset } from "@/lib/market-model";
import type { BaseState, SwarmSim } from "@/lib/swarm-sim";
import { categoryInfo } from "@/lib/trust";
import type { Screening } from "@/lib/token-catalog";
import type { Zone } from "@/lib/world-layout";
import { MONO, SANS, SCENE } from "./scene-palette";

export type NodeRow = { id: string; name: string; endpoint: string; ok: boolean; blockHeight: number | null; gasGwei: number | null; latencyMs: number | null };
export type NetworkFeed = { fetchedAt: string; online: number; total: number; nodes: NodeRow[] };

const REASONS: Record<string, string> = {
  "low-liquidity": "under $25K daily volume", "low-market-cap": "market cap under $1M", "too-new": "under 30 days old",
  "low-trust-score": "trust score under 40", "stale-quote": "stale quote", "no-quote": "no quote",
  "wash-trading-pattern": "unusually high turnover (not proof of wash trading)", "price-collapse": "price collapse", defunct: "defunct", "no-market-cap": "no market cap", "unconfirmed-history": "no price history on record",
};
export const reasonLabel = (reason: string) => REASONS[reason] ?? reason;

function frame(c: CanvasRenderingContext2D, w: number, h: number, accent: string) {
  c.fillStyle = SCENE.screen; c.fillRect(0, 0, w, h);
  c.strokeStyle = accent; c.lineWidth = 3; c.strokeRect(10, 10, w - 20, h - 20);
  c.textBaseline = "alphabetic"; c.textAlign = "left";
}

/** A zone base: what its spiders are fetching and what they last brought back. */
export function drawBaseScreen(c: CanvasRenderingContext2D, zone: Zone, base: BaseState, spiders: number, assets: MarketAsset[], linked: boolean) {
  const W = 1024, H = 640, info = categoryInfo(zone.category);
  frame(c, W, H, SCENE.gold);
  c.fillStyle = SCENE.goldBright; c.font = `600 24px ${MONO}`;
  c.fillText(`SWARM BASE  /  ${info.group.toUpperCase()}  /  ${info.short}`, 40, 62);
  c.textAlign = "right"; c.fillStyle = linked ? SCENE.mint : SCENE.amber;
  c.fillText(linked ? "● CABLE LIVE" : "○ AWAITING FEED", W - 40, 62);
  c.textAlign = "left"; c.fillStyle = SCENE.white; c.font = `600 62px ${SANS}`;
  c.fillText(info.label, 38, 136, W - 80);
  const stats: [string, string][] = [["CHIPS", String(zone.count)], ["SPIDERS", String(spiders)], ["QUEUED", String(base.queued)], ["COLLECTED", base.delivered.toLocaleString("en-US")]];
  stats.forEach(([label, value], i) => {
    const x = 40 + i * 240;
    c.fillStyle = SCENE.silkDim; c.font = `500 20px ${MONO}`; c.fillText(label, x, 190);
    c.fillStyle = SCENE.white; c.font = `600 44px ${MONO}`; c.fillText(value, x, 238, 220);
  });
  c.fillStyle = SCENE.goldBright; c.font = `600 20px ${MONO}`;
  c.fillText("LATEST SAMPLES CARRIED BACK", 40, 296);
  c.fillStyle = "rgba(201,214,216,0.18)"; c.fillRect(40, 308, W - 80, 2);
  if (!base.readings.length) {
    c.fillStyle = SCENE.silkDim; c.font = `500 26px ${SANS}`;
    c.fillText(linked ? "Spiders are on their way to the chips." : "Waiting for the first work order from the core.", 40, 362);
  }
  base.readings.slice(0, 5).forEach((reading, i) => {
    const asset = assets[reading.token];
    if (!asset) return;
    const y = 356 + i * 54;
    c.textAlign = "left"; c.fillStyle = SCENE.white; c.font = `600 30px ${SANS}`;
    c.fillText(asset.symbol.slice(0, 10), 40, y, 200);
    c.fillStyle = SCENE.silk; c.font = `500 28px ${MONO}`; c.textAlign = "right";
    c.fillText(formatPrice(reading.price), 560, y, 300);
    const ok = Number.isFinite(reading.change);
    c.fillStyle = !ok ? SCENE.silkDim : reading.change >= 0 ? SCENE.mint : SCENE.red;
    c.fillText(ok ? `${reading.change >= 0 ? "+" : ""}${reading.change.toFixed(2)}%` : "n/a", 760, y);
    c.fillStyle = SCENE.goldBright; c.font = `600 24px ${MONO}`;
    c.fillText(`${asset.trust?.grade ?? "-"} ${asset.trust?.score ?? ""}`, W - 40, y);
  });
}

/** The engine core: node pool, swarm throughput, screening result and headlines. */
export function drawCoreScreen(c: CanvasRenderingContext2D, sim: SwarmSim, network: NetworkFeed | undefined, news: NewsFeed | undefined, screening: Screening | null, message: string) {
  const W = 2048, H = 1152;
  frame(c, W, H, SCENE.mint);
  c.fillStyle = SCENE.mint; c.font = `600 30px ${MONO}`;
  c.fillText("PRISM  /  ENGINE CORE", 56, 84);
  c.textAlign = "right"; c.fillStyle = message ? SCENE.amber : SCENE.silkDim;
  c.fillText(message || "LIVE PUBLIC DATA  ·  NO ACCOUNT  ·  NOTHING STORED", W - 56, 84, 1300);
  c.textAlign = "left";

  // Node pool
  c.fillStyle = SCENE.white; c.font = `600 46px ${SANS}`;
  c.fillText("Blockchain nodes", 56, 164);
  c.fillStyle = SCENE.silkDim; c.font = `500 24px ${MONO}`;
  c.fillText(network ? `${network.online}/${network.total} ONLINE  ·  JSON-RPC` : "CONNECTING…", 470, 162);
  const cols = [56, 400, 660, 850];
  c.font = `500 21px ${MONO}`;
  ["NETWORK", "BLOCK HEIGHT", "GAS GWEI", "LATENCY"].forEach((head, i) => c.fillText(head, cols[i]!, 214));
  c.fillStyle = "rgba(201,214,216,0.18)"; c.fillRect(56, 226, 960, 2);
  (network?.nodes ?? []).slice(0, 9).forEach((node, i) => {
    const y = 272 + i * 50;
    c.fillStyle = node.ok ? SCENE.mint : SCENE.red; c.beginPath(); c.arc(66, y - 10, 7, 0, Math.PI * 2); c.fill();
    c.fillStyle = SCENE.white; c.font = `600 29px ${SANS}`; c.fillText(node.name, 88, y, 300);
    c.fillStyle = SCENE.silk; c.font = `500 27px ${MONO}`;
    c.fillText(node.blockHeight ? node.blockHeight.toLocaleString("en-US") : "offline", cols[1]!, y);
    c.fillText(node.gasGwei == null ? "—" : node.gasGwei < 1 ? node.gasGwei.toFixed(3) : node.gasGwei.toFixed(1), cols[2]!, y);
    c.fillText(node.latencyMs == null ? "—" : `${node.latencyMs} ms`, cols[3]!, y);
  });

  // Swarm
  const totals = sim.totals();
  const x0 = 1090;
  c.fillStyle = SCENE.white; c.font = `600 46px ${SANS}`; c.fillText("Spider swarm", x0, 164);
  const tiles: [string, string][] = [
    ["SPIDERS OUT", `${totals.busy} / ${totals.spiders}`], ["CHIPS QUEUED", totals.queued.toLocaleString("en-US")],
    ["SAMPLES COLLECTED", totals.delivered.toLocaleString("en-US")], ["RESULTS AT CORE", totals.processed.toLocaleString("en-US")],
    ["PACKETS ON CABLES", String(totals.inFlight)], ["WORK ORDERS SENT", sim.core.sent.toLocaleString("en-US")],
  ];
  tiles.forEach(([label, value], i) => {
    const x = x0 + (i % 2) * 460, y = 222 + Math.floor(i / 2) * 118;
    c.fillStyle = SCENE.silkDim; c.font = `500 22px ${MONO}`; c.fillText(label, x, y);
    c.fillStyle = SCENE.white; c.font = `600 54px ${MONO}`; c.fillText(value, x, y + 58, 430);
  });
  c.fillStyle = SCENE.goldBright; c.font = `600 24px ${MONO}`;
  c.fillText("MARKET REGISTRY", x0, 600);
  c.fillStyle = SCENE.silk; c.font = `500 27px ${SANS}`;
  if (screening) {
    c.fillText(`${(screening.verified ?? screening.listed).toLocaleString("en-US")} verified  ·  ${(screening.watch ?? 0).toLocaleString("en-US")} unverified on watch  ·  ${screening.scanned.toLocaleString("en-US")} records scanned`, x0, 644, 900);
    const top = Object.entries(screening.excluded).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([reason, count]) => `${count} ${reasonLabel(reason)}`);
    c.fillStyle = SCENE.silkDim; c.font = `500 23px ${SANS}`;
    c.fillText(top.length ? `Unlisted invalid identities: ${top.join("  ·  ")}` : "All identified records retained · market checks are not a security audit", x0, 684, 900);
  } else c.fillText("Screening the public market…", x0, 644);

  // Headlines
  c.fillStyle = "rgba(201,214,216,0.18)"; c.fillRect(56, 748, W - 112, 2);
  c.fillStyle = SCENE.goldBright; c.font = `600 24px ${MONO}`;
  c.fillText(`LIVE HEADLINES${news ? `  ·  ${news.source.toUpperCase()}` : ""}`, 56, 800);
  const items = news?.items.slice(0, 4) ?? [];
  if (!items.length) { c.fillStyle = SCENE.silkDim; c.font = `500 30px ${SANS}`; c.fillText("Connecting to the news feeds…", 56, 862); }
  items.forEach((item, i) => {
    const y = 862 + i * 62;
    c.fillStyle = SCENE.mint; c.font = `600 22px ${MONO}`; c.fillText(item.source.toUpperCase().slice(0, 14), 56, y);
    c.fillStyle = SCENE.white; c.font = `500 31px ${SANS}`; c.fillText(item.title, 280, y, W - 340);
  });
  c.fillStyle = SCENE.silkDim; c.font = `500 20px ${MONO}`; c.textAlign = "right";
  c.fillText("RULE-BASED SCREENING · NOT FINANCIAL ADVICE · PUBLIC API: /docs", W - 56, H - 36);
}
