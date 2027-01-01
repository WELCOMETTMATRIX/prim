import { detect } from "./scam-engine";
import { assess, mergeFindings } from "./trust-engine";
import { tokenKey, type Observation, type TrustProfile } from "./types";

/** Bounded, session-only continuity. No durable monitoring or claim of full chain coverage. */
export class SecurityLedger {
  private readonly records = new Map<string, { observation: Observation; profile: TrustProfile }>();
  constructor(private readonly limit = 32) {}
  update(observation: Observation): TrustProfile {
    const key = tokenKey(observation.chain, observation.address);
    const previous = this.records.get(key);
    const next = detect(observation, { previous: previous?.observation });
    const complete = observation.unavailable.length === 0;
    const findings = mergeFindings(previous?.profile.findings ?? [], next, complete);
    const profile = assess(observation, findings);
    this.records.delete(key);
    this.records.set(key, { observation, profile });
    while (this.records.size > this.limit) this.records.delete(this.records.keys().next().value!);
    return profile;
  }
  get size() { return this.records.size; }
}
