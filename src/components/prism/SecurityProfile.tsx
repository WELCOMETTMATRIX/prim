import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { readObservation } from "@/lib/intel/profile-client";
import { tokenKey, type TrustProfile } from "@/lib/intel/types";
import { RiskBadge } from "./IntelligenceUI";

/** One off-thread security ledger per mounted profile; no wallet, signatures or persistent history. */
export function SecurityProfile({ chain, address }: { chain: string; address: string }) {
  const worker = useRef<Worker | null>(null); const [profile, setProfile] = useState<TrustProfile | null>(null);
  const query = useQuery({ queryKey: ["security-observation", chain, address], queryFn: ({ signal }) => readObservation(chain, address, signal), staleTime: 50_000, refetchInterval: 60_000, refetchIntervalInBackground: false, retry: false });
  useEffect(() => {
    const w = new Worker(new URL("../../lib/swarm.worker.ts", import.meta.url), { type: "module" }); worker.current = w; setProfile(null);
    w.onmessage = (e: MessageEvent<{ profile?: TrustProfile }>) => { if (e.data.profile?.token === tokenKey(chain, address)) setProfile(e.data.profile); };
    return () => { w.terminate(); worker.current = null; };
  }, [chain, address]);
  useEffect(() => { if (query.data) worker.current?.postMessage({ type: "security", observation: query.data }); }, [query.data, chain, address]);
  return <section className="mt-6 rounded-lg border border-border bg-card p-5 sm:p-7" aria-label={`Security profile ${chain}`}>
    <div className="flex flex-wrap items-center justify-between gap-4"><h2 className="text-xl font-medium">Contract security / {chain}</h2><Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>{query.isFetching ? "Checking…" : "Recheck security"}</Button></div>
    <p className="my-4 break-all font-mono text-xs text-muted-foreground">{address}</p>
    {query.isError && <p role="alert" className="mb-4 text-sm text-primary">Security check unavailable: {query.error.message}. {profile ? "Previous evidence remains visible; it has not been marked resolved." : "No safety conclusion can be drawn."}</p>}
    {!profile && <p role="status" className="text-muted-foreground">{query.isError ? "Insufficient data" : "Reading contract observations and applying evidence rules…"}</p>}
    {profile && <>
      <div className="flex flex-wrap items-center gap-4"><RiskBadge status={profile.status} /><span className="font-mono text-sm">Security score {profile.score === null ? "unknown" : `${profile.score}/100`} · {profile.grade}</span><span className="text-sm text-muted-foreground">Evidence coverage {Math.round(profile.confidence * 100)}%</span></div>
      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">Checked {new Date(profile.analyzedAt).toLocaleString()} · block {query.data?.block ?? "unknown"} · {query.data?.endpoint ?? "unknown node"} · rules {profile.rulesVersion}</p>
      <p className="mt-3 text-sm text-muted-foreground">Capabilities and failed simulations are risk signals, not proof of fraud. Coverage measures available observations, not the probability a token is safe.</p>
      <h3 className="mt-7 mb-3 font-mono text-xs uppercase tracking-widest text-primary">Evidence & findings</h3>
      {profile.findings.length === 0 && <p className="text-sm text-muted-foreground">No findings in the available observations. This is not a guarantee.</p>}
      <div className="space-y-3">{profile.findings.map(f => <article key={f.id} className="rounded-md border border-border bg-background p-4"><div className="flex flex-wrap justify-between gap-2"><h4 className="font-medium">{f.title}</h4><span className="font-mono text-xs text-primary">{f.severity} · {Math.round(f.confidence*100)}% observation confidence · {f.state}</span></div><ul className="mt-3 list-inside list-disc space-y-1 text-sm text-muted-foreground">{f.evidence.map((e,i) => <li key={i} className="break-words">{e}</li>)}</ul><p className="mt-3 break-words font-mono text-xs text-muted-foreground">{f.rule} · {f.method} · block {f.block ?? "unknown"}<br />First seen {new Date(f.detectedAt).toLocaleString()} · last seen {new Date(f.lastSeenAt).toLocaleString()}</p></article>)}</div>
      {profile.positives.length > 0 && <><h3 className="mt-6 mb-3 text-sm text-accent">Positive observations</h3><ul className="list-inside list-disc text-sm text-muted-foreground">{profile.positives.map(p => <li key={p}>{p}</li>)}</ul></>}
      <details className="mt-6 text-sm text-muted-foreground"><summary className="cursor-pointer text-primary">Missing evidence and limitations ({profile.missing.length})</summary><ul className="mt-3 list-inside list-disc space-y-1">{profile.missing.map((m,i) => <li key={i}>{m}</li>)}</ul></details>
    </>}
  </section>;
}
