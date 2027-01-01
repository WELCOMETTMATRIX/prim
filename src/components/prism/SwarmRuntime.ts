import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { MarketAsset } from "@/lib/market-model";
import type { IntelEvent, NewsFeed } from "@/lib/engine-data";
import { loadTokenHistory } from "@/lib/token-catalog";
import type { NetworkFeed } from "./screens";

export type SwarmSnapshot = { assigned: number; processed: number; batchJobs: number; batchMs: number; events: IntelEvent[]; at: number };

async function getJson<T>(url: string, signal: AbortSignal, failure: string): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(failure);
  return (await response.json()) as T;
}

/** Live feeds beside the market: headlines, node status, and the off-thread analysis worker. */
export function useEngineFeeds(assets: MarketAsset[], selectedId: string | undefined) {
  const worker = useRef<Worker | null>(null);
  const [snapshot, setSnapshot] = useState<SwarmSnapshot>({ assigned: 0, processed: 0, batchJobs: 0, batchMs: 0, events: [], at: 0 });
  const news = useQuery({ queryKey: ["engine-news"], queryFn: ({ signal }) => getJson<NewsFeed>("/api/public/v1/news", signal, "News feeds unavailable"), staleTime: 60_000, refetchInterval: 120_000, refetchIntervalInBackground: false, retry: false });
  const network = useQuery({ queryKey: ["engine-network"], queryFn: ({ signal }) => getJson<NetworkFeed>("/api/public/v1/network", signal, "Node pool unavailable"), staleTime: 10_000, refetchInterval: 15_000, refetchIntervalInBackground: false, retry: false });
  useEffect(() => {
    const w = new Worker(new URL("../../lib/swarm.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    w.onmessage = (e) => setSnapshot(e.data as SwarmSnapshot);
    return () => { w.terminate(); worker.current = null; };
  }, []);
  useEffect(() => {
    if (assets.length) worker.current?.postMessage({ type: "market", tokens: assets.map(({ id, name, symbol, price, change, volume, marketCap }) => ({ id, name, symbol, price, change, volume, marketCap })) });
  }, [assets]);
  useEffect(() => { if (news.data) worker.current?.postMessage({ type: "news", news: news.data.items }); }, [news.data, assets.length]);
  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    void loadTokenHistory(selectedId, "24H", controller.signal)
      .then((h) => { if (!controller.signal.aborted) worker.current?.postMessage({ type: "history", id: selectedId, history: h.price }); })
      .catch(() => undefined);
    return () => controller.abort();
  }, [selectedId]);
  return { snapshot, news: news.data, newsError: news.isError, network: network.data, networkError: network.isError };
}
