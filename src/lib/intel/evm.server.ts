/** EVM adapter: native discovery from block receipts, and read-only observations of one contract. */
import { fingerprint, readBytecode } from "./bytecode";
import { networkById } from "./networks";
import { hostOf, withNode, type Call, type Reply, type Rpc } from "./rpc-client.server";
import { emptyObservation, type Observation, type TokenStandard, type TransferProbe } from "./types";

export const TOPIC_TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
export const TOPIC_SINGLE = "0xc3d58168c5ae7397731d063d5bbf3d657854427343f4c083240f7aacaa2d0f62";
export const TOPIC_BATCH = "0x4a39dc06d4c0dbc64b70af90fd698a233a518aa5d07e595d983b8c0526c8f7fb";
const ZERO_TOPIC = `0x${"0".repeat(64)}`;
const SLOT_IMPLEMENTATION = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
const SLOT_ADMIN = "0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103";
const SLOT_LEGACY = "0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3";
/** Where simulated transfers pretend to go. Nothing is ever signed or sent. */
const PROBE_TARGET = "1111111111111111111111111111111111111112";

export const MAX_BLOCKS = 5;
const METADATA_LIMIT = 40;
const PROBE_HOLDERS = 5;

export type Discovery = {
  chain: string; address: string; standard: TokenStandard; name: string | null; symbol: string | null; decimals: number | null; totalSupply: string | null;
  firstSeenBlock: number; deployed: boolean; minted: boolean;
};
export type DiscoveryPage = {
  chain: string; endpoint: string; head: number; fromBlock: number; toBlock: number; nextCursor: number | null;
  blocksRead: number; blocksFailed: number; items: Discovery[]; fetchedAt: string;
};

export const toNumber = (v: unknown) => (typeof v === "string" && /^0x[0-9a-f]+$/i.test(v) ? Number(BigInt(v)) : null);
const toBig = (v: unknown) => (typeof v === "string" && /^0x[0-9a-f]{1,64}$/i.test(v) ? BigInt(v) : null);
const toAddress = (v: unknown) => (typeof v === "string" && /^0x0{24}[0-9a-f]{40}$/i.test(v) ? `0x${v.slice(-40).toLowerCase()}` : null);
const result = (reply: Reply | undefined) => (reply?.ok ? reply.result : null);

/** An ABI string or bytes32, kept as text only; control characters are preserved so rules can see them. */
export function decodeText(value: unknown): string | null {
  if (typeof value !== "string" || !/^0x[0-9a-f]*$/i.test(value) || value.length < 66) return null;
  const body = value.slice(2);
  let hex: string;
  if (body.length >= 128 && BigInt(`0x${body.slice(0, 64)}`) === 32n) {
    const length = Number(BigInt(`0x${body.slice(64, 128)}`));
    if (!(length > 0 && length <= 256)) return null;
    hex = body.slice(128, 128 + length * 2);
  } else hex = body.slice(0, 64).replace(/(00)+$/, "");
  if (!hex) return null;
  const bytes = new Uint8Array(hex.match(/../g)!.map((b) => parseInt(b, 16)));
  const text = new TextDecoder().decode(bytes).slice(0, 128);
  return text.trim() ? text : null;
}
const decimalsOf = (v: unknown) => { const n = toBig(v); return n !== null && n <= 36n ? Number(n) : null; };
const call = (to: string, data: string, from?: string): Call => ({ method: "eth_call", params: [from ? { from, to, data } : { to, data }, "latest"] });

/** Confirms the node serves the chain it claims to, so a misrouted endpoint cannot mix chains. */
async function assertChain(rpc: Rpc, chain: string): Promise<number> {
  const [id, block] = await rpc.batch([{ method: "eth_chainId" }, { method: "eth_blockNumber" }]);
  if (toNumber(result(id)) !== networkById(chain)?.chainId) throw new Error("Node reports a different chain");
  const head = toNumber(result(block));
  if (!head) throw new Error("Node reports no block height");
  return head;
}

type Log = { address?: string; topics?: string[] };
type Receipt = { contractAddress?: string | null; logs?: Log[] };
type Seen = { standard: TokenStandard; block: number; deployed: boolean; minted: boolean };

/** Finds token candidates in one block's receipts. */
export function readReceipts(receipts: readonly Receipt[], block: number, into: Map<string, Seen>) {
  const note = (address: string, patch: Partial<Seen>) => {
    const key = address.toLowerCase();
    const old = into.get(key) ?? { standard: "unknown" as TokenStandard, block, deployed: false, minted: false };
    into.set(key, { standard: patch.standard && patch.standard !== "unknown" ? patch.standard : old.standard, block: Math.min(old.block, block), deployed: old.deployed || Boolean(patch.deployed), minted: old.minted || Boolean(patch.minted) });
  };
  for (const receipt of receipts) {
    if (receipt.contractAddress && /^0x[0-9a-f]{40}$/i.test(receipt.contractAddress)) note(receipt.contractAddress, { deployed: true });
    for (const log of receipt.logs ?? []) {
      const topic = log.topics?.[0];
      if (!log.address || !topic) continue;
      if (topic === TOPIC_TRANSFER && log.topics!.length >= 3) note(log.address, { standard: log.topics!.length === 4 ? "erc721" : "erc20", minted: log.topics![1] === ZERO_TOPIC });
      else if (topic === TOPIC_SINGLE || topic === TOPIC_BATCH) note(log.address, { standard: "erc1155", minted: log.topics![2] === ZERO_TOPIC });
    }
  }
}

export async function discoverEvm(chain: string, before: number | null, blocks: number): Promise<DiscoveryPage> {
  return withNode(chain, async (rpc) => {
    const head = (await assertChain(rpc, chain)) - 2;
    const count = Math.max(1, Math.min(MAX_BLOCKS, Math.floor(blocks) || 1));
    const toBlock = before !== null ? Math.min(before, head) : head;
    const fromBlock = Math.max(0, toBlock - count + 1);
    const numbers = Array.from({ length: toBlock - fromBlock + 1 }, (_, i) => fromBlock + i);
    const seen = new Map<string, Seen>();
    const reads = await Promise.allSettled(numbers.map((n) => rpc.one("eth_getBlockReceipts", [`0x${n.toString(16)}`])));
    let failed = 0;
    reads.forEach((read, i) => {
      if (read.status === "fulfilled" && Array.isArray(read.value)) readReceipts(read.value as Receipt[], numbers[i]!, seen);
      else failed++;
    });
    // A page with a hole would be recorded as scanned, so it is all or nothing.
    if (failed) throw new Error(`${failed} of ${numbers.length} blocks could not be read`);

    const entries = [...seen.entries()];
    const detailed = entries.slice(0, METADATA_LIMIT);
    const calls = detailed.flatMap(([a]) => [call(a, "0x06fdde03"), call(a, "0x95d89b41"), call(a, "0x313ce567"), call(a, "0x18160ddd")]);
    const replies: Reply[] = [];
    for (let i = 0; i < calls.length; i += 40) {
      replies.push(...await rpc.batch(calls.slice(i, i + 40)).catch(() => calls.slice(i, i + 40).map((): Reply => ({ ok: false, code: 0, message: "Unread" }))));
    }
    const items: Discovery[] = [];
    entries.forEach(([address, found], i) => {
      const meta = i < detailed.length;
      const name = meta ? decodeText(result(replies[i * 4])) : null;
      const symbol = meta ? decodeText(result(replies[i * 4 + 1])) : null;
      const decimals = meta ? decimalsOf(result(replies[i * 4 + 2])) : null;
      const supply = meta ? toBig(result(replies[i * 4 + 3])) : null;
      let standard = found.standard;
      if (standard === "unknown") {
        // A deployment with no events counts only if it answers like a token.
        if (symbol !== null && supply !== null) standard = decimals !== null ? "erc20" : "erc721";
        else if (meta) return;
      }
      items.push({ chain, address, standard, name, symbol, decimals, totalSupply: supply === null ? null : supply.toString(), firstSeenBlock: found.block, deployed: found.deployed, minted: found.minted });
    });
    return { chain, endpoint: hostOf(rpc.url), head, fromBlock, toBlock, nextCursor: fromBlock > 0 ? fromBlock - 1 : null, blocksRead: numbers.length, blocksFailed: 0, items, fetchedAt: new Date().toISOString() };
  });
}

/** Simulates a 1-unit transfer from recent recipients. Read-only: eth_call never changes state. */
async function probeTransfers(rpc: Rpc, token: string, head: number): Promise<TransferProbe | null> {
  let logs: unknown = null;
  for (const span of [2000, 200, 20]) {
    try { logs = await rpc.one("eth_getLogs", [{ address: token, topics: [TOPIC_TRANSFER], fromBlock: `0x${Math.max(0, head - span).toString(16)}`, toBlock: "latest" }]); break; }
    catch { /* too many results or range refused: try a narrower one */ }
  }
  if (!Array.isArray(logs)) return null;
  const recipients = [...new Set((logs as Log[]).reverse().map((l) => toAddress(l.topics?.[2])).filter((a): a is string => a !== null))]
    .filter((a) => !/^0x0{38}/.test(a) && !a.endsWith("dead") && a !== token.toLowerCase()).slice(0, PROBE_HOLDERS * 3);
  const balances = await rpc.batch(recipients.map((holder) => call(token, `0x70a08231${holder.slice(2).padStart(64, "0")}`)));
  const holders = recipients.filter((_, i) => (toBig(result(balances[i])) ?? 0n) > 0n).slice(0, PROBE_HOLDERS);
  const data = `0xa9059cbb${PROBE_TARGET.padStart(64, "0")}${"1".padStart(64, "0")}`;
  const replies = await rpc.batch(holders.map((holder) => call(token, data, holder)));
  const sample: TransferProbe["sample"] = [];
  holders.forEach((holder, i) => {
    const reply = replies[i];
    if (!reply) return;
    if (reply.ok) {
      const value = reply.result;
      // Old tokens return nothing; only an explicit `false` is a refusal.
      const refused = typeof value === "string" && value.length === 66 && BigInt(value) === 0n;
      sample.push({ holder, ok: !refused, reason: refused ? "returned false" : null });
    } else if (reply.code === 3 || /revert/i.test(reply.message)) sample.push({ holder, ok: false, reason: reply.message });
    // Any other node error is not evidence about the token.
  });
  return { attempted: sample.length, reverted: sample.filter((s) => !s.ok).length, sample };
}

export async function observeEvm(chain: string, address: string, offset = 0): Promise<Observation> {
  const target = address.toLowerCase();
  return withNode(chain, async (rpc) => {
    const head = await assertChain(rpc, chain);
    const slot = (key: string): Call => ({ method: "eth_getStorageAt", params: [target, key, "latest"] });
    const replies = await rpc.batch([
      { method: "eth_getCode", params: [target, "latest"] }, call(target, "0x06fdde03"), call(target, "0x95d89b41"), call(target, "0x313ce567"), call(target, "0x18160ddd"),
      call(target, "0x8da5cb5b"), call(target, "0x5c975abb"), slot(SLOT_IMPLEMENTATION), slot(SLOT_ADMIN), slot(SLOT_LEGACY),
      call(target, `0x01ffc9a780ac58cd${"0".repeat(56)}`), call(target, `0x01ffc9a7d9b67a26${"0".repeat(56)}`),
    ]);
    const code = result(replies[0]);
    if (typeof code !== "string") throw new Error("Node did not return contract code");
    const supports = (i: number) => (toBig(result(replies[i])) ?? 0n) === 1n;
    const decimals = decimalsOf(result(replies[3]));
    const standard: TokenStandard = supports(10) ? "erc721" : supports(11) ? "erc1155" : decimals !== null || toBig(result(replies[4])) !== null ? "erc20" : "unknown";
    const obs = emptyObservation(chain, target, standard, hostOf(rpc.url), new Date().toISOString());
    obs.block = head;
    obs.name = decodeText(result(replies[1]));
    obs.symbol = decodeText(result(replies[2]));
    obs.decimals = decimals;
    obs.totalSupply = toBig(result(replies[4]))?.toString() ?? null;
    if (code.length <= 2) { obs.codeBytes = 0; obs.unavailable.push("No contract code at this address"); return obs; }
    const facts = readBytecode(code);
    obs.codeBytes = facts.bytes;
    obs.codeHash = fingerprint(code);
    obs.owner = toAddress(result(replies[5]));
    const paused = toBig(result(replies[6]));
    obs.paused = paused === null ? null : paused === 1n;

    const slotAddress = (i: number) => { const a = toAddress(result(replies[i])); return a && !/^0x0{40}$/.test(a) ? a : null; };
    const implementation = slotAddress(7) ?? slotAddress(9) ?? facts.minimalProxy;
    let selectors = facts.selectors, delegate = facts.hasDelegatecall, destruct = facts.hasSelfdestruct;
    if (implementation) {
      obs.proxy = { kind: facts.minimalProxy ? "eip1167" : "eip1967", implementation, admin: slotAddress(8) };
      try {
        const logic = await rpc.one("eth_getCode", [implementation, "latest"]);
        if (typeof logic === "string" && logic.length > 2) {
          const inner = readBytecode(logic);
          selectors = [...new Set([...selectors, ...inner.selectors])];
          delegate = true; destruct = destruct || inner.hasSelfdestruct;
          obs.codeHash = fingerprint(code + logic);
        } else obs.unavailable.push("Implementation code");
      } catch { obs.unavailable.push("Implementation code"); }
    }
    obs.selectors = selectors; obs.hasDelegatecall = delegate; obs.hasSelfdestruct = destruct;
    if (standard === "erc20") {
      obs.transferProbe = await probeTransfers(rpc, target, head).catch(() => null);
      if (!obs.transferProbe?.attempted) obs.unavailable.push("No recent holder to simulate a transfer from");
    }
    return obs;
  }, offset);
}
