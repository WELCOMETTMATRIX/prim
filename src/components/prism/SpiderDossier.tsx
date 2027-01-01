import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { formatPrice } from "@/lib/market-model";
import type { SpiderReport, SwarmSim } from "@/lib/swarm-sim";
import type { CatalogAsset } from "@/lib/token-catalog";
import { categoryInfo } from "@/lib/trust";

const STATE_LABEL: Record<number, string> = {
  0: "Idle at its bay",
  1: "Walking to a chip",
  2: "Sampling a quote",
  3: "Carrying a sample home",
  4: "Uploading to its base",
  5: "Patrolling the sector",
};

const TASK_VERB: Record<number, string> = {
  1: "Walking to",
  2: "Sampling",
  3: "Returning with",
  4: "Uploading",
};

function money(value: number) {
  return Number.isFinite(value) ? formatPrice(value) : "—";
}

function percent(value: number) {
  return Number.isFinite(value) ? `${value >= 0 ? "+" : ""}${value.toFixed(2)}%` : "—";
}

function ago(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "never";
  if (seconds < 60) return `${Math.floor(seconds)}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  return `${Math.floor(seconds / 3600)}h ago`;
}

/** One worker's live record: what it is doing, what it collected and what the crew told it. */
export function SpiderDossier({
  sim,
  assets,
  index,
  onClose,
}: {
  sim: SwarmSim;
  assets: CatalogAsset[];
  index: number;
  onClose: () => void;
}) {
  const [report, setReport] = useState<SpiderReport>(() => sim.report(index));
  useEffect(() => {
    const update = () => setReport(sim.report(index));
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [sim, index]);

  const sector = categoryInfo(report.category);
  const target = report.target >= 0 ? assets[report.target] : undefined;
  const last = report.lastToken >= 0 ? assets[report.lastToken] : undefined;
  const verb = TASK_VERB[report.state];
  return (
    <aside className="spider-dossier" aria-label={`Spider ${report.index + 1} dossier`}>
      <header className="spider-dossier-head">
        <div>
          <span className="spider-dossier-id">
            Spider {String(report.index + 1).padStart(3, "0")}
          </span>
          <span className="spider-dossier-sector">
            {sector.label} · bay {report.bay + 1}
          </span>
        </div>
        <button
          type="button"
          className="spider-dossier-close"
          onClick={onClose}
          aria-label="Close spider dossier"
        >
          <X aria-hidden="true" />
        </button>
      </header>

      <p className="spider-dossier-state">
        <span className="spider-dossier-dot" aria-hidden="true" />
        {STATE_LABEL[report.state] ?? "On shift"}
        {target && verb ? ` · ${verb} ${target.symbol}` : ""}
      </p>

      <dl className="spider-dossier-stats">
        <div>
          <dt>Samples delivered</dt>
          <dd>{report.trips.toLocaleString("en-US")}</dd>
        </div>
        <div>
          <dt>Intel from crew</dt>
          <dd>{report.relayed.toLocaleString("en-US")}</dd>
        </div>
        <div>
          <dt>Quotes known</dt>
          <dd>{report.knowledge.length}</dd>
        </div>
        <div>
          <dt>Distance walked</dt>
          <dd>{Math.round(report.distance).toLocaleString("en-US")} m</dd>
        </div>
      </dl>

      <p className="spider-dossier-last">
        {last && Number.isFinite(report.lastPrice) ? (
          <>
            Last collected <strong>{last.symbol}</strong> at {money(report.lastPrice)} (
            {percent(report.lastChange)}) {ago(report.time - report.lastAt)}
          </>
        ) : (
          "No sample delivered yet."
        )}
      </p>

      {report.knowledge.length > 0 && (
        <ul className="spider-dossier-intel" aria-label="Quotes this spider knows">
          {report.knowledge.map((reading) => {
            const asset = assets[reading.token];
            if (!asset) return null;
            return (
              <li key={`${reading.token}-${reading.at}`}>
                <span>{asset.symbol}</span>
                <span>{money(reading.price)}</span>
                <span className={reading.change >= 0 ? "text-positive" : "text-negative"}>
                  {percent(reading.change)}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <p className="spider-dossier-foot">
        Live record. The swarm keeps collecting while you inspect.
      </p>
    </aside>
  );
}
