/** Protocol adapters behind one interface: `discover` a page of assets, `observe` one of them. */
import { fingerprint } from "./bytecode";
import { discoverEvm, observeEvm, type Discovery, type DiscoveryPage } from "./evm.server";
import { networkById } from "./networks";
import { ENDPOINTS, hostOf, readLimited, withNode, type Rpc } from "./rpc-client.server";
import { emptyObservation, type Observation, type TokenStandard } from "./types";

export type { Discovery, DiscoveryPage };
export type Page = Omit<DiscoveryPage, "nextCursor"> & { nextCursor: number | string | null };
export type ProtocolAdapter = {
  discover(chain: string, cursor: string | null, blocks: number): Promise<Page>;
  observe(chain: string, address: string, offset: number): Promise<Observation>;
};

const height = (cursor: string | null) => (cursor && /^\d{1,12}$/.test(cursor) ? Number(cursor) : null);

const evm: ProtocolAdapter = {
  discover: (chain, cursor, blocks) => discoverEvm(chain, height(cursor), blocks),
  observe: observeEvm,
};

// ---------- Solana ----------
type TokenBalance = { mint?: string };
type SolanaBlock = { transactions?: { meta?: { preTokenBalances?: TokenBalance[]; postTokenBalances?: TokenBalance[] } | null }[] };
type Extension = { extension?: string; state?: Record<string, unknown> };
type ParsedAccount = { owner?: string; data?: { program?: string; parsed?: { type?: string; info?: Record<string, unknown> } } } | null;

const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const text = (v: unknown, max = 128) => (typeof v === "string" && v.trim() ? v.slice(0, max) : null);

export function readExtensions(list: readonly Extension[]): { name: string; detail: string }[] {
  return list.flatMap((e) => {
    if (!e.extension || e.extension === "tokenMetadata" || e.extension === "metadataPointer") return [];
    const state = e.state ?? {};
    let detail = "";
    if (e.extension === "transferFeeConfig") {
      const fee = (state["newerTransferFee"] ?? {}) as { transferFeeBasisPoints?: number };
      detail = `${(Number(fee.transferFeeBasisPoints) || 0) / 100}%`;
    } else if (e.extension === "defaultAccountState") detail = String(state["accountState"] ?? "").toLowerCase();
    else if (e.extension === "permanentDelegate") { if (!state["delegate"]) return []; detail = String(state["delegate"]); }
    else if (e.extension === "transferHook") { if (!state["programId"]) return []; detail = String(state["programId"]); }
    return [{ name: e.extension, detail: detail.slice(0, 64) }];
  });
}

/** A parsed mint account as an observation. Anything that is not a mint is rejected. */
export function readMint(address: string, account: ParsedAccount, endpoint: string, observedAt: string): Observation | null {
  const parsed = account?.data?.parsed;
  if (!parsed || parsed.type !== "mint" || !parsed.info) return null;
  const info = parsed.info;
  const standard: TokenStandard = account!.owner === TOKEN_2022 || account!.data!.program === "spl-token-2022" ? "spl-2022" : "spl";
  const obs = emptyObservation("solana", address, standard, endpoint, observedAt);
  const extensions = Array.isArray(info["extensions"]) ? (info["extensions"] as Extension[]) : [];
  const meta = extensions.find((e) => e.extension === "tokenMetadata")?.state;
  obs.name = text(meta?.["name"]);
  obs.symbol = text(meta?.["symbol"], 32);
  obs.decimals = typeof info["decimals"] === "number" ? info["decimals"] : null;
  obs.totalSupply = text(info["supply"]);
  obs.mintAuthority = info["mintAuthority"] as string | null | undefined;
  obs.freezeAuthority = info["freezeAuthority"] as string | null | undefined;
  obs.extensions = readExtensions(extensions);
  obs.codeHash = fingerprint(`${standard}:${obs.mintAuthority}:${obs.freezeAuthority}:${address}`);
  return obs;
}

async function solanaBlock(rpc: Rpc, slot: number): Promise<{ slot: number; block: SolanaBlock }> {
  // Some slots are skipped by the leader; step back to the nearest produced one.
  for (let s = slot; s > slot - 4; s--) {
    try {
      const block = (await rpc.one("getBlock", [s, { encoding: "json", transactionDetails: "accounts", maxSupportedTransactionVersion: 1, rewards: false, commitment: "finalized" }])) as SolanaBlock | null;
      if (block) return { slot: s, block };
    } catch (error) {
      if (!/skipped|not available|missing/i.test(error instanceof Error ? error.message : "")) throw error;
    }
  }
  throw new Error("No produced block near this slot");
}

const solana: ProtocolAdapter = {
  discover: (chain, cursor) => withNode(chain, async (rpc) => {
    if (await rpc.one("getGenesisHash") !== "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d") throw new Error("Node reports a different chain");
    const head = (await rpc.one("getSlot", [{ commitment: "finalized" }])) as number;
    const { slot, block } = await solanaBlock(rpc, Math.min(head, height(cursor) ?? head));
    const mints = new Map<string, boolean>();
    for (const tx of block.transactions ?? []) {
      const before = new Set((tx.meta?.preTokenBalances ?? []).map((b) => b.mint));
      for (const b of tx.meta?.postTokenBalances ?? []) if (b.mint) mints.set(b.mint, (mints.get(b.mint) ?? false) || !before.has(b.mint));
    }
    const addresses = [...mints.keys()];
    const detailed = addresses.slice(0, 100);
    const accounts = detailed.length ? ((await rpc.one("getMultipleAccounts", [detailed, { encoding: "jsonParsed" }])) as { value?: ParsedAccount[] }).value ?? [] : [];
    const items: Discovery[] = addresses.map((address, i) => {
      const obs = i < detailed.length ? readMint(address, accounts[i] ?? null, "", "") : null;
      return { chain, address, standard: obs?.standard ?? "unknown", name: obs?.name ?? null, symbol: obs?.symbol ?? null, decimals: obs?.decimals ?? null, totalSupply: obs?.totalSupply ?? null, firstSeenBlock: slot, deployed: false, minted: mints.get(address) ?? false };
    });
    return { chain, endpoint: hostOf(rpc.url), head, fromBlock: slot, toBlock: slot, nextCursor: slot - 1, blocksRead: 1, blocksFailed: 0, items, fetchedAt: new Date().toISOString() };
  }),
  observe: (chain, address, offset) => withNode(chain, async (rpc) => {
    if (await rpc.one("getGenesisHash") !== "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d") throw new Error("Node reports a different chain");
    const reply = (await rpc.one("getAccountInfo", [address, { encoding: "jsonParsed", commitment: "finalized" }])) as { context?: { slot?: number }; value?: ParsedAccount };
    const obs = readMint(address, reply.value ?? null, hostOf(rpc.url), new Date().toISOString());
    if (!obs) throw new Error("This address is not a token mint");
    obs.block = reply.context?.slot ?? null;
    try {
      const largest = (await rpc.one("getTokenLargestAccounts", [address])) as { value?: { amount?: string }[] };
      const supply = BigInt(obs.totalSupply ?? "0");
      const top = (largest.value ?? []).slice(0, 10).reduce((sum, a) => sum + BigInt(a.amount ?? "0"), 0n);
      if (supply > 0n && largest.value?.length) obs.topHoldersPercent = Number((top * 10_000n) / supply) / 100;
    } catch { obs.unavailable.push("Largest holders (refused by the public node)"); }
    return obs;
  }, offset),
};

// ---------- Cosmos Hub ----------
type Denom = { base?: string; name?: string; symbol?: string; display?: string; denom_units?: { denom?: string; exponent?: number }[] };

async function rest(chain: string, path: string, offset = 0): Promise<{ body: unknown; endpoint: string }> {
  const list = ENDPOINTS[chain] ?? [];
  let last = "unavailable";
  for (let i = 0; i < list.length; i++) {
    const base = list[(i + offset) % list.length]!;
    try {
      const identity = await fetch(`${base}/cosmos/base/tendermint/v1beta1/blocks/latest`, { signal: AbortSignal.timeout(4_000) });
      if (!identity.ok) throw new Error("Chain identity unavailable");
      const header = ((await readLimited(identity)) as { block?: { header?: { chain_id?: string } } }).block?.header;
      if (header?.chain_id !== "cosmoshub-4") throw new Error("Node reports a different chain");
      const response = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(8_000), headers: { Accept: "application/json" } });
      if (!response.ok) { await response.body?.cancel(); throw new Error(`HTTP ${response.status}`); }
      return { body: await readLimited(response), endpoint: hostOf(base) };
    } catch (error) { last = error instanceof Error ? error.message : last; }
  }
  throw new Error(`No public node answered for this request (${last})`);
}

const denomItem = (d: Denom) => ({ name: text(d.name), symbol: text(d.symbol || d.display, 64), decimals: d.denom_units?.find((u) => u.denom === d.display)?.exponent ?? null });

const cosmos: ProtocolAdapter = {
  async discover(chain, cursor) {
    const key = cursor && /^[A-Za-z0-9+/=_-]{1,400}$/.test(cursor) ? `&pagination.key=${encodeURIComponent(cursor)}` : "";
    const { body, endpoint } = await rest(chain, `/cosmos/bank/v1beta1/denoms_metadata?pagination.limit=50${key}`);
    const page = body as { metadatas?: Denom[]; pagination?: { next_key?: string | null } };
    const items: Discovery[] = (page.metadatas ?? []).filter((d) => d.base).map((d) => ({ chain, address: d.base!, standard: "cosmos-denom", totalSupply: null, firstSeenBlock: 0, deployed: false, minted: false, ...denomItem(d) }));
    return { chain, endpoint, head: 0, fromBlock: 0, toBlock: 0, nextCursor: page.pagination?.next_key ?? null, blocksRead: 0, blocksFailed: 0, items, fetchedAt: new Date().toISOString() };
  },
  async observe(chain, address, offset) {
    const supply = await rest(chain, `/cosmos/bank/v1beta1/supply/by_denom?denom=${encodeURIComponent(address)}`, offset);
    const obs = emptyObservation(chain, address, "cosmos-denom", supply.endpoint, new Date().toISOString());
    obs.totalSupply = text((supply.body as { amount?: { amount?: string } }).amount?.amount);
    try {
      const meta = await rest(chain, `/cosmos/bank/v1beta1/denoms_metadata_by_query_string?denom=${encodeURIComponent(address)}`, offset);
      Object.assign(obs, denomItem((meta.body as { metadata?: Denom }).metadata ?? {}));
    } catch { obs.unavailable.push("Denomination metadata"); }
    return obs;
  },
};

export const ADAPTERS: Readonly<Partial<Record<string, ProtocolAdapter>>> = { evm, solana, cosmos };

export function adapterFor(chain: string): ProtocolAdapter {
  const network = networkById(chain);
  const adapter = network?.discovery ? ADAPTERS[network.protocol] : undefined;
  if (!adapter) throw new Error("This network has no adapter yet");
  return adapter;
}
