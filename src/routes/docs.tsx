import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/docs")({
  head: () => ({
    meta: [
      { title: "PRISM — Public Engine API & SDK" },
      {
        name: "description",
        content:
          "Free, no-account API and SDK for verified crypto tokens, trust scores, categories, live blockchain node status and news.",
      },
      { property: "og:title", content: "PRISM Public Engine API & SDK" },
      {
        property: "og:description",
        content:
          "Verified tokens with trust scores, categories, on-chain contract checks, node status and news. No key required.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Docs,
});

const ENDPOINTS: [string, string][] = [
  [
    "/api/public/v1/market?limit=100",
    "Verified tokens only, each with its category and trust score. Add &category=meme or &minTrust=70 to filter, or &include=watch to add the unverified watchlist (grade U, with the check each one failed). Up to 6,000.",
  ],
  [
    "/api/public/v1/categories",
    "Every category with its token count, average trust, market cap, volume and leading tokens.",
  ],
  [
    "/api/public/v1/tokens/pepe-pepe",
    "One token: contracts, links, trust checks, a live on-chain check of each EVM contract, and DEX pool liquidity.",
  ],
  [
    "/api/public/v1/network",
    "Live block height, gas price and latency from public nodes for Bitcoin, Ethereum, BNB Chain, Solana, Base, Arbitrum, Polygon, Optimism and Avalanche.",
  ],
  [
    "/api/public/v1/news",
    "Up to 40 source-attributed headlines from CoinDesk, Cointelegraph and Decrypt, with links and publication times.",
  ],
  [
    "/api/public/v1/engine",
    "Engine capabilities, screening thresholds, categories, node list and endpoint directory.",
  ],
  [
    "/sdk.js",
    "Importable JavaScript ES module with TypeScript types at /sdk.d.ts. Works in browsers and Node.",
  ],
];
const RULES: [string, string][] = [
  ["Liquidity", "At least $25,000 traded in the last 24 hours."],
  ["Size", "Market cap of at least $1,000,000."],
  ["Track record", "At least 30 days of price history."],
  ["Fresh quote", "A price updated within the last 24 hours."],
  ["No wash-trading pattern", "Daily volume no more than 10 times the market cap."],
  ["No collapse", "Not down 85% or more over 7 days, and not marked defunct."],
  [
    "Trust score",
    "0 to 100 from liquidity, size, track record, stability and turnover. Tokens under 40 are unverified on the separate watchlist. Grades: AAA 85+, AA 70+, A 55+, B below.",
  ],
];

function Docs() {
  return (
    <main className="api-docs">
      <Link to="/">← Return to the 3D engine</Link>
      <p className="api-eyebrow">PRISM / DEVELOPER REFERENCE / v2.0</p>
      <h1>Verified token data, without an account.</h1>
      <p className="api-lead">
        A public interface to the same screened registry the 3D engine shows. No API key, no
        sign-up, no application database: live provider and node requests, processed in memory.
      </p>

      <section>
        <h2>Public endpoints</h2>
        <p>
          Use the address of your published PRISM app. These GET endpoints accept cross-origin
          requests without credentials.
        </p>
        <dl>
          {ENDPOINTS.map(([path, text]) => (
            <div key={path}>
              <dt>
                <a href={path}>{path}</a>
              </dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section>
        <h2>The SDK</h2>
        <pre>{`import { PrismEngine } from './sdk.js';
const engine = new PrismEngine(location.origin);

const { data, screening } = await engine.market({ limit: 50, category: 'meme', minTrust: 70 });
const categories = await engine.categories();
const token = await engine.token('pepe-pepe');   // trust, onChain[], dexLiquidity
const nodes = await engine.network();            // block heights, gas, latency
const headlines = await engine.news();

const stop = engine.watch('network', console.log, { interval: 15000 });
stop(); // stops polling and aborts the request in flight`}</pre>
        <p>
          On another site, import from your published engine address and pass that address to the
          constructor. In Node, always pass the address.
        </p>
      </section>

      <section>
        <h2>How a token gets listed</h2>
        <p>
          Every refresh screens CoinPaprika quotes and additional CoinLore records. Tokens passing
          every rule are verified; soft failures remain on the separate unverified watchlist.
          Missing prices, stale quotes, wash-trading patterns and collapsed or defunct tokens are
          excluded. The response reports the counts and reasons.
        </p>
        <dl>
          {RULES.map(([name, text]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
        <p>
          Categories come from the data provider's own tags: Layer 1, Layer 2 and infrastructure,
          DeFi, AI, gaming, real-world assets, exchange tokens and other altcoins on the alt side,
          with meme tokens and stablecoins kept apart.
        </p>
        <p>
          This is rule-based screening of public market data. It lowers risk; it is not an audit,
          cannot guarantee that a token is safe, and is not financial advice.
        </p>
      </section>

      <section>
        <h2>On-chain evidence</h2>
        <p>
          For a token's EVM contracts, the engine asks a public node whether contract code exists at
          the address and what symbol the contract itself reports, and compares it with the listing.
          Pool depth comes from DEX Screener. Node requests use keyless public endpoints with a
          second endpoint as fallback.
        </p>
      </section>

      <section>
        <h2>What the spider swarm does</h2>
        <p>
          The spiders are visual agents that run in each visitor's browser. Fresh quotes arrive at
          the engine core, travel down a cable to a category base as a work order, and a spider then
          walks the lanes between chips to the token, reads its current quote and carries it back.
          Spiders keep revisiting real quotes between market updates and share sampled telemetry
          with nearby peers in their category, hop by hop across the sector, so a quote one spider
          read reaches its whole crew. That intel never creates a delivery: the core still counts a
          result only when its own packet has travelled back up the cable. The swarm keeps its
          record in this browser&apos;s local storage, so a reload or a rebuilt screened list
          continues the same crew instead of starting over. Nothing is uploaded.
        </p>
        <p>
          Workers move through idle, outbound, collecting, returning and unloading states; workers
          without assignments walk a ring road around their own sector, from the front lane to the
          lane behind its last row of chips. Every sector is staffed with a full crew that works its
          own chips first, spreading its work orders across the whole sector, so the back rows are
          served from the first pass. Only when a sector has no work waiting do its workers take the
          longest-unvisited chip in another sector along the avenue lanes. A quote that is no longer
          available fails the job without creating a reading. Pausing stops simulation time; hiding
          the tab stops the renderer, while the pipeline keeps running in the background so the
          swarm keeps collecting. Clicking a spider, or pressing I to cycle them, opens its live
          dossier without stopping it. The world session keeps worker positions through quote
          refreshes and temporary empty feeds. Every worker owns its own parking bay behind the
          service lane, so a sector crew never crowds: sector crews match the bay count, walkers
          keep a leg span of clear floor between each other, and the renderer batches workers with
          instanced meshes.
        </p>
        <p>
          Headline labels are keyword rules, and the technical indicators run only on real provider
          history. Neither is a prediction.
        </p>
      </section>

      <section>
        <h2>Freshness, failure and fair use</h2>
        <p>
          Markets refresh every 30 seconds, node status every 15 seconds and headlines every 2
          minutes while the page is visible. Secondary market requests share an 8-second deadline so
          a slow source cannot hold up the board indefinitely. During a primary-source outage, a
          running server can return its last screened list for up to 15 minutes, with the original
          timestamp, stale=true and a warning. Without a recent list, available secondary records
          are still screened and marked unverified. If no source supplies usable records, the API
          returns HTTP 502; the engine retries automatically and keeps any already-loaded board. No
          values are invented.
        </p>
        <p>
          Token loading and swarm processing make no paid AI calls and require no AI subscription.
          This does not guarantee zero hosting costs or uninterrupted third-party availability:
          hosting usage and third-party quotas apply. CoinPaprika's free plan is intended for hobby
          and non-commercial use, so review its terms before commercial redistribution. Headlines
          link to the original reporting.
        </p>
        <p>
          <a href="https://docs.coinpaprika.com" target="_blank" rel="noreferrer">
            CoinPaprika API ↗
          </a>{" "}
          ·{" "}
          <a href="https://coinpaprika.com/terms-of-use" target="_blank" rel="noreferrer">
            Provider terms ↗
          </a>{" "}
          ·{" "}
          <a href="https://docs.dexscreener.com/api/reference" target="_blank" rel="noreferrer">
            DEX Screener API ↗
          </a>{" "}
          ·{" "}
          <a href="https://publicnode.com" target="_blank" rel="noreferrer">
            PublicNode ↗
          </a>
        </p>
      </section>
    </main>
  );
}
