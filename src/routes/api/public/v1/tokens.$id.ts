import { createFileRoute } from "@tanstack/react-router";
import { guarded, json, options } from "@/lib/engine-api.server";
import { tokenDetail } from "@/lib/token-detail.server";

export const Route = createFileRoute("/api/public/v1/tokens/$id")({
  server: {
    handlers: {
      OPTIONS: options,
      GET: ({ params }) => (/^[a-z0-9-]{1,100}$/.test(params.id) ? guarded(() => tokenDetail(params.id)) : json({ error: "Invalid provider token ID" }, 400)),
    },
  },
});
