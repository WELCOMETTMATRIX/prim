import { CATEGORIES, type CategoryId } from "./trust";

/**
 * The board plan. A central avenue holds the engine core; category zones line both sides.
 * Every zone has a service corridor on one side with its swarm base at the avenue end.
 * Chips sit on a regular grid, so the gaps between rows are lanes a spider can walk
 * without ever crossing a chip.
 */
export const CELL_X = 1.7;
export const CELL_Z = 1.5;
export const CHIP_W = 1.18;
export const CHIP_D = 1.0;
export const BLOCK_SIZE = 8;
export const BLOCK_CAPACITY = BLOCK_SIZE * BLOCK_SIZE;
export const BLOCK_W = BLOCK_SIZE * CELL_X;
export const BLOCK_D = BLOCK_SIZE * CELL_Z;
export const BLOCK_GAP = 2.4;
export const CORRIDOR = 5;
export const ZONE_GAP = 4;
export const AVENUE_HALF = 10;
export const FRONT_MARGIN = 0.75;
export const BASE_Z = 6.9;
export const BASE_HALF_DEPTH = 1.3;
export const APRON_Z = 9.2;
export const WORLD_MARGIN = 6;
export const DOCK_Z = 9.4;
/** Service lane between the station bases and the parking bays: traffic crosses sectors along it. */
export const SERVICE_LANE_Z = 8.45;
/**
 * Parking bays: six files across the corridor, one spider per bay. Parked spiders lie across
 * the corridor, so a bay is a little wider than a leg span in both directions and neighbours
 * always have visible floor between them. The rows run back behind the service lane along
 * the whole sector, so a full crew can park without crowding the base.
 */
const DOCK_COLUMNS = [-1.95, -1.17, -0.39, 0.39, 1.17, 1.95];
export const DOCK_ROW_PITCH = 0.9;
export const DOCK_ROWS = 24;
const DOCK_REACH = DOCK_Z + (DOCK_ROWS - 1) * DOCK_ROW_PITCH;
/** Every worker owns one bay; the bay count is the crew a sector can hold. */
export const SECTOR_BAYS = DOCK_COLUMNS.length * DOCK_ROWS;

/** Parking bay `slot` of a zone: its own spot behind the service lane, clear of walking traffic. */
export function dockPoint(zone: Zone, slot: number): Point {
  return [
    zone.corridorX + DOCK_COLUMNS[slot % DOCK_COLUMNS.length]!,
    zone.side * (DOCK_Z + Math.floor(slot / DOCK_COLUMNS.length) * DOCK_ROW_PITCH),
  ];
}

export type Point = [number, number];
export type Block = {
  zone: number;
  start: number;
  count: number;
  cx: number;
  cz: number;
  x0: number;
  zStart: number;
};
export type Zone = {
  index: number;
  category: CategoryId;
  side: -1 | 1;
  start: number;
  count: number;
  slotX0: number;
  corridorX: number;
  x0: number;
  x1: number;
  depth: number;
  base: Point;
  blocks: number[];
};
export type Cable = { zone: number; points: Point[]; length: number };
export type WorldLayout = {
  total: number;
  positions: Float32Array;
  zoneOf: Uint8Array;
  zones: Zone[];
  blocks: Block[];
  cables: Cable[];
  hub: Point;
  width: number;
  depth: number;
  /** Base-free, core-clear columns where a spider can cross the avenue between the two sides. */
  crossings: number[];
};

/** Larger zones spread sideways so no zone runs far deeper than its neighbours. */
const zoneColumns = (blocks: number) => (blocks >= 24 ? 6 : blocks >= 9 ? 4 : blocks >= 3 ? 2 : 1);
const zoneWidth = (columns: number) => columns * BLOCK_W + (columns - 1) * BLOCK_GAP;

/** Category order first, then the order the caller supplied (rank). */
export function orderByCategory<T extends { category?: CategoryId }>(assets: readonly T[]): T[] {
  const order = new Map(CATEGORIES.map((c, i) => [c.id, i]));
  return assets
    .map((asset, i) => ({ asset, i, o: order.get(asset.category ?? "alt") ?? 7 }))
    .sort((a, b) => a.o - b.o || a.i - b.i)
    .map((item) => item.asset);
}

/** `categories` lists each asset's category; equal categories must be contiguous. */
export function buildWorldLayout(categories: readonly CategoryId[]): WorldLayout {
  const total = categories.length;
  const runs: { category: CategoryId; start: number; count: number }[] = [];
  categories.forEach((category, i) => {
    const last = runs.at(-1);
    if (last && last.category === category) last.count++;
    else {
      if (runs.some((r) => r.category === category))
        throw new Error("Assets must be grouped by category");
      runs.push({ category, start: i, count: 1 });
    }
  });
  const completeRuns = CATEGORIES.map(
    (category) =>
      runs.find((run) => run.category === category.id) ?? {
        category: category.id,
        start: total,
        count: 0,
      },
  );
  // Balance the two sides of the avenue by width.
  const rows: { side: -1 | 1; width: number; runs: typeof runs }[] = [
    { side: -1, width: 0, runs: [] },
    { side: 1, width: 0, runs: [] },
  ];
  for (const run of completeRuns) {
    const row = rows[0]!.width <= rows[1]!.width ? rows[0]! : rows[1]!;
    const columns = zoneColumns(Math.ceil(run.count / BLOCK_CAPACITY));
    row.width += (row.runs.length ? ZONE_GAP : 0) + CORRIDOR + zoneWidth(columns);
    row.runs.push(run);
  }
  const positions = new Float32Array(total * 2);
  const zoneOf = new Uint8Array(total);
  const zones: Zone[] = [];
  const blocks: Block[] = [];
  let maxDepth = 0;
  for (const row of rows) {
    let x = -row.width / 2;
    for (const run of row.runs) {
      const blockCount = Math.ceil(run.count / BLOCK_CAPACITY);
      const columns = zoneColumns(blockCount);
      const blockRows = Math.ceil(blockCount / columns);
      const depth = FRONT_MARGIN + blockRows * BLOCK_D + (blockRows - 1) * BLOCK_GAP;
      const zone: Zone = {
        index: zones.length,
        category: run.category,
        side: row.side,
        start: run.start,
        count: run.count,
        slotX0: x,
        corridorX: x + CORRIDOR / 2,
        x0: x + CORRIDOR,
        x1: x + CORRIDOR + zoneWidth(columns),
        depth,
        base: [x + CORRIDOR / 2, row.side * BASE_Z],
        blocks: [],
      };
      for (let b = 0; b < blockCount; b++) {
        const x0 = zone.x0 + (b % columns) * (BLOCK_W + BLOCK_GAP);
        const zStart = AVENUE_HALF + FRONT_MARGIN + Math.floor(b / columns) * (BLOCK_D + BLOCK_GAP);
        const start = run.start + b * BLOCK_CAPACITY;
        const count = Math.min(BLOCK_CAPACITY, run.count - b * BLOCK_CAPACITY);
        zone.blocks.push(blocks.length);
        blocks.push({
          zone: zone.index,
          start,
          count,
          x0,
          zStart,
          cx: x0 + BLOCK_W / 2,
          cz: row.side * (zStart + BLOCK_D / 2),
        });
        for (let i = 0; i < count; i++) {
          positions[(start + i) * 2] = x0 + ((i % BLOCK_SIZE) + 0.5) * CELL_X;
          positions[(start + i) * 2 + 1] =
            row.side * (zStart + (Math.floor(i / BLOCK_SIZE) + 0.5) * CELL_Z);
          zoneOf[start + i] = zone.index;
        }
      }
      zones.push(zone);
      maxDepth = Math.max(maxDepth, depth);
      x = zone.x1 + ZONE_GAP;
    }
  }
  const width = Math.max(40, ...rows.map((r) => r.width)) + WORLD_MARGIN * 2;
  // The floor always reaches behind the last parking row, even for a small board.
  const depth =
    (AVENUE_HALF + Math.max(BLOCK_D, maxDepth, DOCK_REACH - AVENUE_HALF + 1) + WORLD_MARGIN) * 2;
  return {
    total,
    positions,
    zoneOf,
    zones,
    blocks,
    cables: buildCables(zones),
    hub: [0, 0],
    width,
    depth,
    crossings: buildCrossings(zones, width),
  };
}

/** The core pad plus every station base footprint; a crossing column must clear all of them. */
const CORE_CLEARANCE = 4.2;
const BASE_CLEARANCE = 2.3;
const CROSSING_MIN_GAP = 1.2;

function buildCrossings(zones: Zone[], width: number): number[] {
  const edge = width / 2 - 1.5;
  const blocked: [number, number][] = [
    [-CORE_CLEARANCE, CORE_CLEARANCE],
    ...zones.map((zone): [number, number] => [
      zone.corridorX - BASE_CLEARANCE,
      zone.corridorX + BASE_CLEARANCE,
    ]),
  ];
  blocked.sort((a, b) => a[0] - b[0]);
  const columns: number[] = [];
  let cursor = -edge;
  for (const [lo, hi] of blocked) {
    if (lo - cursor >= CROSSING_MIN_GAP) columns.push((cursor + lo) / 2);
    cursor = Math.max(cursor, hi);
  }
  if (edge - cursor >= CROSSING_MIN_GAP) columns.push((cursor + edge) / 2);
  if (!columns.length) columns.push(-edge, edge);
  return columns;
}

/** Crossing column that keeps a trip closest to both sectors it connects. */
function nearestCrossing(layout: WorldLayout, fromX: number, toX: number): number {
  let best = layout.crossings[0] ?? 0;
  let bestCost = Infinity;
  for (const column of layout.crossings) {
    const cost = Math.abs(column - fromX) + Math.abs(column - toX);
    if (cost < bestCost) {
      bestCost = cost;
      best = column;
    }
  }
  return best;
}

/**
 * One trunk cable per zone. The farthest zone takes the lane nearest the core,
 * so cables on the same side never cross.
 */
function buildCables(zones: Zone[]): Cable[] {
  const cables: Cable[] = [];
  for (const side of [-1, 1] as const)
    for (const direction of [-1, 1]) {
      const group = zones
        .filter((z) => z.side === side && (direction < 0 ? z.corridorX < 0 : z.corridorX >= 0))
        .sort((a, b) => Math.abs(b.corridorX) - Math.abs(a.corridorX));
      group.forEach((zone, order) => {
        const laneZ = side * (4 + order * 0.36);
        const portX = direction * (0.5 + (group.length - 1 - order) * 0.55);
        const points: Point[] = [
          [portX, side * 3.1],
          [portX, laneZ],
          [zone.corridorX, laneZ],
          [zone.corridorX, side * (BASE_Z - BASE_HALF_DEPTH)],
        ];
        cables.push({ zone: zone.index, points, length: polylineLength(points) });
      });
    }
  return cables.sort((a, b) => a.zone - b.zone);
}

export function polylineLength(points: readonly Point[]) {
  let length = 0;
  for (let i = 1; i < points.length; i++)
    length += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
  return length;
}
/** Point at distance `s` along a polyline, clamped to its ends. */
export function pointAlong(points: readonly Point[], s: number, out: Point = [0, 0]): Point {
  let remaining = Math.max(0, s);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    const segment = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (remaining <= segment || i === points.length - 1) {
      const t = segment > 0 ? Math.min(1, remaining / segment) : 0;
      out[0] = a[0] + (b[0] - a[0]) * t;
      out[1] = a[1] + (b[1] - a[1]) * t;
      return out;
    }
    remaining -= segment;
  }
  const first = points[0];
  out[0] = first?.[0] ?? 0;
  out[1] = first?.[1] ?? 0;
  return out;
}

export function chipPosition(layout: WorldLayout, index: number): Point {
  return [layout.positions[index * 2] ?? 0, layout.positions[index * 2 + 1] ?? 0];
}
/** The lane on the avenue side of a chip's row: the cell boundary, clear of every chip. */
export function laneZ(layout: WorldLayout, index: number) {
  const zone = layout.zones[layout.zoneOf[index] ?? 0]!;
  return (layout.positions[index * 2 + 1] ?? 0) - zone.side * (CELL_Z / 2);
}

/**
 * Walking route from a zone's apron to a chip: along the corridor, along the row lane,
 * then a short step to the chip's edge. `lateral` (-1..1) shifts the walker inside the
 * lane so opposing traffic keeps to its own side. With `fromZoneIndex` pointing at another
 * sector, the route first leaves its own corridor along the avenue service lane, crosses
 * the centre only at a base-free column, and then enters the chip's own corridor.
 */
export function spiderRoute(
  layout: WorldLayout,
  index: number,
  from: Point,
  lateral: number,
  fromZoneIndex = layout.zoneOf[index] ?? 0,
): Point[] {
  const zone = layout.zones[layout.zoneOf[index] ?? 0]!;
  const origin = layout.zones[fromZoneIndex] ?? zone;
  const [x, z] = chipPosition(layout, index);
  const lane = laneZ(layout, index);
  const shift = Math.max(-1, Math.min(1, lateral));
  const corridorX = zone.corridorX + shift * 1.4;
  const laneOffset = lane - zone.side * shift * 0.07;
  const portX = x + shift * 0.3;
  const port: Point = [portX, lane + zone.side * 0.09];
  if (origin.index === zone.index)
    return [from, [corridorX, laneOffset], [portX, laneOffset], port];
  const points: Point[] = [from, [origin.corridorX + shift * 1.4, origin.side * SERVICE_LANE_Z]];
  if (origin.side !== zone.side) {
    const crossX = nearestCrossing(layout, origin.corridorX, zone.corridorX);
    points.push([crossX, origin.side * SERVICE_LANE_Z], [crossX, zone.side * SERVICE_LANE_Z]);
  }
  points.push(
    [corridorX, zone.side * SERVICE_LANE_Z],
    [corridorX, laneOffset],
    [portX, laneOffset],
    port,
  );
  return points;
}

/**
 * One lap of a sector's ring road: corridor edge, front lane, outer side lane, back lane
 * behind the last row of chips and up the corridor edge again. `lane` (0..2) shifts the lap
 * onto parallel tracks, so patrolling workers cover the whole sector down to its back rows
 * instead of walking a single file. Every leg stays on clear floor.
 */
export function sectorPatrol(zone: Zone, lane = 0): Point[] {
  const reach = Math.max(zone.depth, FRONT_MARGIN + BLOCK_D);
  const track = Math.max(0, Math.min(2, Math.floor(lane))) * 0.55;
  const front = zone.side * (AVENUE_HALF + FRONT_MARGIN / 2);
  const back = zone.side * (AVENUE_HALF + reach + 0.6 + track);
  const corridorEdge = zone.x0 - 0.2;
  const outer = zone.x1 + 0.9 + track;
  return [
    [corridorEdge, front],
    [outer, front],
    [outer, back],
    [corridorEdge, back],
  ];
}

/** True when a point lies on a chip package (with `pad` extra clearance). */
export function onChip(layout: WorldLayout, x: number, z: number, pad = 0): boolean {
  for (const block of layout.blocks) {
    const side = layout.zones[block.zone]!.side;
    const localX = x - block.x0;
    const localZ = side * z - block.zStart;
    if (localX < 0 || localX >= BLOCK_W || localZ < 0 || localZ >= BLOCK_D) continue;
    const column = Math.floor(localX / CELL_X),
      row = Math.floor(localZ / CELL_Z);
    if (row * BLOCK_SIZE + column >= block.count) return false;
    return (
      Math.abs(localX - (column + 0.5) * CELL_X) < CHIP_W / 2 + pad &&
      Math.abs(localZ - (row + 0.5) * CELL_Z) < CHIP_D / 2 + pad
    );
  }
  return false;
}

/** Nearest chips to a point, searching blocks outward. Returns asset indices, closest first. */
export function nearestChips(layout: WorldLayout, x: number, z: number, limit: number): number[] {
  if (limit <= 0) return [];
  const order = layout.blocks
    .map((block, i) => ({
      i,
      d:
        Math.max(0, Math.abs(block.cx - x) - BLOCK_W / 2) ** 2 +
        Math.max(0, Math.abs(block.cz - z) - BLOCK_D / 2) ** 2,
    }))
    .sort((a, b) => a.d - b.d);
  const best: { index: number; d: number }[] = [];
  for (const entry of order) {
    if (best.length === limit && entry.d > best[best.length - 1]!.d) break;
    const block = layout.blocks[entry.i]!;
    for (let index = block.start; index < block.start + block.count; index++) {
      const d =
        ((layout.positions[index * 2] ?? 0) - x) ** 2 +
        ((layout.positions[index * 2 + 1] ?? 0) - z) ** 2;
      if (best.length === limit && d >= best[best.length - 1]!.d) continue;
      let slot = best.findIndex((item) => item.d > d);
      if (slot < 0) slot = best.length;
      best.splice(slot, 0, { index, d });
      if (best.length > limit) best.pop();
    }
  }
  return best.map((item) => item.index);
}
