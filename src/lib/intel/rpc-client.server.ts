/**
 * Bounded JSON-RPC over a fixed list of public endpoints. Callers pick a network, never a URL,
 * so a request can never be pointed at another host.
 */
export const ENDPOINTS: Readonly<Record<string, readonly string[]>> = {
  ethereum: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"],
  bsc: ["https://bsc-rpc.publicnode.com", "https://bsc-dataseed.binance.org"],
  base: ["https://base-rpc.publicnode.com", "https://base.drpc.org", "https://mainnet.base.org"],
  arbitrum: ["https://arbitrum-one-rpc.publicnode.com", "https://arb1.arbitrum.io/rpc"],
  polygon: ["https://polygon-bor-rpc.publicnode.com", "https://polygon.drpc.org"],
  optimism: ["https://optimism-rpc.publicnode.com", "https://mainnet.optimism.io"],
  avalanche: ["https://avalanche-c-chain-rpc.publicnode.com", "https://api.avax.network/ext/bc/C/rpc"],
  gnosis: ["https://gnosis-rpc.publicnode.com", "https://rpc.gnosischain.com"],
  fantom: ["https://rpcapi.fantom.network", "https://fantom.drpc.org"],
  sonic: ["https://sonic-rpc.publicnode.com", "https://rpc.soniclabs.com"],
  solana: ["https://api.mainnet-beta.solana.com", "https://solana-rpc.publicnode.com"],
  cosmos: ["https://cosmos-rest.publicnode.com", "https://rest.cosmos.directory/cosmoshub"],
};
export const MAX_RESPONSE_BYTES = 8_000_000;

export const hostOf = (url: string) => new URL(url).host;

/** Reads a body but gives up as soon as it grows past the limit. */
export async function readLimited(response: Response, maxBytes = MAX_RESPONSE_BYTES): Promise<unknown> {
  if (Number(response.headers.get("content-length") ?? 0) > maxBytes) throw new Error("Response too large");
  const reader = response.body?.getReader();
  if (!reader) return JSON.parse(await response.text());
  const decoder = new TextDecoder();
  let size = 0, text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); throw new Error("Response too large"); }
    text += decoder.decode(value, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}

export type Call = { method: string; params?: unknown[] };
export type Reply = { ok: true; result: unknown } | { ok: false; code: number; message: string };
export type Rpc = { url: string; batch(calls: Call[]): Promise<Reply[]>; one(method: string, params?: unknown[]): Promise<unknown> };

/** One endpoint. A batch reports each call's own success, so one refusal does not lose the rest. */
export function rpcAt(url: string, timeout = 8_000): Rpc {
  async function batch(calls: Call[]): Promise<Reply[]> {
    if (!calls.length) return [];
    const payload = calls.map((call, id) => ({ jsonrpc: "2.0", id, method: call.method, params: call.params ?? [] }));
    const response = await fetch(url, {
      method: "POST", signal: AbortSignal.timeout(timeout), redirect: "error",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload.length === 1 ? payload[0] : payload),
    });
    if (!response.ok) { await response.body?.cancel(); throw new Error(response.status === 429 ? "Node rate limit reached" : `Node HTTP ${response.status}`); }
    const body = await readLimited(response);
    const replies = (Array.isArray(body) ? body : [body]) as { id?: unknown; result?: unknown; error?: { code?: unknown; message?: unknown } }[];
    return calls.map((_, id) => {
      const reply = replies.find((r) => r && r.id === id);
      if (!reply) return { ok: false, code: 0, message: "No reply" };
      if (reply.error) return { ok: false, code: Number(reply.error.code) || 0, message: String(reply.error.message ?? "Node error").slice(0, 160) };
      return { ok: true, result: reply.result };
    });
  }
  return {
    url, batch,
    async one(method, params = []) {
      const [reply] = await batch([{ method, params }]);
      if (!reply || !reply.ok) throw new Error(reply?.ok === false ? reply.message : "No reply");
      return reply.result;
    },
  };
}

/**
 * Runs a read against each endpoint in turn until one answers. `offset` starts at a different
 * endpoint, which is how a verification pass asks an independent node.
 */
export async function withNode<T>(chain: string, run: (rpc: Rpc) => Promise<T>, offset = 0): Promise<T> {
  const list = ENDPOINTS[chain];
  if (!list?.length) throw new Error("No public node is configured for this network");
  let last = "Every public node failed";
  for (let i = 0; i < list.length; i++) {
    try {
      return await run(rpcAt(list[(i + offset) % list.length]!));
    } catch (error) {
      last = error instanceof Error ? error.message.slice(0, 160) : last;
    }
  }
  // The endpoints failing says nothing about the chain itself.
  throw new Error(`No public node answered for this request (${last})`);
}
