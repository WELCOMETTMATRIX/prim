import { networkById } from "./intel/networks";
/** Direct JSON-RPC to public blockchain nodes. Keyless endpoints only; nothing is stored. */
export type ChainKind = "evm" | "solana" | "bitcoin";
export type Chain = { id: string; name: string; kind: ChainKind; coin: string; endpoints: string[]; platform?: RegExp };
export const CHAINS: readonly Chain[] = [
  { id: "bitcoin", name: "Bitcoin", kind: "bitcoin", coin: "BTC", endpoints: ["https://mempool.space/api", "https://blockstream.info/api"] },
  { id: "ethereum", name: "Ethereum", kind: "evm", coin: "ETH", platform: /^eth-/, endpoints: ["https://ethereum-rpc.publicnode.com", "https://cloudflare-eth.com"] },
  { id: "bsc", name: "BNB Chain", kind: "evm", coin: "BNB", platform: /^bnb-/, endpoints: ["https://bsc-rpc.publicnode.com", "https://bsc-dataseed.binance.org"] },
  { id: "solana", name: "Solana", kind: "solana", coin: "SOL", platform: /^sol-/, endpoints: ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"] },
  { id: "base", name: "Base", kind: "evm", coin: "ETH", platform: /^base-/, endpoints: ["https://base-rpc.publicnode.com", "https://mainnet.base.org"] },
  { id: "arbitrum", name: "Arbitrum One", kind: "evm", coin: "ETH", platform: /^arb-/, endpoints: ["https://arbitrum-one-rpc.publicnode.com", "https://arb1.arbitrum.io/rpc"] },
  { id: "polygon", name: "Polygon", kind: "evm", coin: "POL", platform: /^(matic|pol)-/, endpoints: ["https://polygon-bor-rpc.publicnode.com", "https://polygon-rpc.com"] },
  { id: "optimism", name: "Optimism", kind: "evm", coin: "ETH", platform: /^op-/, endpoints: ["https://optimism-rpc.publicnode.com", "https://mainnet.optimism.io"] },
  { id: "avalanche", name: "Avalanche C-Chain", kind: "evm", coin: "AVAX", platform: /^avax-/, endpoints: ["https://avalanche-c-chain-rpc.publicnode.com", "https://api.avax.network/ext/bc/C/rpc"] },
];

export type NodeStatus = {
  id: string; name: string; kind: ChainKind; coin: string; endpoint: string; ok: boolean;
  blockHeight: number | null; gasGwei: number | null; latencyMs: number | null; error: string | null; identity: "confirmed" | "unchecked";
};
export type NetworkStatus = { fetchedAt: string; online: number; total: number; nodes: NodeStatus[] };

type RpcReply = { id?: number; result?: unknown; error?: { message?: string } };
async function rpc(url: string, calls: { method: string; params?: unknown[] }[], timeout = 4_000): Promise<unknown[]> {
  const response = await fetch(url, {
    method: "POST", signal: AbortSignal.timeout(timeout),
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(calls.map((call, id) => ({ jsonrpc: "2.0", id, method: call.method, params: call.params ?? [] }))),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = (await response.json()) as RpcReply | RpcReply[];
  const replies = Array.isArray(body) ? body : [body];
  return calls.map((_, id) => {
    const reply = replies.find((r) => r.id === id);
    if (!reply || reply.error) throw new Error(reply?.error?.message?.slice(0, 80) ?? "No reply");
    return reply.result;
  });
}
const hex = (v: unknown) => (typeof v === "string" && /^0x[0-9a-f]+$/i.test(v) ? Number(BigInt(v)) : NaN);
const host = (url: string) => new URL(url).host;

async function probe(chain: Chain, url: string): Promise<{ blockHeight: number; gasGwei: number | null }> {
  if (chain.kind === "bitcoin") {
    const response = await fetch(`${url}/blocks/tip/height`, { signal: AbortSignal.timeout(4_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const height = Number(await response.text());
    if (!Number.isInteger(height) || height <= 0) throw new Error("Invalid height");
    const genesis = await fetch(`${url}/block-height/0`, { signal: AbortSignal.timeout(4_000) });
    if (!genesis.ok || (await genesis.text()).trim() !== "000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f") throw new Error("Node reports a different chain");
    return { blockHeight: height, gasGwei: null };
  }
  if (chain.kind === "solana") {
    const [slot, genesis] = await rpc(url, [{ method: "getSlot" }, { method: "getGenesisHash" }]);
    if (genesis !== "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d") throw new Error("Node reports a different chain");
    if (typeof slot !== "number" || slot <= 0) throw new Error("Invalid slot");
    return { blockHeight: slot, gasGwei: null };
  }
  const [block, gas, id] = await rpc(url, [{ method: "eth_blockNumber" }, { method: "eth_gasPrice" }, { method: "eth_chainId" }]);
  if (hex(id) !== networkById(chain.id)?.chainId) throw new Error("Node reports a different chain");
  const height = hex(block);
  if (!(height > 0)) throw new Error("Invalid block");
  const gwei = hex(gas) / 1e9;
  return { blockHeight: height, gasGwei: Number.isFinite(gwei) ? Math.round(gwei * 1000) / 1000 : null };
}

async function nodeStatus(chain: Chain): Promise<NodeStatus> {
  let lastError = "Unavailable";
  for (const url of chain.endpoints) {
    const started = Date.now();
    try {
      const head = await probe(chain, url);
      return { id: chain.id, name: chain.name, kind: chain.kind, coin: chain.coin, endpoint: host(url), ok: true, identity: "confirmed", ...head, latencyMs: Date.now() - started, error: null };
    } catch (error) {
      lastError = error instanceof Error ? error.message.slice(0, 80) : "Unavailable";
    }
  }
  return { id: chain.id, name: chain.name, kind: chain.kind, coin: chain.coin, endpoint: host(chain.endpoints[0] ?? "https://unknown"), ok: false, identity: "unchecked", blockHeight: null, gasGwei: null, latencyMs: null, error: lastError };
}

let statusCache: { at: number; status: NetworkStatus } | undefined;
export async function networkStatus(): Promise<NetworkStatus> {
  if (statusCache && Date.now() - statusCache.at < 8_000) return statusCache.status;
  const nodes: NodeStatus[] = [];
  for (let start = 0; start < CHAINS.length; start += 5) {
    nodes.push(...await Promise.all(CHAINS.slice(start, start + 5).map(nodeStatus)));
  }
  const status = { fetchedAt: new Date().toISOString(), online: nodes.filter((n) => n.ok).length, total: nodes.length, nodes };
  statusCache = { at: Date.now(), status };
  return status;
}

export type ContractProof = {
  chain: string; address: string; deployed: boolean; codeBytes: number;
  symbol: string | null; decimals: number | null; symbolMatches: boolean | null; endpoint: string;
};
/** ERC-20 `symbol()` returns either an ABI string or a fixed bytes32. */
export function decodeAbiString(value: unknown): string | null {
  if (typeof value !== "string" || !/^0x[0-9a-f]*$/i.test(value) || value.length < 66) return null;
  const body = value.slice(2);
  const bytes = (h: string) => {
    let out = "";
    for (let i = 0; i + 1 < h.length; i += 2) {
      const code = parseInt(h.slice(i, i + 2), 16);
      if (code === 0) break;
      out += String.fromCharCode(code);
    }
    return out;
  };
  let text: string;
  if (body.length >= 192 && parseInt(body.slice(0, 64), 16) === 32) {
    const length = parseInt(body.slice(64, 128), 16);
    if (!(length > 0 && length <= 64)) return null;
    text = bytes(body.slice(128, 128 + length * 2));
  } else text = bytes(body.slice(0, 64));
  // Printable ASCII only: this text is shown in the world.
  return /^[\x20-\x7e]{1,32}$/.test(text) ? text : null;
}

export function chainForPlatform(platform: string): Chain | undefined {
  return CHAINS.find((chain) => chain.kind === "evm" && chain.platform?.test(platform));
}

/** Asks a node whether bytecode exists at the address and what symbol the contract itself reports. */
export async function verifyContract(platform: string, address: string, expectedSymbol: string): Promise<ContractProof | null> {
  const chain = chainForPlatform(platform);
  if (!chain || !/^0x[0-9a-fA-F]{40}$/.test(address)) return null;
  for (const url of chain.endpoints) {
    try {
      const [identity] = await rpc(url, [{ method: "eth_chainId" }]);
      if (hex(identity) !== networkById(chain.id)?.chainId) throw new Error("Node reports a different chain");
      const call = (data: string) => ({ method: "eth_call", params: [{ to: address, data }, "latest"] });
      const [code] = await rpc(url, [{ method: "eth_getCode", params: [address, "latest"] }]);
      const codeBytes = typeof code === "string" ? Math.max(0, (code.length - 2) / 2) : 0;
      let symbol: string | null = null;
      let decimals: number | null = null;
      if (codeBytes > 0) {
        const [rawSymbol] = await rpc(url, [call("0x95d89b41")]).catch(() => [null]);
        const [rawDecimals] = await rpc(url, [call("0x313ce567")]).catch(() => [null]);
        symbol = decodeAbiString(rawSymbol);
        const d = hex(rawDecimals);
        decimals = Number.isInteger(d) && d >= 0 && d <= 36 ? d : null;
      }
      const clean = (s: string) => s.replace(/[^a-z0-9]/gi, "").toUpperCase();
      return {
        chain: chain.name, address, deployed: codeBytes > 0, codeBytes, symbol, decimals,
        symbolMatches: symbol ? clean(symbol) === clean(expectedSymbol) : null, endpoint: host(url),
      };
    } catch {
      /* try the next node */
    }
  }
  return null;
}

export type DexLiquidity = { pools: number; totalUsd: number; deepestUsd: number; deepestDex: string; deepestChain: string; oldestPoolAt: string | null; source: string };
type DexPair = { chainId?: string; dexId?: string; liquidity?: { usd?: number }; pairCreatedAt?: number; baseToken?: { address?: string } };
/** On-chain pool depth for a contract, as reported by DEX Screener's public API. */
export async function dexLiquidity(address: string): Promise<DexLiquidity | null> {
  if (!/^(0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/.test(address)) return null;
  try {
    const response = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${address}`, { signal: AbortSignal.timeout(5_000), headers: { Accept: "application/json" } });
    if (!response.ok) return null;
    const body = (await response.json()) as { pairs?: DexPair[] | null };
    const pairs = (body.pairs ?? []).filter((p) => p.baseToken?.address?.toLowerCase() === address.toLowerCase() && (p.liquidity?.usd ?? 0) > 0);
    if (!pairs.length) return null;
    pairs.sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));
    const deepest = pairs[0]!;
    const created = pairs.map((p) => p.pairCreatedAt ?? 0).filter((t) => t > 0);
    return {
      pools: pairs.length, totalUsd: Math.round(pairs.reduce((sum, p) => sum + (p.liquidity?.usd ?? 0), 0)),
      deepestUsd: Math.round(deepest.liquidity?.usd ?? 0), deepestDex: String(deepest.dexId ?? "unknown").slice(0, 40),
      deepestChain: String(deepest.chainId ?? "unknown").slice(0, 40),
      oldestPoolAt: created.length ? new Date(Math.min(...created)).toISOString() : null, source: "DEX Screener",
    };
  } catch {
    return null;
  }
}
