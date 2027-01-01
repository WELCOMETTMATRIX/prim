import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const providerIdSchema = z.string().min(1).max(100).regex(/^[a-z0-9-]+$/);
export const Route = createFileRoute("/api/public/token-logo/$id")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const parsed = providerIdSchema.safeParse(params.id);
        if (!parsed.success) return new Response("Invalid token identity", { status: 400 });
        // Second-source records have no logo on file.
        if (parsed.data.startsWith("lore-")) return new Response(null, { status: 204 });
        try {
          const upstream = await fetch(`https://static.coinpaprika.com/coin/${parsed.data}/logo.png`, { signal: AbortSignal.timeout(8_000), headers: { Accept: "image/png,image/jpeg" } });
          if (upstream.status === 404) return new Response(null, { status: 204 });
          const contentType = upstream.headers.get("content-type") ?? "";
          if (!upstream.ok || !/^image\/(png|jpeg)(;|$)/.test(contentType) || Number(upstream.headers.get("content-length") ?? 0) > 1_000_000) return new Response("Logo provider unavailable", { status: 502 });
          return new Response(upstream.body, {
            status: 200,
            headers: {
              "Content-Type": contentType,
              "Cache-Control": "no-store",
              "X-Content-Type-Options": "nosniff",
            },
          });
        } catch {
          return new Response("Logo provider unavailable", { status: 502 });
        }
      },
    },
  },
});
