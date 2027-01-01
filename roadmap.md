# PRIM Roadmap

This roadmap sequences the work toward a dependable, evidence-based blockchain intelligence platform. It is outcome-focused rather than date-based; dates and owners should be added once capacity and provider dependencies are known.

## Phase 1 — Trustworthy data and security baseline

**Goal:** Ensure the platform reports only what its sources support and does not label assets unsafe without sufficient evidence.

- [x] Type-check the imported trust engine and run the 106-test baseline.
- [ ] Keep every identified market record visible with clear availability warnings and regression tests.
- [ ] Define and test security rules, including safeguards against false scam accusations and incomplete rescans.
- [ ] Preserve evidence, source, and verification time for trust and scam assessments; distinguish confirmed findings from unresolved risk.
- [ ] Verify chain identity during node checks and observations so data cannot be attributed to the wrong network.

**Exit criteria:** Regression tests cover missing or stale data, failed/incomplete scans, conflicting evidence, and chain mismatches. Unknown information stays unknown rather than becoming a fabricated value or a confirmed accusation.

## Phase 2 — Discovery and bounded collection

**Goal:** Turn discovery and Spider Swarm activity into observable, testable work connected to real blockchain observations.

- [ ] Expose the token catalog, profiles, and risk filters using the available data.
- [ ] Add native chain discovery and document the capabilities and limits of each supported network.
- [ ] Feed real security observations into a bounded spider worker and correct task allocation.
- [ ] Make worker state, failures, and retries observable; prevent unbounded work or decorative activity from appearing as real collection.
- [ ] Deduplicate discovered assets by network and contract or asset identity.

**Exit criteria:** Deterministic tests show that a supported observation can be collected, assigned, processed, and surfaced with its source and status; worker capacity remains bounded under backlog and failure.

## Phase 3 — Usable API and developer access

**Goal:** Make verified intelligence reusable without exposing secrets or implying unsupported coverage.

- [ ] Verify API endpoints for network status, token search and profiles, trust assessments, categories, and spider status.
- [ ] Return consistent availability, source, and freshness information; handle unsupported networks and provider failures explicitly.
- [ ] Update the SDK and documentation to match implemented API behavior, and test the SDK against the running API.
- [ ] Complete the written audit and the requested `@WELCOMETTMATRIX` README credit.
- [ ] Keep provider credentials server-side and validate/rate-limit public requests.

**Exit criteria:** Documented endpoints and SDK calls return real, validated data or explicit unavailable/error states; tests cover both successful and failed requests.

## Phase 4 — Product experience and release readiness

**Goal:** Make intelligence understandable and reliable in the application on desktop and mobile.

- [ ] Verify token profiles, risk filters, network status, and API-driven views in the running app.
- [ ] Validate desktop and mobile layouts, loading/error/empty states, and keyboard-accessible core flows.
- [ ] Ensure 3D microchips and Spider Swarm visuals reflect actual token and worker state, not fabricated metrics or activity.
- [ ] Check performance with realistic catalog sizes and degrade gracefully when 3D rendering or data sources are unavailable.

**Exit criteria:** Core flows work at desktop and mobile sizes, displayed trust/data status is traceable to the engine, and failures remain understandable rather than silently falling back to demo values.

## Phase 5 — Expand network coverage and scale

**Goal:** Add breadth only when each network's discovery and data quality can be demonstrated.

- [ ] Prioritize and implement network-specific adapters (EVM-compatible networks first, followed by separately validated Solana and UTXO support where appropriate).
- [ ] Test node health, provider failover, network-specific discovery, and recovery from interrupted connections.
- [ ] Measure throughput, latency, and resource use before making scale claims; tune bounded workers and local caching from those measurements.
- [ ] Add optional history/persistence only where a concrete use case requires it; keep the core usable without a mandatory centralized database.

**Exit criteria:** A network is advertised as supported only after its discovery, identity, failure handling, and data-quality tests pass. Scale claims are backed by reproducible measurements.

## Release gates

- Automated tests and type-check pass for the changed engine, API, and UI behavior.
- No fabricated token, market, trust, or worker metrics are presented as real.
- Security findings retain evidence and clearly separate suspected from confirmed scams.
- Supported-network claims match tested capabilities; unavailable data and provider failures are visible.
- Documentation and SDK behavior match the shipped API.

## Open decisions

- **Open-source license:** No license has been added; implementation is waiting on the owner's choice.
- **Data providers and history:** Confirm provider choices, limits, and any persistence needs before committing to a production coverage or retention promise.
