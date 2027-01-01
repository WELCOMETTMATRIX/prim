import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { IntelligenceShell, IntelligenceError, IntelligenceNotFound, IntelligencePending } from "@/components/prism/IntelligenceUI";
import { catalogQuery } from "@/lib/intelligence-queries";
import { formatPrice } from "@/lib/market-model";
import { reasonLabel } from "@/components/prism/screens";

export const Route = createFileRoute("/tokens/")({
  validateSearch: z.object({ q: z.string().optional(), risk: z.string().optional(), page: z.number().optional() }),
  loader: ({ context }) => context.queryClient.ensureQueryData(catalogQuery()),
  pendingComponent: IntelligencePending, errorComponent: IntelligenceError, notFoundComponent: IntelligenceNotFound,
  head: () => ({ meta: [{ title: "PRISM — Token Intelligence Catalog" }, { name: "description", content: "Every identified token retained, with market warnings and evidence-based security profiles." }, { property: "og:title", content: "PRISM Token Intelligence Catalog" }, { property: "og:description", content: "Explore tokens without hiding suspicious or incomplete records." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: TokenCatalog,
});
function TokenCatalog() {
  const search = Route.useSearch(); const navigate = Route.useNavigate();
  const { data, isFetching, isRefetchError, refetch } = useSuspenseQuery(catalogQuery());
  const q = (search.q ?? "").toLowerCase(); const risk = ["all", "warning", "verified"].includes(search.risk ?? "") ? search.risk! : "all";
  const filtered = data.tokens.filter(t => (!q || `${t.name} ${t.symbol} ${t.id}`.toLowerCase().includes(q)) && (risk === "all" || (risk === "warning" ? !t.verified : t.verified)));
  const pages = Math.max(1, Math.ceil(filtered.length / 50)); const page = Math.max(1, Math.min(pages, Math.floor(search.page ?? 1) || 1));
  return <IntelligenceShell>
    <p className="mb-3 font-mono text-xs uppercase tracking-[0.2em] text-primary">Universal Web3 intelligence / market registry</p>
    <h1 className="text-4xl font-medium tracking-tight sm:text-6xl">Every token. Evidence first.</h1>
    <p className="mt-5 max-w-2xl text-muted-foreground">Suspicious tokens stay on record. Market verification is not a scam verdict: open a profile to inspect contract observations, confidence and limitations.</p>
    <div className="my-8 grid grid-cols-2 gap-4 sm:grid-cols-3">{[["On record", data.tokens.length], ["Market verified", data.screening.verified], ["With warnings", data.screening.watch]].map(([label, value]) => <div key={String(label)} className="rounded-lg border border-border bg-card p-5"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-2 font-mono text-2xl">{Number(value).toLocaleString("en-US")}</p></div>)}</div>
    {(data.warning || isRefetchError) && <p role="alert" className="mb-6 rounded-lg border border-primary/40 bg-primary/10 p-4 text-sm text-primary">{data.warning ?? "Refresh failed. Showing previous records; their timestamp has not been changed."}</p>}
    <div className="mb-6 grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px_auto]">
      <Input aria-label="Search token catalog" placeholder="Search by token name, symbol or provider ID" value={search.q ?? ""} onChange={e => void navigate({ search: prev => ({ ...prev, q: e.target.value || undefined, page: 1 }), replace: true })} />
      <Select value={risk} onValueChange={value => void navigate({ search: prev => ({ ...prev, risk: value, page: 1 }) })}><SelectTrigger aria-label="Filter token warnings"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All tokens</SelectItem><SelectItem value="warning">With market warnings</SelectItem><SelectItem value="verified">Market verified</SelectItem></SelectContent></Select>
      <Button variant="outline" disabled={isFetching} onClick={() => void refetch()}>{isFetching ? "Refreshing…" : "Refresh catalog"}</Button>
    </div>
    <p role="status" className="mb-4 font-mono text-xs text-muted-foreground">{filtered.length.toLocaleString("en-US")} matching records · checked {new Date(data.fetchedAt).toLocaleString()}</p>
    <ul className="divide-y divide-border rounded-lg border border-border bg-card">{filtered.slice((page-1)*50, page*50).map(t => <li key={t.id}><Link to="/tokens/$id" params={{ id: t.id }} className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 px-5 py-5 transition-colors hover:bg-secondary">
      <div className="min-w-0"><p className="truncate font-medium">{t.name} <span className="ml-2 font-mono text-xs text-muted-foreground">{t.symbol}</span></p><p className="mt-1 text-xs text-muted-foreground">{t.typeLabel} · {t.provider}</p>{!t.verified && <p className="mt-2 text-sm text-primary">Warning: {reasonLabel(t.watchReason ?? "unconfirmed-history")}</p>}</div>
      <div className="text-right"><p className="font-mono text-sm">{formatPrice(t.price)}</p><p className={`mt-2 text-xs ${t.verified ? "text-accent" : "text-primary"}`}>{t.verified ? "Market verified" : "Unverified"}</p><p className="mt-1 text-xs text-muted-foreground">Market score {t.trust.score}/100</p></div>
    </Link></li>)}</ul>
    {!filtered.length && <p className="my-8 text-muted-foreground">No matching token records. Try another name or show all tokens.</p>}
    <div className="mt-6 flex items-center justify-between"><Button variant="outline" disabled={page <= 1} onClick={() => void navigate({ search: prev => ({ ...prev, page: page-1 }) })}>Previous page</Button><span className="text-xs text-muted-foreground">Page {page} of {pages}</span><Button variant="outline" disabled={page >= pages} onClick={() => void navigate({ search: prev => ({ ...prev, page: page+1 }) })}>Next page</Button></div>
  </IntelligenceShell>;
}
