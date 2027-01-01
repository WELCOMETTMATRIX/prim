import type { MarketAsset } from "./market-model";

export function navigationAxes(keys: Set<string>) {
  return { forward: Number(keys.has("KeyW")) - Number(keys.has("KeyS")),
    strafe: Number(keys.has("KeyD")) - Number(keys.has("KeyA")) };
}

export function searchTokens<T extends MarketAsset>(assets: T[], query: string, limit = 6): T[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return assets.slice(0, Math.max(0, limit));
  return assets.map((asset, index) => {
    const id = asset.id.toLowerCase();
    const name = asset.name.toLowerCase();
    const symbol = asset.symbol.toLowerCase();
    const score = id === normalized ? 0 : name === normalized ? 1 : symbol === normalized ? 2
      : id.startsWith(normalized) ? 3 : name.startsWith(normalized) ? 4 : symbol.startsWith(normalized) ? 5
        : `${name} ${symbol} ${id}`.includes(normalized) ? 6 : -1;
    return { asset, index, score };
  }).filter(item => item.score >= 0)
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .slice(0, Math.max(0, limit))
    .map(item => item.asset);
}

export function findToken<T extends MarketAsset>(assets: T[], query: string): T | undefined {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return undefined;
  const identity = assets.find((asset) => asset.id.toLowerCase() === normalized);
  if (identity) return identity;
  const symbols = assets.filter((asset) => asset.symbol.toLowerCase() === normalized);
  if (symbols.length > 1) return undefined;
  return symbols[0]
    ?? assets.find((asset) => asset.name.toLowerCase() === normalized)
    ?? assets.find((asset) => asset.symbol.toLowerCase().startsWith(normalized))
    ?? assets.find((asset) => asset.name.toLowerCase().startsWith(normalized))
    ?? assets.find((asset) => `${asset.name} ${asset.symbol} ${asset.id}`.toLowerCase().includes(normalized));
}
