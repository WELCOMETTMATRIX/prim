import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { BookOpen, Compass, Cpu, Footprints, Home, Menu, Pause, Play, Search, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { searchTokens } from "@/lib/market-atlas";
import { formatPrice } from "@/lib/market-model";
import type { ExplorationMode } from "@/lib/market-navigation";
import type { CatalogAsset, Screening } from "@/lib/token-catalog";
import type { SwarmSim } from "@/lib/swarm-sim";
import { categoryInfo } from "@/lib/trust";
import type { WorldLayout } from "@/lib/world-layout";
import { reasonLabel, type NetworkFeed } from "./screens";

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="10" y="10" width="12" height="12" rx="2.5" />
      <path d="M10 13 4 9M10 16H3M10 19l-6 4M22 13l6-4M22 16h7M22 19l6 4M13 10 11 4M19 10l2-6M13 22l-2 6M19 22l2 6" />
      <circle cx="16" cy="16" r="1.8" fill="currentColor" stroke="none" />
    </svg>
  );
}

type Props = {
  open: boolean; onOpenChange: (open: boolean) => void; focusSearch: number;
  assets: CatalogAsset[]; layout: WorldLayout | null; screening: Screening | null; network: NetworkFeed | undefined; message: string;
  spiderCounts: number[];
  sim: SwarmSim | null;
  mode: ExplorationMode; paused: boolean;
  onSelect: (id: string) => void; onZone: (index: number) => void; onCore: () => void; onHome: () => void;
  onMode: (mode: ExplorationMode) => void; onPause: () => void;
};

/** The only control on screen: one button that opens search, categories, views and engine status. */
export function EngineMenu(props: Props) {
  const { assets, layout, screening, network } = props;
  const sim = props.sim;
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const [telemetry, setTelemetry] = useState<ReturnType<SwarmSim["totals"]> | null>(null);
  useEffect(() => { if (props.open && props.focusSearch) requestAnimationFrame(() => input.current?.focus()); }, [props.open, props.focusSearch]);
  useEffect(() => {
    if (!props.open || !sim) return;
    const update = () => setTelemetry(sim.totals());
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [props.open, sim]);
  const results = useMemo(() => (query.trim() ? searchTokens(assets, query, 7) : []), [assets, query]);
  const zones = useMemo(() => (layout?.zones ?? []).map((zone) => {
    const tokens = assets.slice(zone.start, zone.start + zone.count);
    return { zone, info: categoryInfo(zone.category), trust: tokens.length ? Math.round(tokens.reduce((sum, t) => sum + t.trust.score, 0) / tokens.length) : 0, spiders: props.spiderCounts[zone.index] ?? 0 };
  }), [layout, assets, props.spiderCounts]);
  const act = (run: () => void) => () => { run(); setQuery(""); props.onOpenChange(false); };
  const excluded = Object.entries(screening?.excluded ?? {}).sort((a, b) => b[1] - a[1]);

  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetTrigger asChild>
        <Button variant="secondary" className="engine-menu-button" aria-label="Open menu">
          <Menu aria-hidden="true" /> Menu
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="engine-menu w-[min(420px,100vw)] gap-0 overflow-y-auto p-0 sm:max-w-none">
        <SheetHeader className="border-b border-border p-6 text-left">
          <div className="flex items-center gap-3">
            <BrandMark className="size-9 text-primary" />
            <div className="min-w-0">
              <SheetTitle className="text-xl tracking-[0.18em]">PRISM</SheetTitle>
              <SheetDescription className="font-mono text-xs uppercase tracking-widest">Spider signal engine</SheetDescription>
            </div>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            {assets.length ? `${assets.length.toLocaleString("en-US")} tokens on record · ${(screening?.verified ?? assets.length).toLocaleString("en-US")} verified` : "Loading the token database"}
            {props.spiderCounts.length ? ` · ${props.spiderCounts.reduce((sum, count) => sum + count, 0).toLocaleString("en-US")} spiders` : ""}
            {network ? ` · ${network.online}/${network.total} blockchain nodes online` : ""}
          </p>
          {props.message && <p role="status" className="mt-2 text-sm text-destructive">{props.message}</p>}
          {telemetry && (
            <p className="mt-2 font-mono text-xs leading-relaxed text-muted-foreground" aria-label="Live swarm telemetry">
              {telemetry.active} active · {telemetry.idle} idle · {telemetry.patrolling} patrolling · {telemetry.outbound} outbound · {telemetry.collecting} collecting · {telemetry.returning} returning · {telemetry.unloading} unloading<br />
              {telemetry.delivered} delivered · {telemetry.failed} failed · {telemetry.pendingAssignments} pending · {telemetry.coveredSectors}/{telemetry.sectors} sectors covered · {Math.floor(telemetry.uptime)}s uptime
            </p>
          )}
        </SheetHeader>

        <section className="border-b border-border p-6" aria-label="Find a token">
          <label className="relative block">
            <span className="sr-only">Find a token</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input ref={input} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a token by name or symbol" className="h-11 pl-9"
              onKeyDown={(event) => { if (event.key === "Enter" && results[0]) act(() => props.onSelect(results[0]!.id))(); }} />
          </label>
          {query.trim() && (
            <ul className="mt-3 space-y-1">
              {results.map((asset) => (
                <li key={asset.id}>
                  <button type="button" onClick={act(() => props.onSelect(asset.id))} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md px-3 py-2 text-left hover:bg-secondary">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{asset.symbol} <span className="font-normal text-muted-foreground">{asset.name}</span></span>
                      <span className="block truncate text-xs text-muted-foreground">{asset.sector}</span>
                    </span>
                    <span className="shrink-0 text-right font-mono text-sm">
                      {formatPrice(asset.price)}
                      <span className={`block text-xs ${asset.trust.grade === "U" ? "text-destructive" : "text-primary"}`}>{asset.trust.grade === "U" ? "Unverified" : `Trust ${asset.trust.grade}`}</span>
                    </span>
                  </button>
                </li>
              ))}
              {!results.length && <li className="px-3 py-2 text-sm text-muted-foreground">No token matches. Tokens with scam patterns are not on record.</li>}
            </ul>
          )}
        </section>

        <section className="border-b border-border p-6" aria-label="Categories">
          <h3 className="mb-3 font-mono text-xs uppercase tracking-widest text-muted-foreground">Categories</h3>
          <ul className="space-y-1">
            {zones.map(({ zone, info, trust, spiders }) => (
              <li key={zone.category}>
                <button type="button" onClick={act(() => props.onZone(zone.index))} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md px-3 py-2 text-left hover:bg-secondary">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{info.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">{zone.count.toLocaleString("en-US")} tokens · {spiders.toLocaleString("en-US")} spiders · {info.group === "Watch" ? "failed a trust check" : `average trust ${trust}`}</span>
                  </span>
                  <Badge variant={info.group === "Watch" ? "destructive" : info.group === "Alt" ? "secondary" : "outline"} className="shrink-0">{info.group === "Watch" ? "Unverified" : info.group}</Badge>
                </button>
              </li>
            ))}
            {!zones.length && <li className="text-sm text-muted-foreground">Loading categories…</li>}
          </ul>
        </section>

        <section className="border-b border-border p-6" aria-label="View">
          <h3 className="mb-3 font-mono text-xs uppercase tracking-widest text-muted-foreground">View</h3>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={act(props.onHome)}><Home aria-hidden="true" /> Overview</Button>
            <Button variant="outline" onClick={act(props.onCore)}><Cpu aria-hidden="true" /> Engine core</Button>
            <Button variant={props.mode === "walk" ? "default" : "outline"} onClick={act(() => props.onMode(props.mode === "walk" ? "orbit" : "walk"))}><Footprints aria-hidden="true" /> Walk the board</Button>
            <Button variant={props.mode === "tour" ? "default" : "outline"} onClick={act(() => props.onMode(props.mode === "tour" ? "orbit" : "tour"))}><Compass aria-hidden="true" /> Auto tour</Button>
            <Button variant="outline" className="col-span-2" onClick={props.onPause}>{props.paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />} {props.paused ? "Resume motion" : "Pause motion"}</Button>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Drag to look, scroll or pinch to zoom, W A S D to move, I cycles spider dossiers. Click a chip for its live chart, trust checks and contracts, or a spider for its live record.</p>
        </section>

        <section className="border-b border-border p-6" aria-label="Trust screening">
          <h3 className="mb-3 flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-muted-foreground"><ShieldCheck className="size-4 text-primary" aria-hidden="true" /> Trust screening</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">
            A token is verified only with at least $25,000 traded a day, a $1M market cap, 30 days of history, a fresh quote and no wash-trading or collapse pattern. Each one carries a trust score from 0 to 100. Tokens that are on record but fail a check sit apart in the Unverified Watchlist, marked U.
          </p>
          {screening && (
            <ul className="mt-3 space-y-1 font-mono text-xs text-muted-foreground">
              <li className="text-foreground">{(screening.verified ?? screening.listed).toLocaleString("en-US")} verified · {(screening.watch ?? 0).toLocaleString("en-US")} unverified · {screening.scanned.toLocaleString("en-US")} scanned</li>
              {excluded.map(([reason, count]) => <li key={reason}>{count.toLocaleString("en-US")} removed: {reasonLabel(reason)}</li>)}
            </ul>
          )}
          <p className="mt-3 text-xs text-muted-foreground">Rules lower risk; they cannot guarantee a token is safe. Not financial advice.</p>
        </section>

        <section className="p-6" aria-label="Developers">
          <Button asChild className="w-full"><Link to="/docs"><BookOpen aria-hidden="true" /> Public API and SDK</Link></Button>
        </section>
      </SheetContent>
    </Sheet>
  );
}
