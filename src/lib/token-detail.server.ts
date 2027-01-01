import { identity } from "./engine-api.server";
import { loadRegistry } from "./registry.server";
import { dexLiquidity, verifyContract, type ContractProof } from "./rpc.server";

/** Identity, screening result and live on-chain evidence for one token. */
export async function tokenDetail(id: string) {
  if (id.startsWith("lore-")) {
    // Second-source records have no contract or link data; report only what is on record.
    const registry = await loadRegistry();
    const token = registry.tokens.find((t) => t.id === id);
    if (!token) throw new Error("Token is not in the registry");
    return {
      id, name: token.name, symbol: token.symbol, type: "token", network: "Not reported by provider", contracts: [], links: [], source: "CoinLore", fetchedAt: registry.fetchedAt,
      screeningFetchedAt: registry.fetchedAt,
      warning: registry.warning ?? null, stale: registry.stale ?? false,
      verified: false, watchReason: token.watchReason, excludedReason: null,
      category: { id: token.category, label: token.categoryLabel, group: token.group }, trust: token.trust, onChain: [], dexLiquidity: null,
    };
  }
  const [info, registry] = await Promise.all([identity(id).catch(() => null), loadRegistry().catch(() => null)]);
  const listed = registry?.tokens.find((t) => t.id === id) ?? null;
  if (!info) {
    if (!listed) throw new Error("Token details are temporarily unavailable. Retry later.");
    return {
      id, name: listed.name, symbol: listed.symbol, type: "unknown", network: "Not available",
      contracts: [], links: [], source: listed.provider, fetchedAt: registry!.fetchedAt,
      screeningFetchedAt: registry!.fetchedAt,
      warning: "Token metadata unavailable; showing the screened registry record. No contract or links are invented.",
      stale: registry?.stale ?? false, verified: listed.verified, watchReason: listed.watchReason, excludedReason: null,
      category: { id: listed.category, label: listed.categoryLabel, group: listed.group },
      trust: listed.trust, onChain: [], dexLiquidity: null,
    };
  }
  const evm = info.contracts.filter((c) => /^0x[0-9a-fA-F]{40}$/.test(c.address)).slice(0, 4);
  const firstContract = info.contracts[0]?.address;
  const [proofs, liquidity] = await Promise.all([
    Promise.all(evm.map((c) => verifyContract(c.network, c.address, info.symbol))),
    firstContract ? dexLiquidity(firstContract) : Promise.resolve(null),
  ]);
  return {
    ...info,
    warning: registry?.warning ?? null, stale: registry?.stale ?? false, screeningFetchedAt: registry?.fetchedAt ?? null,
    verified: Boolean(listed?.verified), watchReason: listed?.watchReason ?? null,
    excludedReason: listed ? null : registry?.excludedById.get(id) ?? (registry ? "outside-top-2000" : null),
    category: listed ? { id: listed.category, label: listed.categoryLabel, group: listed.group } : null,
    trust: listed?.trust ?? null,
    onChain: proofs.filter((p): p is ContractProof => p !== null),
    dexLiquidity: liquidity,
  };
}
