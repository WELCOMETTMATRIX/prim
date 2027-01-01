/** Network registry: what exists and what this engine can really do on it. Client-safe. */
export type Protocol = "evm" | "solana" | "cosmos" | "bitcoin" | "other";
export type Network = {
  id: string; name: string; protocol: Protocol;
  /** Native discovery and per-token trust reads are implemented and tested. */
  discovery: boolean;
  trust: boolean;
  chainId?: number;
  note: string;
};

const evm = (id: string, name: string, chainId: number): Network => ({ id, name, protocol: "evm", discovery: true, trust: true, chainId, note: "Block receipts: deployments, ERC-20/721/1155 events. History depth depends on the public node" });
const planned = (id: string, name: string): Network => ({ id, name, protocol: "other", discovery: false, trust: false, note: "No adapter yet" });

export const NETWORKS: readonly Network[] = [
  evm("ethereum", "Ethereum", 1), evm("bsc", "BNB Chain", 56), evm("base", "Base", 8453), evm("arbitrum", "Arbitrum One", 42161),
  evm("polygon", "Polygon", 137), evm("optimism", "Optimism", 10), evm("avalanche", "Avalanche C-Chain", 43114), evm("gnosis", "Gnosis", 100),
  evm("fantom", "Fantom Opera", 250), evm("sonic", "Sonic", 146),
  { id: "solana", name: "Solana", protocol: "solana", discovery: true, trust: true, note: "SPL and Token-2022 mints seen in recent blocks" },
  { id: "cosmos", name: "Cosmos Hub", protocol: "cosmos", discovery: true, trust: true, note: "Bank denominations with metadata, including factory tokens" },
  { id: "bitcoin", name: "Bitcoin", protocol: "bitcoin", discovery: false, trust: false, note: "Node status only. Runes and inscriptions need an indexer; plain coins are not tokens" },
  planned("tron", "TRON"), planned("litecoin", "Litecoin"), planned("dogecoin", "Dogecoin"), planned("bitcoin-cash", "Bitcoin Cash"), planned("xrpl", "XRP Ledger"),
  planned("polkadot", "Polkadot"), planned("cardano", "Cardano"), planned("sui", "Sui"), planned("aptos", "Aptos"), planned("ton", "TON"), planned("near", "NEAR"), planned("algorand", "Algorand"),
];

export const DISCOVERY_NETWORKS = NETWORKS.filter((n) => n.discovery);
export function networkById(id: string): Network | undefined {
  return NETWORKS.find((n) => n.id === id);
}

/** Address shape per protocol. Anything else is rejected before a node is contacted. */
export function isAddress(chain: string, address: string): boolean {
  const protocol = networkById(chain)?.protocol;
  if (protocol === "evm") return /^0x[0-9a-fA-F]{40}$/.test(address);
  if (protocol === "solana") return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address);
  if (protocol === "cosmos") return /^[a-zA-Z][a-zA-Z0-9/:._-]{2,127}$/.test(address) && !address.includes("..");
  return false;
}
