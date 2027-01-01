const LOGO_ROUTE = "/api/public/token-logo";
const loaded = new Map<string, HTMLImageElement>();
const pending = new Map<string, Promise<HTMLImageElement | null>>();
const failedUntil = new Map<string, number>();
const queue: (() => void)[] = [];
let active = 0;
const CONCURRENCY = 6;

export function tokenLogoUrl(providerId: string) {
  return `${LOGO_ROUTE}/${encodeURIComponent(providerId)}`;
}

export function peekTokenLogo(providerId: string) {
  return loaded.get(providerId) ?? null;
}

function drain() {
  while (active < CONCURRENCY && queue.length) {
    active++;
    queue.shift()?.();
  }
}

/** Successful images stay cached. One slow image never blocks its neighbours. */
export function loadTokenLogo(providerId: string): Promise<HTMLImageElement | null> {
  const image = loaded.get(providerId);
  if (image) return Promise.resolve(image);
  const existing = pending.get(providerId);
  if (existing) return existing;
  if ((failedUntil.get(providerId) ?? 0) > Date.now()) return Promise.resolve(null);
  const task = new Promise<HTMLImageElement | null>(resolve => {
    queue.push(() => {
      const next = new Image();
      next.crossOrigin = "anonymous";
      let finished = false;
      const finish = (success: boolean) => {
        if (finished) return;
        finished = true;
        clearTimeout(timeout);
        next.onload = next.onerror = null;
        pending.delete(providerId);
        if (success) {
          loaded.set(providerId, next);
          if (loaded.size > 128) { const oldest = loaded.keys().next().value; if (oldest) loaded.delete(oldest); }
          failedUntil.delete(providerId);
        } else failedUntil.set(providerId, Date.now() + 15_000);
        active--;
        resolve(success ? next : null);
        drain();
      };
      const timeout = setTimeout(() => finish(false), 10_000);
      next.onload = () => finish(next.naturalWidth > 0 && next.naturalHeight > 0);
      next.onerror = () => finish(false);
      next.src = tokenLogoUrl(providerId);
    });
  });
  pending.set(providerId, task);
  drain();
  return task;
}
