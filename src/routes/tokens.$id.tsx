import { createFileRoute, notFound } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { IntelligenceShell, IntelligenceError, IntelligenceNotFound, IntelligencePending, BackToWorld } from "@/components/prism/IntelligenceUI";
import { SecurityProfile } from "@/components/prism/SecurityProfile";
import { tokenQuery } from "@/lib/intelligence-queries";
import { contractNetwork } from "@/lib/intel/profile-client";
import { reasonLabel } from "@/components/prism/screens";

export const Route = createFileRoute("/tokens/$id")({
  loader: async ({ context, params }) => { const data = await context.queryClient.ensureQueryData(tokenQuery(params.id)); if (!data) throw notFound(); },
  pendingComponent: IntelligencePending, errorComponent: IntelligenceError, notFoundComponent: IntelligenceNotFound,
  head: ({ params }) => ({ meta: [{ title: `PRISM — ${params.id} Trust Profile` }, { name: "description", content: "Evidence-based token trust profile, market warnings and live contract security observations." }, { property: "og:title", content: `PRISM Trust Profile / ${params.id}` }, { property: "og:description", content: "Inspect confidence, risk reasons, timestamps and missing evidence." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: TokenProfile,
});
function TokenProfile() {
  const { id } = Route.useParams(); const { data: token, isRefetchError } = useSuspenseQuery(tokenQuery(id));
  if (!token) return <IntelligenceNotFound />;
  const contracts = token.contracts.slice(0, 4).map(c => ({ ...c, chain: contractNetwork(c.network) }));
  return <IntelligenceShell><BackToWorld id={id} />
    <p className="mb-3 font-mono text-xs uppercase tracking-widest text-primary">Token trust profile / {token.source}</p>
    <h1 className="break-words text-4xl font-medium tracking-tight sm:text-6xl">{token.name} <span className="text-2xl text-muted-foreground">{token.symbol}</span></h1>
    <p className="mt-4 break-words text-sm text-muted-foreground">Provider ID {token.id} · {token.network}</p>
    {(token.warning || isRefetchError) && <p role="alert" className="mt-6 rounded-lg border border-primary/40 bg-primary/10 p-4 text-sm text-primary">{token.warning ?? "Token metadata refresh failed. Previous evidence remains visible."}</p>}
    <section className="mt-8 rounded-lg border border-border bg-card p-5 sm:p-7" aria-label="Market trust profile"><div className="flex flex-wrap justify-between gap-4"><h2 className="text-xl font-medium">Market screening</h2><span className={token.verified ? "text-accent" : "text-primary"}>{token.verified ? "Market verified · not a security audit" : "Unverified · retained on record"}</span></div>
      {token.watchReason && <p className="mt-4 text-primary">Warning: {reasonLabel(token.watchReason)}</p>}
      <p className="mt-3 text-sm text-muted-foreground">Market score {token.trust ? `${token.trust.score}/100 · ${token.trust.grade}` : "unknown"}. Market data alone does not prove or disprove fraud.</p>
      <p className="mt-3 text-xs text-muted-foreground">Record checked {new Date(token.fetchedAt ?? token.screeningFetchedAt ?? "").toLocaleString()} · {token.category?.label ?? "Uncategorized"}</p>
      <ul className="mt-5 space-y-3">{token.trust?.checks.map(c => <li key={c.id} className="flex gap-3 text-sm"><span className={c.pass ? "text-accent" : "text-primary"}>{c.pass ? "✓" : "!"}</span><div><p>{c.label}</p><p className="text-muted-foreground">{c.detail}</p></div></li>)}</ul>
    </section>
    {contracts.map(c => c.chain ? <SecurityProfile key={`${c.chain}:${c.address}`} chain={c.chain} address={c.address} /> : <section key={c.address} className="mt-6 rounded-lg border border-border p-5"><h2 className="text-xl">Unsupported contract network</h2><p className="mt-3 break-all text-sm text-muted-foreground">{c.network} / {c.address}. No security adapter is available; this is not a safety verdict.</p></section>)}
    {!contracts.length && <section className="mt-6 rounded-lg border border-border p-5"><h2 className="text-xl">Contract security: insufficient data</h2><p className="mt-3 text-sm text-muted-foreground">{token.type === "coin" ? "This is a native blockchain coin, not a token contract. Token-contract checks do not apply." : "The provider has not supplied a supported contract address. No contract identity or safety result has been invented."}</p></section>}
    {token.links.length > 0 && <section className="mt-8"><h2 className="mb-4 text-xl">Provider links · not endorsed</h2><div className="flex flex-wrap gap-4">{token.links.map(l => <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="break-all text-sm text-primary underline">{l.type}</a>)}</div><p className="mt-3 text-xs text-muted-foreground">Never connect a wallet or sign a transaction just because a link appears in token metadata.</p></section>}
  </IntelligenceShell>;
}
