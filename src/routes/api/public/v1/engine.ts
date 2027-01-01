import { createFileRoute } from "@tanstack/react-router";
import { json, options } from "@/lib/engine-api.server";
import { CHAINS } from "@/lib/rpc.server";
import { CATEGORIES, MIN_AGE_DAYS, MIN_DAILY_VOLUME_USD, MIN_MARKET_CAP_USD, MIN_TRUST_SCORE } from "@/lib/trust";

export const Route = createFileRoute("/api/public/v1/engine")({
  server: {
    handlers: {
      OPTIONS: options,
      GET: () => json({
        name: "PRISM / Spider Swarm Engine", version: "2.0.0", authentication: "none", persistence: "none in application",
        screening: { minDailyVolumeUsd: MIN_DAILY_VOLUME_USD, minMarketCapUsd: MIN_MARKET_CAP_USD, minAgeDays: MIN_AGE_DAYS, minTrustScore: MIN_TRUST_SCORE, note: "Rule-based; lowers risk, guarantees nothing" },
        categories: CATEGORIES.map((c) => ({ id: c.id, label: c.label, group: c.group })),
        nodes: CHAINS.map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
        swarm: { meaning: "Field spiders are visual agents in each visitor's browser; every trip samples one real token quote", processing: "Session-local simulation and one bounded Web Worker" },
        endpoints: {
          market: "/api/public/v1/market?limit=100&category=meme&minTrust=70", categories: "/api/public/v1/categories",
          token: "/api/public/v1/tokens/{providerId}", network: "/api/public/v1/network", news: "/api/public/v1/news",
          engine: "/api/public/v1/engine", sdk: "/sdk.js", docs: "/docs",
        },
        limits: "Public provider quotas and terms apply. No availability or redistribution guarantee.",
        fetchedAt: new Date().toISOString(),
      }),
    },
  },
});
