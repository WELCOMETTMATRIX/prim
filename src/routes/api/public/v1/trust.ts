import { createFileRoute } from "@tanstack/react-router";
import { guarded, json, options } from "@/lib/engine-api.server";
import { isAddress, networkById } from "@/lib/intel/networks";
import { assessToken } from "@/lib/intel/service.server";

export const Route = createFileRoute("/api/public/v1/trust")({
  server: {
    handlers: {
      OPTIONS: options,
      GET: ({ request }) => {
        const query = new URL(request.url).searchParams;
        const chain = query.get("chain") ?? "", address = query.get("address") ?? "";
        if (!networkById(chain)?.trust) return json({ error: "Unknown or unsupported network" }, 400);
        if (!isAddress(chain, address)) return json({ error: "Invalid address for this network" }, 400);
        return guarded(() => assessToken(chain, address, query.get("verify") === "1"));
      },
    },
  },
});
