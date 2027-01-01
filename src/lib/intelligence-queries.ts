import { queryOptions } from "@tanstack/react-query";
import { getIntelligenceCatalog, getIntelligenceToken } from "./intelligence.functions";
export const catalogQuery = () => queryOptions({ queryKey: ["intelligence-catalog"], queryFn: () => getIntelligenceCatalog(), staleTime: 25_000, refetchInterval: 30_000, retry: 1 });
export const tokenQuery = (id: string) => queryOptions({ queryKey: ["intelligence-token", id], queryFn: () => getIntelligenceToken({ data: { id } }), staleTime: 30_000, refetchInterval: 60_000, retry: 1 });
