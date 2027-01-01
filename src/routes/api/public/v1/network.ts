import { createFileRoute } from "@tanstack/react-router";
import { guarded, options } from "@/lib/engine-api.server";
import { networkStatus } from "@/lib/rpc.server";

export const Route = createFileRoute("/api/public/v1/network")({
  server: { handlers: { OPTIONS: options, GET: () => guarded(networkStatus) } },
});
