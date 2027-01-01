import { Link, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { ShieldCheck, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { STATUS_INFO, type RiskStatus } from "@/lib/intel/types";

export function IntelligenceShell({ children }: { children: React.ReactNode }) {
  return <main className="min-h-svh bg-background text-foreground"><div className="mx-auto max-w-6xl px-5 py-8 sm:px-10 sm:py-12">
    <nav className="mb-12 flex flex-wrap items-center justify-between gap-5 border-b border-border pb-6" aria-label="Intelligence navigation">
      <Link to="/" className="flex items-center gap-3 font-mono text-sm tracking-widest text-primary"><ShieldCheck className="size-5" /> PRISM / INTELLIGENCE</Link>
      <div className="flex flex-wrap gap-5 text-sm text-muted-foreground"><Link to="/tokens">Token catalog</Link><Link to="/discover">On-chain discovery</Link><Link to="/docs">API & SDK</Link></div>
    </nav>{children}<footer className="mt-16 border-t border-border pt-6 text-xs leading-relaxed text-muted-foreground">Rule-based evidence, not financial advice or a security audit. Missing data is not a clean bill of health. No account required. Monitoring runs while this page is open; history is session-only.</footer>
  </div></main>;
}
export function RiskBadge({ status }: { status: RiskStatus }) {
  const info = STATUS_INFO[status];
  return <span className={`inline-flex items-center gap-2 rounded border px-3 py-1 font-mono text-xs ${info.tone === "bad" ? "border-destructive/40 bg-destructive/10 text-destructive" : info.tone === "warn" ? "border-primary/40 bg-primary/10 text-primary" : info.tone === "good" ? "border-accent/40 bg-accent/10 text-accent" : "border-border bg-secondary text-muted-foreground"}`}><span aria-hidden="true">{info.mark}</span>{info.label}</span>;
}
export function IntelligenceError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  return <IntelligenceShell><h1 className="text-3xl">Intelligence temporarily unavailable</h1><p role="alert" className="my-5 text-muted-foreground">{error instanceof Error ? error.message : "Public sources did not answer. No results have been invented."}</p><Button onClick={() => { void router.invalidate(); reset(); }}>Retry</Button></IntelligenceShell>;
}
export function IntelligenceNotFound() { return <IntelligenceShell><h1 className="mb-6 text-3xl">Token not found</h1><Link to="/tokens" className="text-primary">Return to the token catalog</Link></IntelligenceShell>; }
export function IntelligencePending() { return <IntelligenceShell><p role="status" className="text-primary">Reading public token records…</p></IntelligenceShell>; }
export function BackToWorld({ id }: { id?: string }) { return <Link to="/" search={id ? { token: id } : {}} className="mb-8 inline-flex items-center gap-2 text-sm text-primary"><ArrowLeft className="size-4" />{id ? "View chip in 3D" : "Return to the 3D engine"}</Link>; }
