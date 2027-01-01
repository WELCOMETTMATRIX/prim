/**
 * Deterministic scam and risk detection. Each rule turns observed facts into an inspectable
 * finding. A name, a price, thin liquidity or a recent deployment never prove fraud.
 */
import { KNOWN_MALICIOUS, RECOGNIZED, recognizedAt } from "./reference";
import { RULES_VERSION, tokenKey, type Finding, type Observation, type Severity } from "./types";

type Draft = Pick<Finding, "rule" | "category" | "title" | "severity" | "confidence" | "method" | "evidence"> & { proof?: boolean };

const SELECTORS = {
  mint: ["40c10f19", "a0712d68", "449a52f8", "cc872b66"],
  blacklist: ["f9f92be4", "0ecb93c0", "455a4396", "153b0d1e", "9c0db5f3", "d34628cc", "342aa8b5", "00b8cf2a", "8d1fdf2f"],
  fees: ["69fe0e2d", "0b78f9c0", "2e5bb6ff", "c4081a4c", "c647b20e", "8b4cee08", "c17b5b8c"],
  trading: ["8a8c523c", "c2e5ec04", "c9567bf9"],
  limits: ["ec28438a", "ea1644d5", "d543dbeb"],
  pause: ["8456cb59"],
  seize: ["33bebb77", "f3bdc228", "e2f72f03"],
} as const;
export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const DEAD = "0x000000000000000000000000000000000000dead";

const LINK = /(https?:\/\/|www\.|t\.me\/|\b[a-z0-9-]{2,}\s?\.\s?(com|io|org|net|xyz|app|finance|vip|top|site|claim|gift|cc|ru|cn)\b)/i;
const LURE = /\b(claim|airdrop|reward|visit|redeem|voucher|bonus|eligible|giveaway)\b/i;
// Zero-width, bidirectional override and control characters.
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/;
const CONFUSABLE: Record<string, string> = { "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "х": "x", "у": "y", "і": "i", "ѕ": "s", "т": "t", "м": "m", "н": "h", "к": "k", "в": "b", "ԁ": "d", "ο": "o", "α": "a", "ε": "e", "ι": "i", "ν": "v", "ρ": "p", "τ": "t", "υ": "u", "₮": "t" };

export const skeleton = (text: string) =>
  [...text.normalize("NFKD").toLowerCase()].map((c) => CONFUSABLE[c] ?? c).join("").replace(/[^a-z0-9]/g, "");

const short = (a: string) => `${a.slice(0, 8)}…${a.slice(-6)}`;
const has = (obs: Observation, group: keyof typeof SELECTORS) => SELECTORS[group].filter((s) => obs.selectors?.includes(s));

function metadataRules(obs: Observation, out: Draft[]) {
  const text = `${obs.name ?? ""} ${obs.symbol ?? ""}`;
  if (!text.trim()) return;
  if (LINK.test(text) && LURE.test(text)) {
    out.push({ rule: "metadata.phishing-lure", category: "metadata", title: "Token name is a lure to a website", severity: "medium", confidence: 0.95, method: "metadata",
      evidence: [`The token calls itself "${text.trim().slice(0, 120)}"`, "Claim wording with a link is a phishing warning, not proof the website or token is malicious"] });
  } else if (LINK.test(text)) {
    out.push({ rule: "metadata.link", category: "metadata", title: "Web link inside the token name", severity: "medium", confidence: 0.7, method: "metadata", evidence: [`Name or symbol: "${text.trim().slice(0, 120)}"`] });
  }
  if (HIDDEN.test(text)) {
    out.push({ rule: "metadata.hidden-characters", category: "metadata", title: "Invisible characters in the token name", severity: "medium", confidence: 0.9, method: "metadata", evidence: ["The name or symbol contains characters that do not display and can disguise a copy"] });
  }
}

function impersonationRules(obs: Observation, out: Draft[]) {
  if (recognizedAt(obs.chain, obs.address) || !obs.symbol) return;
  const symbol = skeleton(obs.symbol), name = skeleton(obs.name ?? "");
  const twin = RECOGNIZED.find((t) => t.chain === obs.chain && skeleton(t.symbol) === symbol);
  if (!twin) return;
  const sameName = name === skeleton(twin.name);
  out.push({ rule: "identity.impersonation", category: "identity", title: `Uses the ticker of ${twin.symbol} at a different address`, severity: "medium", confidence: sameName ? 0.8 : 0.55, method: "metadata",
    evidence: [`Reports symbol "${obs.symbol}"${sameName ? ` and name "${obs.name}"` : ""}`, `The recognised ${twin.name} contract is ${twin.address}`, "Sharing a ticker is not proof of fraud; check the address before trusting it"] });
}

function transferRules(obs: Observation, out: Draft[]) {
  const probe = obs.transferProbe;
  if (obs.paused === true) {
    out.push({ rule: "state.paused", category: "transfer", title: "Transfers are paused right now", severity: "high", confidence: 0.95, method: "contract-call", evidence: ["paused() returns true"] });
    return;
  }
  if (!probe || probe.attempted === 0 || probe.reverted === 0) return;
  const failures = probe.sample.filter((s) => !s.ok).map((s) => `Simulated transfer from ${short(s.holder)} failed: ${s.reason ?? "returned false"}`);
  if (probe.reverted === probe.attempted && probe.attempted >= 2) {
    const controls = [...has(obs, "blacklist"), ...has(obs, "trading")];
    const traded = (obs.market?.pools ?? 0) > 0;
    // Plain transfers do not test a successful buy or a blocked sell. Never claim a honeypot from these alone.
    const confirmed = false;
    out.push({ rule: "transfer.honeypot", category: "transfer", title: confirmed ? "Honeypot: holders can buy but cannot move it" : "Holders could not move the token in simulation", severity: confirmed ? "critical" : "high",
      confidence: confirmed ? 0.9 : 0.65, method: "simulation", proof: confirmed,
      evidence: [`${probe.reverted} of ${probe.attempted} recent holders failed a plain transfer`, ...failures.slice(0, 3),
        ...(controls.length ? [`The code has transfer-control functions (${controls.join(", ")})`] : []), ...(traded ? [`Pools exist for this token (${obs.market!.source})`] : [])] });
  } else {
    out.push({ rule: "transfer.partial-block", category: "transfer", title: "Some holders could not move the token", severity: "medium", confidence: 0.5, method: "simulation", evidence: [`${probe.reverted} of ${probe.attempted} simulated transfers failed`, ...failures.slice(0, 3)] });
  }
}

function codeRules(obs: Observation, out: Draft[]) {
  if (!obs.selectors) return;
  const renounced = obs.owner === ZERO_ADDRESS || obs.owner === DEAD;
  const who = renounced ? "ownership is renounced" : obs.owner ? `owner is ${short(obs.owner)}` : "no owner() function, so the controller is unknown";
  const power = (group: keyof typeof SELECTORS, rule: string, category: Finding["category"], title: string, severity: Severity) => {
    const found = has(obs, group);
    if (!found.length) return;
    out.push({ rule, category, title, severity: renounced && severity !== "high" ? "low" : severity, confidence: 0.75, method: "bytecode",
      evidence: [`Function selectors in the code: ${found.join(", ")}`, `Who can call it: ${who}`, "A capability is not proof it has been abused"] });
  };
  power("seize", "ownership.seize-funds", "ownership", "Issuer can move or destroy a holder's balance", "high");
  power("mint", "supply.mintable", "supply", "Supply can be increased", "medium");
  power("blacklist", "ownership.blacklist", "ownership", "Addresses can be blocked", "medium");
  power("fees", "transfer.adjustable-fees", "transfer", "Transaction tax can be changed", "medium");
  power("trading", "transfer.trading-switch", "ownership", "Trading can be switched on or off", "medium");
  power("limits", "transfer.limits", "ownership", "Transfer size limits can be set", "low");
  power("pause", "ownership.pausable", "ownership", "Transfers can be paused", "medium");
  if (obs.proxy?.kind === "eip1967") {
    out.push({ rule: "upgrade.proxy", category: "upgrade", title: "Upgradeable: the code can be replaced", severity: "medium", confidence: 0.95, method: "contract-call",
      evidence: [`Implementation ${obs.proxy.implementation}`, obs.proxy.admin ? `Admin ${obs.proxy.admin}` : "Admin not readable from the standard slot"] });
  }
  if (obs.hasSelfdestruct) out.push({ rule: "upgrade.selfdestruct", category: "upgrade", title: "Code contains a self-destruct instruction", severity: "medium", confidence: 0.6, method: "bytecode", evidence: ["SELFDESTRUCT opcode present in runtime code"] });
}

function solanaRules(obs: Observation, out: Draft[]) {
  if (obs.standard !== "spl" && obs.standard !== "spl-2022") return;
  if (obs.topHoldersPercent !== null && obs.topHoldersPercent > 70) out.push({ rule: "holders.concentrated", category: "holders", title: "Supply is concentrated in ten accounts", severity: "medium", confidence: 0.6, method: "account-data", evidence: [`${obs.topHoldersPercent.toFixed(1)}% of supply sits in the ten largest accounts`, "Pools and exchange wallets can be among them"] });
  if (obs.mintAuthority) out.push({ rule: "supply.mint-authority", category: "supply", title: "Mint authority is active: supply can grow", severity: "medium", confidence: 0.99, method: "account-data", evidence: [`Mint authority ${obs.mintAuthority}`] });
  if (obs.freezeAuthority) out.push({ rule: "ownership.freeze-authority", category: "ownership", title: "Freeze authority is active: accounts can be frozen", severity: "medium", confidence: 0.99, method: "account-data", evidence: [`Freeze authority ${obs.freezeAuthority}`] });
  for (const ext of obs.extensions ?? []) {
    const draft = (rule: string, title: string, severity: Severity): Draft => ({ rule, category: "transfer", title, severity, confidence: 0.95, method: "account-data", evidence: [`Token-2022 extension ${ext.name}${ext.detail ? `: ${ext.detail}` : ""}`] });
    if (ext.name === "permanentDelegate") out.push(draft("ownership.permanent-delegate", "A delegate can move or burn anyone's tokens", "high"));
    else if (ext.name === "defaultAccountState" && ext.detail === "frozen") out.push(draft("transfer.default-frozen", "New accounts start frozen", "high"));
    else if (ext.name === "transferHook") out.push(draft("transfer.hook", "A custom program runs on every transfer", "medium"));
    else if (ext.name === "pausableConfig") out.push(draft("ownership.pausable", "Transfers can be paused", "medium"));
    else if (ext.name === "transferFeeConfig") {
      const percent = Number(/([\d.]+)%/.exec(ext.detail)?.[1] ?? 0);
      if (percent > 0) out.push(draft("transfer.fee", `Transfer tax of ${percent}%`, percent > 10 ? "high" : "low"));
    }
  }
}

/** Changes between two reads of the same token. */
function behaviourRules(obs: Observation, previous: Observation | undefined, out: Draft[]) {
  if (!previous || tokenKey(previous.chain, previous.address) !== tokenKey(obs.chain, obs.address)) return;
  const before = previous.market?.liquidityUsd ?? 0, after = obs.market?.liquidityUsd;
  if (before >= 25_000 && after !== undefined && after < before * 0.1) {
    out.push({ rule: "market.liquidity-removed", category: "market", title: "Most pool liquidity disappeared", severity: "high", confidence: 0.7, method: "third-party",
      evidence: [`$${Math.round(before).toLocaleString("en-US")} at ${previous.observedAt}`, `$${Math.round(after).toLocaleString("en-US")} at ${obs.observedAt}`, `Reported by ${obs.market!.source}`] });
  }
  if (previous.totalSupply && obs.totalSupply && /^\d+$/.test(previous.totalSupply) && /^\d+$/.test(obs.totalSupply) && previous.totalSupply !== "0") {
    const a = BigInt(previous.totalSupply), b = BigInt(obs.totalSupply);
    if (b > a + a / 10n) out.push({ rule: "supply.jump", category: "supply", title: "Supply grew by more than 10% between checks", severity: "medium", confidence: 0.9, method: "contract-call", evidence: [`${a} at block ${previous.block ?? "?"}`, `${b} at block ${obs.block ?? "?"}`] });
  }
  if (previous.proxy && obs.proxy && previous.proxy.implementation !== obs.proxy.implementation) {
    out.push({ rule: "upgrade.implementation-changed", category: "upgrade", title: "The contract was upgraded", severity: "high", confidence: 0.95, method: "contract-call", evidence: [`Was ${previous.proxy.implementation}`, `Now ${obs.proxy.implementation}`] });
  }
}

export type DetectContext = {
  previous?: Observation | undefined;
  /** Code fingerprints of tokens already confirmed as scams, mapped to their identity. */
  scamCode?: ReadonlyMap<string, string> | undefined;
};

export function detect(obs: Observation, context: DetectContext = {}): Finding[] {
  const drafts: Draft[] = [];
  const token = tokenKey(obs.chain, obs.address);
  const listed = KNOWN_MALICIOUS.find((m) => tokenKey(m.chain, m.address) === token);
  if (listed) drafts.push({ rule: "identity.known-malicious", category: "identity", title: "Reported as a malicious contract", severity: "critical", confidence: 0.99, method: "third-party", proof: true, evidence: [`Source: ${listed.source}`] });
  metadataRules(obs, drafts);
  impersonationRules(obs, drafts);
  transferRules(obs, drafts);
  codeRules(obs, drafts);
  solanaRules(obs, drafts);
  behaviourRules(obs, context.previous, drafts);
  const twin = obs.codeHash ? context.scamCode?.get(obs.codeHash) : undefined;
  // Minimal proxies share code by design, so a code match means nothing for them.
  if (twin && twin !== token && obs.proxy?.kind !== "eip1167") {
    drafts.push({ rule: "identity.scam-code-match", category: "identity", title: "Same code as a confirmed scam", severity: "high", confidence: 0.7, method: "bytecode", evidence: [`Identical runtime code to ${twin}`] });
  }
  // Issuer controls on a recognised contract are documented behaviour: keep them visible, at low severity.
  const known = recognizedAt(obs.chain, obs.address);
  return drafts.map((d) => {
    const issuerControl = known && ["ownership", "supply", "upgrade", "transfer"].includes(d.category) && d.method !== "simulation" && d.rule !== "state.paused" && d.rule !== "upgrade.implementation-changed";
    return {
      ...d, id: `${token}#${d.rule}`, ruleVersion: RULES_VERSION, token, chain: obs.chain, address: obs.address,
      severity: issuerControl ? "low" as const : d.severity,
      evidence: issuerControl ? [...d.evidence, `${known.symbol} is a recognised contract: treated as a documented issuer control`] : d.evidence,
      block: obs.block, proof: d.proof ?? false, detectedAt: obs.observedAt, lastSeenAt: obs.observedAt, state: "active" as const, note: null,
    };
  });
}
