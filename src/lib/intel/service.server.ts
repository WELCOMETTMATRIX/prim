/** What the public API serves: discovery pages, trust assessments and live network health. */
import { adapterFor } from "./adapters.server";
import { NETWORKS } from "./networks";
import { ENDPOINTS, hostOf, rpcAt } from "./rpc-client.server";
import { detect } from "./scam-engine";
import { assess } from "./trust-engine";
import { RULES_VERSION, type Observation } from "./types";

type Dex = { chainId?: string; dexId?: string; liquidity?: { usd?: number }; volume?: { h24?: number }; baseToken?: { address?: string } };
const DEX_CHAIN: Record<string, string> = { gnosis: "gnosischain" };

/** Third-party pool data. An empty answer means "no pool listed there"; a failure means unknown. */
export async function poolData(chain: string, address: string): Promise<Observation["market"]> {
  try {
    const response = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(address)}`, { signal: AbortSignal.timeout(5_000), headers: { Accept: "application/json" } });
    if (!response.ok) return null;
    const body = (await response.json()) as { pairs?: Dex[] | null };
    const pairs = (body.pairs ?? []).filter((p) => p.chainId === (DEX_CHAIN[chain] ?? chain) && p.baseToken?.address?.toLowerCase() === address.toLowerCase());
    pairs.sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));
    return {
      source: "DEX Screener", pools: pairs.length, deepestDex: String(pairs[0]?.dexId ?? "none").slice(0, 40),
      liquidityUsd: Math.round(pairs.reduce((sum, p) => sum + (p.liquidity?.usd ?? 0), 0)),
      volume24hUsd: Math.round(pairs.reduce((sum, p) => sum + (p.volume?.h24 ?? 0), 0)),
    };
  } catch {
    return null;
  }
}

/** Reads one token and applies the rules. `verify` asks a different node first. */
export async function assessToken(chain: string, address: string, verify = false) {
  const adapter = adapterFor(chain);
  const [observation, market] = await Promise.all([
    adapter.observe(chain, address, verify ? 1 : 0),
    chain === "cosmos" || verify ? Promise.resolve(null) : poolData(chain, address),
  ]);
  observation.market = market;
  return { observation, profile: assess(observation, detect(observation)) };
}

export async function discover(chain: string, cursor: string | null, blocks: number) {
  return adapterFor(chain).discover(chain, cursor, blocks);
}

export type NetworkHealth = {
  id: string; name: string; protocol: string; discovery: boolean; trust: boolean; note: string;
  endpoints: { host: string; ok: boolean; height: number | null; latencyMs: number | null; identity: "confirmed" | "mismatch" | "unchecked"; error: string | null }[];
};

const SOLANA_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

async function health(chain: string, protocol: string, chainId: number | undefined, url: string): Promise<NetworkHealth["endpoints"][number]> {
  const started = Date.now(), host = hostOf(url);
  try {
    let height: number, identity: "confirmed" | "mismatch";
    if (protocol === "evm") {
      const [id, block] = await rpcAt(url, 4_000).batch([{ method: "eth_chainId" }, { method: "eth_blockNumber" }]);
      if (!id?.ok || !block?.ok) throw new Error("Node refused the request");
      identity = Number(id.result) === chainId ? "confirmed" : "mismatch";
      height = Number(block.result);
    } else if (protocol === "solana") {
      const [genesis, slot] = await rpcAt(url, 4_000).batch([{ method: "getGenesisHash" }, { method: "getSlot" }]);
      if (!genesis?.ok || !slot?.ok) throw new Error("Node refused the request");
      identity = genesis.result === SOLANA_GENESIS ? "confirmed" : "mismatch";
      height = Number(slot.result);
    } else {
      const response = await fetch(`${url}/cosmos/base/tendermint/v1beta1/blocks/latest`, { signal: AbortSignal.timeout(4_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const header = ((await response.json()) as { block?: { header?: { chain_id?: string; height?: string } } }).block?.header;
      identity = header?.chain_id === "cosmoshub-4" ? "confirmed" : "mismatch";
      height = Number(header?.height);
    }
    if (!(height > 0)) throw new Error("No block height");
    return { host, ok: identity === "confirmed", height, latencyMs: Date.now() - started, identity, error: identity === "mismatch" ? "Serves a different chain" : null };
  } catch (error) {
    return { host, ok: false, height: null, latencyMs: null, identity: "unchecked", error: error instanceof Error ? error.message.slice(0, 100) : "Unavailable" };
  }
}

export async function networkHealth() {
  const out: NetworkHealth[] = [];
  // Networks in small groups, so one request never fans out to dozens of sockets at once.
  for (let i = 0; i < NETWORKS.length; i += 3) {
    out.push(...await Promise.all(NETWORKS.slice(i, i + 3).map(async (n) => ({
      id: n.id, name: n.name, protocol: n.protocol, discovery: n.discovery, trust: n.trust, note: n.note,
      endpoints: n.discovery ? await Promise.all((ENDPOINTS[n.id] ?? []).slice(0, 2).map((url) => health(n.id, n.protocol, n.chainId, url))) : [],
    }))));
  }
  return { fetchedAt: new Date().toISOString(), rulesVersion: RULES_VERSION, data: out };
}
