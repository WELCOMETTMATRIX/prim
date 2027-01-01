import type { CatalogAsset } from "./token-catalog";
import { allocateSpiders, SwarmSim } from "./swarm-sim";
import { buildWorldLayout, orderByCategory, SECTOR_BAYS } from "./world-layout";

export type WorldState = {
  layout: ReturnType<typeof buildWorldLayout>;
  sim: SwarmSim;
  index: Map<string, number>;
  assets: CatalogAsset[];
  sourceAssets: CatalogAsset[];
  allocation: number[];
  membership: string;
  budget: number;
};

/** Keeps the live simulation stable across quote refreshes and transient empty feeds. */
export class WorldSession {
  private current: WorldState | null = null;

  update(assets: CatalogAsset[], budget: number): WorldState | null {
    if (!assets.length) return this.current;
    if (this.current?.sourceAssets === assets && this.current.budget === budget)
      return this.current;

    const membership = JSON.stringify(
      assets
        .map((asset) => ({ id: asset.id, category: asset.category }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    );
    if (this.current?.membership === membership && this.current.budget === budget) {
      const refreshed = new Map(assets.map((asset) => [asset.id, asset]));
      this.current.assets = this.current.assets.map((asset) => refreshed.get(asset.id) ?? asset);
      this.current.sourceAssets = assets;
      return this.current;
    }

    const orderedAssets = orderByCategory(assets);
    const layout = buildWorldLayout(orderedAssets.map((asset) => asset.category));
    const allocation = allocateSpiders(layout, Math.min(budget, layout.zones.length * SECTOR_BAYS));
    this.current = {
      layout,
      sim: new SwarmSim(layout, allocation),
      index: new Map(orderedAssets.map((asset, i) => [asset.id, i])),
      assets: orderedAssets,
      sourceAssets: assets,
      allocation,
      membership,
      budget,
    };
    return this.current;
  }
}
