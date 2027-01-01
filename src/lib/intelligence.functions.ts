import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const getIntelligenceCatalog = createServerFn({ method: "GET" }).handler(async () => {
  const { loadRegistry } = await import("./registry.server");
  const registry = await loadRegistry();
  return { fetchedAt: registry.fetchedAt, warning: registry.warning ?? null, stale: registry.stale ?? false, screening: registry.screening,
    tokens: registry.tokens.map(token => ({ ...token, trust: { ...token.trust, checks: [] } })) };
});
export const getIntelligenceToken = createServerFn({ method: "GET" })
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    if (!/^[a-z0-9-]{1,100}$/.test(data.id)) return null;
    const { tokenDetail } = await import("./token-detail.server");
    return tokenDetail(data.id);
  });
