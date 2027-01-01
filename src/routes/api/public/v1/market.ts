import { createFileRoute } from "@tanstack/react-router";
import { provider, guarded, json, options } from "@/lib/engine-api.server";
import { loadRegistry } from "@/lib/registry.server";
import { isCategoryId } from "@/lib/trust";

const HISTORY = /^\/tickers\/[a-z0-9-]{1,100}\/historical\?start=[^&]{1,100}&interval=(1h|24h)$/;
export const Route = createFileRoute("/api/public/v1/market")({
  server: {
    handlers: {
      OPTIONS: options,
      GET: ({ request }) => {
        const u = new URL(request.url);
        const path = u.searchParams.get("path");
        if (path) {
          // Price history for one token, straight from the provider.
          if (!HISTORY.test(path)) return json({ error: "Unsupported provider path" }, 400);
          return guarded(() => provider(path));
        }
        const limit = Math.max(1, Math.min(6000, Number(u.searchParams.get("limit")) || 100));
        const category = u.searchParams.get("category");
        if (category && !isCategoryId(category)) return json({ error: "Unknown category" }, 400);
        const minTrust = Math.max(0, Math.min(100, Number(u.searchParams.get("minTrust")) || 0));
        return guarded(async () => {
          const registry = await loadRegistry();
          // All identified records by default. Verification is an explicit filter, not exclusion.
          const watch = u.searchParams.get("include") !== "verified" || category === "watch";
          const compact = u.searchParams.get("compact") === "1";
          const data = registry.tokens.filter((t) => (watch || t.verified) && (!category || t.category === category) && t.trust.score >= minTrust).slice(0, limit)
            .map((t) => (compact ? { ...t, trust: { ...t.trust, checks: [] } } : t));
          return { source: registry.source, fetchedAt: registry.fetchedAt, refreshSeconds: registry.refreshSeconds, warning: registry.warning ?? null, stale: registry.stale ?? false, screening: registry.screening, count: data.length, data };
        });
      },
    },
  },
});
