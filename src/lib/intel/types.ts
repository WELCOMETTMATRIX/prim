/**
 * Shared shapes of the intelligence engine. Pure data: used by the server adapters, the public API
 * and the browser engine alike. No AI: every result comes from the versioned rules in this folder.
 */
export const RULES_VERSION = "2027.01.1";

export type TokenStandard =
  | "erc20" | "erc721" | "erc1155" | "spl" | "spl-2022" | "cosmos-denom" | "unknown";

export type RiskStatus =
  | "confirmed_scam" | "high_risk" | "suspicious" | "warning"
  | "unverified" | "insufficient_data" | "no_known_issues" | "verified";

export type Grade = "AAA" | "AA" | "A" | "B" | "C" | "D" | "U";
export type Severity = "critical" | "high" | "medium" | "low" | "info";

export type TokenRef = { chain: string; address: string };

/** One identity per (chain, address). EVM addresses are case-insensitive; other chains are not. */
export function tokenKey(chain: string, address: string): string {
  return `${chain}:${/^0x[0-9a-f]{40}$/i.test(address) ? address.toLowerCase() : address}`;
}

export type TransferProbe = {
  /** Holders a plain transfer was simulated from, without signing or sending anything. */
  attempted: number;
  reverted: number;
  sample: { holder: string; ok: boolean; reason: string | null }[];
};

/**
 * Facts read from a node (and, separately marked, from third parties). `null` means "not read",
 * which is never the same as "no".
 */
export type Observation = {
  chain: string;
  address: string;
  standard: TokenStandard;
  block: number | null;
  observedAt: string;
  endpoint: string;
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  totalSupply: string | null;
  /** EVM */
  codeBytes: number | null;
  codeHash: string | null;
  /** 4-byte selectors found in the runtime code (and the proxy implementation's). */
  selectors: string[] | null;
  hasDelegatecall: boolean | null;
  hasSelfdestruct: boolean | null;
  proxy: { kind: "eip1967" | "eip1167"; implementation: string; admin: string | null } | null;
  /** `null` when the contract has no owner() function; the zero address means renounced. */
  owner: string | null;
  paused: boolean | null;
  transferProbe: TransferProbe | null;
  /** Solana */
  mintAuthority: string | null | undefined;
  freezeAuthority: string | null | undefined;
  extensions: { name: string; detail: string }[] | null;
  /** Share of supply held by the ten largest accounts, when the node will say. */
  topHoldersPercent: number | null;
  /** Third party, never proof of anything by itself. */
  market: { source: string; liquidityUsd: number; volume24hUsd: number; pools: number; deepestDex: string } | null;
  /** Reads that failed, by name. */
  unavailable: string[];
};

export function emptyObservation(chain: string, address: string, standard: TokenStandard, endpoint: string, observedAt: string): Observation {
  return {
    chain, address, standard, endpoint, observedAt, block: null, name: null, symbol: null, decimals: null, totalSupply: null,
    codeBytes: null, codeHash: null, selectors: null, hasDelegatecall: null, hasSelfdestruct: null, proxy: null, owner: null,
    paused: null, transferProbe: null, mintAuthority: undefined, freezeAuthority: undefined, extensions: null, topHoldersPercent: null, market: null, unavailable: [],
  };
}

export type Finding = {
  /** Stable for the same token and rule, so a re-scan updates instead of duplicating. */
  id: string;
  rule: string;
  ruleVersion: string;
  token: string;
  chain: string;
  address: string;
  category: "transfer" | "supply" | "ownership" | "upgrade" | "identity" | "metadata" | "holders" | "market";
  title: string;
  severity: Severity;
  /** 0..1: how sure the rule is that what it describes is present. */
  confidence: number;
  method: "bytecode" | "contract-call" | "simulation" | "account-data" | "metadata" | "third-party";
  evidence: string[];
  block: number | null;
  /** True only for evidence strong enough to call the token a scam by itself. */
  proof: boolean;
  detectedAt: string;
  lastSeenAt: string;
  state: "active" | "resolved" | "dismissed";
  note: string | null;
};

export type TrustProfile = {
  token: string;
  chain: string;
  address: string;
  name: string | null;
  symbol: string | null;
  standard: TokenStandard;
  status: RiskStatus;
  /** `null` when there is too little evidence to score. */
  score: number | null;
  grade: Grade;
  /** 0..1: how much of the expected evidence was actually read. */
  confidence: number;
  findings: Finding[];
  positives: string[];
  missing: string[];
  rulesVersion: string;
  analyzedAt: string;
};

export const STATUS_INFO: Record<RiskStatus, { label: string; mark: string; tone: "bad" | "warn" | "neutral" | "good"; about: string }> = {
  confirmed_scam: { label: "Confirmed scam", mark: "✖", tone: "bad", about: "Direct evidence of a malicious mechanism" },
  high_risk: { label: "High risk", mark: "▲", tone: "bad", about: "Serious powers that can take or freeze holders' funds" },
  suspicious: { label: "Suspicious", mark: "!", tone: "warn", about: "Patterns that need a closer look" },
  warning: { label: "Warning", mark: "!", tone: "warn", about: "Controls worth knowing about" },
  unverified: { label: "Unverified", mark: "?", tone: "neutral", about: "Read on chain, but not enough to vouch for it" },
  insufficient_data: { label: "Insufficient data", mark: "…", tone: "neutral", about: "Too little could be read to judge" },
  no_known_issues: { label: "No known issues", mark: "○", tone: "good", about: "Checks ran and found nothing. Not a guarantee" },
  verified: { label: "Verified", mark: "✓", tone: "good", about: "Recognised contract with clean checks. Not a guarantee" },
};
