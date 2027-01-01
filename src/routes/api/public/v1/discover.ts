import { createFileRoute } from "@tanstack/react-router";
import { guarded, json, options } from "@/lib/engine-api.server";
import { networkById } from "@/lib/intel/networks";
import { discover } from "@/lib/intel/service.server";

export const Route = createFileRoute("/api/public/v1/discover")({
  server: {
    handlers: {
      OPTIONS: options,
      GET: ({ request }) => {
        const query = new URL(request.url).searchParams;
        const chain = query.get("chain") ?? "";
        if (!networkById(chain)?.discovery) return json({ error: "Unknown or unsupported network" }, 400);
        const cursor = query.get("cursor");
        if (cursor && cursor.length > 400) return json({ error: "Invalid cursor" }, 400);
        return guarded(() => discover(chain, cursor, Number(query.get("blocks")) || 2));
      },
    },
  },
});
