/**
 * One trust profile per token. Technical trust and security risk only: market quality is screened
 * separately (lib/trust.ts). A score never overrides a finding, and missing evidence is never "safe".
 */
import { recognizedAt } from "./reference";
import { ZERO_ADDRESS } from "./scam-engine";
import { RULES_VERSION, tokenKey, type Finding, type Grade, type Observation, type RiskStatus, type Severity, type TrustProfile } from "./types";

const PENALTY: Record<Severity, number> = { critical: 80, high: 35, medium: 12, low: 3, info: 0 };
const CEILING: Partial<Record<RiskStatus, number>> = { confirmed_scam: 10, high_risk: 45, suspicious: 60, warning: 84, unverified: 69, no_known_issues: 84 };

export function gradeForScore(score: number | null): Grade {
  if (score === null) return "U";
  return score >= 95 ? "AAA" : score >= 85 ? "AA" : score >= 70 ? "A" : score >= 50 ? "B" : score >= 30 ? "C" : "D";
}

/** What should have been read for this kind of token, and whether it was. */
function coverage(obs: Observation): { label: string; got: boolean }[] {
  const base = [
    { label: "Name", got: obs.name !== null },
    { label: "Symbol", got: obs.symbol !== null },
    { label: "Total supply", got: obs.totalSupply !== null },
  ];
  if (obs.standard === "erc20") return [...base, { label: "Decimals", got: obs.decimals !== null }, { label: "Contract code", got: obs.selectors !== null }, { label: "Transfer simulation", got: (obs.transferProbe?.attempted ?? 0) > 0 }];
  if (obs.standard === "spl" || obs.standard === "spl-2022") return [{ label: "Decimals", got: obs.decimals !== null }, { label: "Total supply", got: obs.totalSupply !== null }, { label: "Mint authority", got: obs.mintAuthority !== undefined }, { label: "Freeze authority", got: obs.freezeAuthority !== undefined }];
  if (obs.standard === "erc721" || obs.standard === "erc1155") return [base[0]!, base[1]!, { label: "Contract code", got: obs.selectors !== null }];
  return base;
}

/** Things no keyless node can answer; listed so their absence is never mistaken for a pass. */
const NOT_AVAILABLE = ["Holder distribution (needs an indexer or a full history replay)", "Deployer history (needs an archive scan)", "Wash-trading and wallet clustering (needs full trade history)"];

export function statusFor(findings: readonly Finding[], confidence: number, recognized: boolean, simulated: boolean): RiskStatus {
  const active = findings.filter((f) => f.state === "active");
  if (active.some((f) => f.proof)) return "confirmed_scam";
  if (active.some((f) => f.severity === "critical" || f.severity === "high")) return "high_risk";
  const medium = active.filter((f) => f.severity === "medium");
  if (medium.some((f) => f.category === "identity" || f.category === "metadata" || f.rule.startsWith("transfer.partial")) || medium.length >= 3) return "suspicious";
  if (medium.length) return "warning";
  if (confidence < 0.5) return "insufficient_data";
  if (recognized && confidence >= 0.8 && simulated) return "verified";
  return confidence >= 0.8 && simulated ? "no_known_issues" : "unverified";
}

export function assess(obs: Observation, findings: Finding[]): TrustProfile {
  const checks = coverage(obs);
  const confidence = Math.round((checks.filter((c) => c.got).length / checks.length) * 100) / 100;
  const recognized = Boolean(recognizedAt(obs.chain, obs.address));
  const fungible = obs.standard === "erc20";
  const simulated = fungible ? (obs.transferProbe?.attempted ?? 0) > 0 : obs.standard === "spl" || obs.standard === "spl-2022";
  const status = statusFor(findings, confidence, recognized, simulated);

  const positives: string[] = [];
  if (recognized) positives.push("Recognised contract address for its ticker");
  if (obs.owner === ZERO_ADDRESS) positives.push("Ownership renounced");
  if (obs.transferProbe && obs.transferProbe.attempted > 0 && obs.transferProbe.reverted === 0) positives.push(`${obs.transferProbe.attempted} recent holders could transfer in simulation`);
  if (obs.mintAuthority === null) positives.push("Mint authority revoked: supply is fixed");
  if (obs.freezeAuthority === null) positives.push("No freeze authority");
  if (obs.selectors && !obs.proxy) positives.push("Not an upgradeable proxy");

  const active = findings.filter((f) => f.state === "active");
  let score: number | null = null;
  if (active.length || status !== "insufficient_data") {
    const raw = (recognized ? 100 : 60 + positives.length * 7) - active.reduce((sum, f) => sum + PENALTY[f.severity], 0);
    score = Math.max(0, Math.min(CEILING[status] ?? 100, raw));
  }
  return {
    token: tokenKey(obs.chain, obs.address), chain: obs.chain, address: obs.address, name: obs.name, symbol: obs.symbol, standard: obs.standard,
    status, score, grade: gradeForScore(score), confidence, findings, positives,
    missing: [...checks.filter((c) => !c.got).map((c) => `${c.label} not read`), ...(obs.market ? [] : ["Market data not available"]), ...obs.unavailable, ...(obs.topHoldersPercent === null ? NOT_AVAILABLE : NOT_AVAILABLE.slice(1))],
    rulesVersion: RULES_VERSION, analyzedAt: obs.observedAt,
  };
}

/**
 * Merges a fresh assessment with what was known: first-seen times are kept, findings that stopped
 * appearing are marked resolved (never deleted), and reviews stay dismissed.
 */
export function mergeFindings(previous: readonly Finding[], next: readonly Finding[], complete = true): Finding[] {
  const before = new Map(previous.map((f) => [f.id, f]));
  const out = next.map((f) => {
    const old = before.get(f.id);
    before.delete(f.id);
    return old ? { ...f, detectedAt: old.detectedAt, state: old.state === "dismissed" ? "dismissed" as const : "active" as const, note: old.note } : f;
  });
  for (const old of before.values()) {
    // A change seen once (an upgrade, a supply jump, drained liquidity) does not undo itself on the next read.
    const oneOff = old.rule === "market.liquidity-removed" || old.rule === "supply.jump" || old.rule === "upgrade.implementation-changed";
    out.push(!complete || oneOff || old.state === "dismissed" ? old : { ...old, state: "resolved" as const });
  }
  return out;
}
