import { networkById } from "./networks";
import { tokenKey, type Observation } from "./types";

export function contractNetwork(platform: string): string | null {
  if (networkById(platform)?.trust) return platform;
  const prefixes: [RegExp, string][] = [[/^eth-/, "ethereum"], [/^bnb-/, "bsc"], [/^sol-/, "solana"], [/^base-/, "base"], [/^arb-/, "arbitrum"], [/^(matic|pol)-/, "polygon"], [/^op-/, "optimism"], [/^avax-/, "avalanche"], [/^ftm-/, "fantom"], [/^xdai-/, "gnosis"], [/^atom-/, "cosmos"]];
  return prefixes.find(([pattern]) => pattern.test(platform))?.[1] ?? null;
}
export async function readObservation(chain: string, address: string, signal: AbortSignal): Promise<Observation> {
  const response = await fetch(`/api/public/v1/trust?chain=${encodeURIComponent(chain)}&address=${encodeURIComponent(address)}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(45_000)]) });
  const body = await response.json() as { observation?: Observation; error?: string };
  if (!response.ok || !body.observation) throw new Error(body.error ?? "Security observations unavailable");
  if (tokenKey(body.observation.chain, body.observation.address) !== tokenKey(chain, address)) throw new Error("Observation identity mismatch");
  return body.observation;
}
