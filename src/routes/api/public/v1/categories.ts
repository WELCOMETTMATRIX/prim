import { createFileRoute } from "@tanstack/react-router";
import { guarded, options } from "@/lib/engine-api.server";
import { categorySummary, loadRegistry } from "@/lib/registry.server";

export const Route = createFileRoute("/api/public/v1/categories")({
  server: {
    handlers: {
      OPTIONS: options,
      GET: () => guarded(async () => {
        const registry = await loadRegistry();
        return { source: registry.source, fetchedAt: registry.fetchedAt, warning: registry.warning ?? null, stale: registry.stale ?? false, data: categorySummary(registry) };
      }),
    },
  },
});
