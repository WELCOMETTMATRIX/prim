import { createFileRoute } from "@tanstack/react-router";
import { guarded, options } from "@/lib/engine-api.server";
import { networkHealth } from "@/lib/intel/service.server";

export const Route = createFileRoute("/api/public/v1/networks")({
  server: { handlers: { OPTIONS: options, GET: () => guarded(networkHealth) } },
});
