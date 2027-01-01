import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import type { ExplorationMode } from "@/lib/market-navigation";
import type { TouchMotion } from "@/lib/scene-quality";
import { loadCatalogFeed } from "@/lib/token-catalog";
import { CATEGORIES } from "@/lib/trust";
import { SECTOR_BAYS } from "@/lib/world-layout";
import { WorldSession } from "@/lib/world-session";
import { resumeSwarm, saveSwarmCheckpoint } from "@/lib/swarm-checkpoint";
import type { WorldView } from "./CameraRig";
import { BrandMark, EngineMenu } from "./EngineMenu";
import MarketScene from "./MarketScene";
import { loadSceneFonts } from "./scene-palette";
import { SpiderDossier } from "./SpiderDossier";
import { useEngineFeeds } from "./SwarmRuntime";

class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="engine-overlay" role="alert">
        <BrandMark className="size-12 text-primary" />
        <h2>The 3D engine could not start</h2>
        <p>
          3D graphics may be turned off in this browser. The menu still lists every token and
          sector.
        </p>
        <Button onClick={() => this.setState({ failed: false })}>Retry</Button>
      </div>
    );
  }
}

const NEWS_KINDS = new Set(["Risk keyword", "Development keyword", "News indexed"]);
const route = getRouteApi("/");
/**
 * A full crew for every sector, one worker per parking bay. Each sector's crew works its own
 * chips and walks its own ring road, so the back rows of every sector are staffed too.
 */
const DESKTOP_SPIDER_BUDGET = SECTOR_BAYS * CATEGORIES.length;

function adaptiveSpiderBudget() {
  const cores = navigator.hardwareConcurrency || 4;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  const constrained =
    window.matchMedia("(any-pointer: coarse)").matches || cores <= 4 || memory <= 4;
  // Lighter devices staff every sector with a proportionally smaller crew.
  return constrained ? Math.round(DESKTOP_SPIDER_BUDGET * 0.6) : DESKTOP_SPIDER_BUDGET;
}

export default function PrismApp() {
  const params = route.useSearch();
  const navigate = route.useNavigate();
  const catalog = useQuery({
    queryKey: ["prism-token-catalog"],
    queryFn: ({ signal }) => loadCatalogFeed(signal),
    staleTime: 25_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    retry: 2,
    retryDelay: (attempt) => Math.min(2000 * 2 ** attempt, 8000),
  });
  const feedAssets = useMemo(() => catalog.data?.assets ?? [], [catalog.data]);
  const [ready, setReady] = useState(false);
  const [fonts, setFonts] = useState(false);
  const [paused, setPaused] = useState(false);
  const [mode, setMode] = useState<ExplorationMode>("orbit");
  const [tourPlaying, setTour] = useState(false);
  const [resetKey, setReset] = useState(0);
  const [view, setView] = useState<WorldView>({ kind: "home" });
  const [spider, setSpider] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);
  const [focusSearch, setFocusSearch] = useState(0);
  const [spiderBudget] = useState(() =>
    typeof window === "undefined" ? DESKTOP_SPIDER_BUDGET : adaptiveSpiderBudget(),
  );
  const session = useRef(new WorldSession());
  const touchKeys = useRef(new Set<string>());
  const motion = useRef<TouchMotion>({ forward: 0, strafe: 0, lookX: 0, lookY: 0 });
  const stats = useRef<HTMLOutputElement | null>(null);
  useEffect(() => {
    void loadSceneFonts().then(() => setFonts(true));
  }, []);

  const world = session.current.update(feedAssets, spiderBudget);
  const assets = world?.assets ?? feedAssets;
  const feeds = useEngineFeeds(assets, params.token);

  // Real feeds enter the pipeline at the core and leave it as cable packets.
  useEffect(() => {
    if (world && assets.length === world.layout.total)
      world.sim.ingestMarket(
        assets.map((a) => a.price),
        assets.map((a) => a.change),
      );
  }, [world, assets]);
  useEffect(() => {
    if (world && feeds.network) world.sim.ingestNetwork(feeds.network.online);
  }, [world, feeds.network]);
  const seenHeadlines = useRef(new Set<string>());
  useEffect(() => {
    if (!world) return;
    for (const event of feeds.snapshot.events) {
      if (!NEWS_KINDS.has(event.kind) || seenHeadlines.current.has(event.title)) continue;
      seenHeadlines.current.add(event.title);
      const index = event.token ? world.index.get(event.token) : undefined;
      world.sim.ingestNews(index === undefined ? -1 : (world.layout.zoneOf[index] ?? -1));
    }
  }, [world, feeds.snapshot]);

  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  // A reload or a rebuilt board resumes the swarm: records, sectors and quotes carry over.
  const resumed = useRef(false);
  useEffect(() => {
    if (!world) return;
    setSpider(null);
    if (resumed.current) return;
    resumed.current = true;
    resumeSwarm(world);
  }, [world]);

  // The swarm runs on the wall clock, never on the render loop: slow frames, a hidden tab or a
  // heavy scene cannot stall it. Its record is saved as it goes, so a reload continues it.
  useEffect(() => {
    if (!world) return;
    const sim = world.sim;
    const save = () => saveSwarmCheckpoint(world);
    let last = performance.now();
    const advance = (cap: number) => {
      const now = performance.now();
      const elapsed = Math.min(cap, Math.max(0, (now - last) / 1000));
      last = now;
      if (pausedRef.current || elapsed <= 0) return;
      const deadline = now + 120;
      for (let remaining = elapsed; remaining > 0;) {
        const dt = Math.min(0.05, remaining);
        sim.step(dt);
        remaining -= dt;
        if (performance.now() > deadline) break;
      }
    };
    const visibility = () => {
      if (document.hidden) save();
      else advance(20);
    };
    save();
    const ticking = window.setInterval(() => advance(document.hidden ? 5 : 2.5), 16);
    const saving = window.setInterval(save, 8000);
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.clearInterval(ticking);
      window.clearInterval(saving);
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", visibility);
      save();
    };
  }, [world]);

  const message =
    world && !feedAssets.length
      ? "Market data is unavailable; retaining the previous world. Existing quote values may be stale."
      : catalog.isError && !assets.length
        ? "Market sources are temporarily unavailable. Retrying automatically…"
        : catalog.isError
          ? "Quotes are not refreshing; showing the last screened list. Retrying automatically…"
          : (catalog.data?.warning ?? "");
  const network = useRef(feeds.network);
  network.current = feeds.network;
  const news = useRef(feeds.news);
  news.current = feeds.news;
  const screening = useRef(catalog.data?.screening ?? null);
  screening.current = catalog.data?.screening ?? null;
  const messageRef = useRef(message);
  messageRef.current = message;

  const select = useCallback(
    (id: string) => {
      setSpider(null);
      void navigate({
        search: (prev) => ({ ...prev, token: id, chart: undefined }),
        replace: true,
      });
    },
    [navigate],
  );
  const close = useCallback(() => {
    void navigate({
      search: (prev) => ({ ...prev, token: undefined, chart: undefined }),
      replace: true,
    });
  }, [navigate]);
  /** Opening a dossier never touches the camera, the pause state or the simulation. */
  const inspectSpider = useCallback(
    (index: number | null) => {
      setSpider(index);
      if (index !== null) close();
    },
    [close],
  );
  const show = useCallback(
    (next: WorldView) => {
      close();
      setTour(false);
      setMode("orbit");
      setView(next);
      setReset((r) => r + 1);
    },
    [close],
  );
  const changeMode = useCallback(
    (next: ExplorationMode) => {
      close();
      setMode(next);
      setTour(next === "tour");
      setView({ kind: "home" });
    },
    [close],
  );
  const onReady = useCallback(() => setReady(true), []);
  const onCore = useCallback(() => show({ kind: "core" }), [show]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (
        menu ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.repeat ||
        (e.target as HTMLElement | null)?.closest?.("input,textarea,select,[role=dialog]")
      )
        return;
      if (e.code === "KeyM") setMenu(true);
      if (e.code === "KeyF") {
        e.preventDefault();
        setFocusSearch((n) => n + 1);
        setMenu(true);
      }
      if (e.code === "KeyB") onCore();
      if (e.code === "KeyP") {
        if (mode === "tour") setTour((p) => !p);
        else setPaused((p) => !p);
      }
      if (e.code === "KeyR") void catalog.refetch();
      if (e.code === "KeyI" && world)
        setSpider((previous) => (previous === null ? 0 : (previous + 1) % world.sim.count));
      if (e.code === "Escape" || e.code === "KeyH") {
        if (e.code === "Escape" && spider !== null) setSpider(null);
        else show({ kind: "home" });
      }
      if (e.code === "Digit1") changeMode("orbit");
      if (e.code === "Digit2") changeMode("walk");
      if (e.code === "Digit3") changeMode("tour");
      if ((e.code === "ArrowRight" || e.code === "ArrowLeft") && assets.length) {
        e.preventDefault();
        const i = assets.findIndex((t) => t.id === params.token);
        const next =
          assets[(i + (e.code === "ArrowRight" ? 1 : -1) + assets.length) % assets.length];
        if (next) select(next.id);
      }
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [
    menu,
    mode,
    onCore,
    show,
    changeMode,
    select,
    catalog.refetch,
    assets,
    params.token,
    spider,
    world,
  ]);

  const totals = world?.sim.totals();
  return (
    <main
      className="immersive-world"
      data-testid="immersive-world"
      data-scene-ready={String(ready)}
      data-asset-count={assets.length}
      data-selected-asset={params.token ?? ""}
      data-selected-spider={spider ?? ""}
      data-view={view.kind}
      data-spiders={totals?.spiders ?? 0}
      data-paused={String(paused)}
      data-exploration-mode={mode}
      aria-label="PRISM 3D engine. Drag to look, W A S D to move, M for the menu, F to find a token, I to cycle spider dossiers, Escape for the overview. No login; the swarm keeps collecting while the page is open."
    >
      <h1 className="sr-only">PRISM — verified crypto tokens as a live 3D microchip board</h1>
      {world && fonts && (
        <SceneBoundary>
          <MarketScene
            assets={assets}
            layout={world.layout}
            sim={world.sim}
            view={view}
            selectedId={params.token ?? null}
            selectedSpider={spider}
            onSelect={select}
            onSpider={inspectSpider}
            onClose={close}
            onReady={onReady}
            onCore={onCore}
            paused={paused}
            resetKey={resetKey}
            mode={mode}
            tourPlaying={tourPlaying}
            inputLocked={menu}
            touchKeys={touchKeys}
            motion={motion}
            network={network}
            news={news}
            screening={screening}
            message={messageRef}
            statsOutput={params.stats !== undefined ? stats : null}
            qualityOverride={params.quality}
          />
        </SceneBoundary>
      )}
      {!ready && (
        <div className="engine-overlay" role="status">
          <BrandMark className={`size-12 text-primary ${message ? "" : "engine-pulse"}`} />
          <h2>PRISM</h2>
          <p>
            {message || (assets.length ? "Powering up the board…" : "Loading the token database…")}
          </p>
          {message && <Button onClick={() => void catalog.refetch()}>Try again</Button>}
        </div>
      )}
      <EngineMenu
        open={menu}
        onOpenChange={setMenu}
        focusSearch={focusSearch}
        assets={assets}
        layout={world?.layout ?? null}
        sim={world?.sim ?? null}
        spiderCounts={world?.allocation ?? []}
        screening={catalog.data?.screening ?? null}
        network={feeds.network}
        message={message}
        mode={mode}
        paused={paused}
        onSelect={select}
        onZone={(index) => show({ kind: "zone", index })}
        onCore={onCore}
        onHome={() => show({ kind: "home" })}
        onMode={changeMode}
        onPause={() => setPaused((p) => !p)}
      />
      {params.stats !== undefined && (
        <output ref={stats} className="engine-stats" aria-label="Engine performance" />
      )}
      {world && spider !== null && spider < world.sim.count && (
        <SpiderDossier
          sim={world.sim}
          assets={assets}
          index={spider}
          onClose={() => setSpider(null)}
        />
      )}
    </main>
  );
}
