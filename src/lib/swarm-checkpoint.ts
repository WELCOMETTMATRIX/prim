import type { SwarmSnapshot } from "./swarm-sim";
import type { WorldState } from "./world-session";

const STORAGE_KEY = "prism.swarm.checkpoint.v1";

/** Furthest a reload can credit: the pipeline resumes where it stopped instead of starting over. */
const MAX_RESUME_SECONDS = 45;
/** Wall-clock ceiling for that catch-up, so the first frame never waits on it. */
const RESUME_BUDGET_MS = 180;

export type SwarmCheckpoint = {
  savedAt: number;
  /** Token ids in the order the saved snapshot indexes them. */
  ids: string[];
  state: SwarmSnapshot;
};

function storage(): Storage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Writes the swarm's whole record so the next visit continues instead of starting over. */
export function saveSwarmCheckpoint(world: WorldState, now = Date.now()): boolean {
  const store = storage();
  if (!store) return false;
  const checkpoint: SwarmCheckpoint = {
    savedAt: now,
    ids: world.assets.map((asset) => asset.id),
    state: world.sim.snapshot(),
  };
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(checkpoint));
    return true;
  } catch {
    return false;
  }
}

/**
 * Puts the saved swarm back on this board and runs the pipeline for the time the tab was away
 * (bounded). Positions are only reused when the board itself is unchanged; on a rebuilt board
 * the crews return to their own bays with their full record.
 */
export function resumeSwarm(
  world: WorldState,
  now = Date.now(),
): { resumed: boolean; credited: number } {
  const store = storage();
  if (!store) return { resumed: false, credited: 0 };
  let checkpoint: SwarmCheckpoint | null = null;
  try {
    const raw = store.getItem(STORAGE_KEY);
    checkpoint = raw ? (JSON.parse(raw) as SwarmCheckpoint) : null;
  } catch {
    checkpoint = null;
  }
  if (!checkpoint || checkpoint.state?.version !== 1 || !Array.isArray(checkpoint.ids))
    return { resumed: false, credited: 0 };

  const saved = checkpoint;
  const index = new Map(world.assets.map((asset, i) => [asset.id, i]));
  const mapToken = (old: number) => {
    const id = saved.ids[old];
    const found = id === undefined ? undefined : index.get(id);
    return found ?? -1;
  };
  const sameBoard =
    saved.ids.length === world.assets.length &&
    saved.ids.every((id, i) => world.assets[i]?.id === id);
  world.sim.restore(saved.state, mapToken, sameBoard);

  const away = Math.max(0, (now - saved.savedAt) / 1000);
  const credit = Math.min(MAX_RESUME_SECONDS, Number.isFinite(away) ? away : 0);
  const deadline = performance.now() + RESUME_BUDGET_MS;
  let stepped = 0;
  while (stepped < credit) {
    world.sim.step(0.05);
    stepped += 0.05;
    if (performance.now() > deadline) break;
  }
  return { resumed: true, credited: stepped };
}
