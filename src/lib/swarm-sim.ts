import type { CategoryId } from "./trust";
import {
  dockPoint,
  onChip,
  pointAlong,
  sectorPatrol,
  spiderRoute,
  SECTOR_BAYS,
  type Point,
  type WorldLayout,
} from "./world-layout";

/**
 * The swarm pipeline, with no rendering in it:
 *   feed -> core -> cable packet -> base -> spider walks to chip -> samples it -> walks back
 *   -> base -> cable packet -> core.
 * Nothing is dispatched until its work order has physically arrived over the cable,
 * and the core only counts a result once its packet has travelled back.
 */
export const SPIDER_SPEED = 2.3;
export const PACKET_SPEED = 16;
export const COLLECT_SECONDS = 0.9;
export const UNLOAD_SECONDS = 0.5;
export const UPLINK_INTERVAL = 1.5;
export const TURN_RATE = 9;
/** Closest two workers may walk side by side: a leg span plus a clear gap of floor. */
export const SPIDER_SPACING = 0.58;
/** Sideways speed a worker uses to keep that gap: gentler than walking, so it never stalls a route. */
const SPACING_SPEED = 1.2;
/** Hard cap on a sidestep as a share of that frame's walk, so a walker always keeps headway. */
const SPACING_SHARE = 0.45;
/** Furthest a walker may stray from the lane it is walking: keeps it clear of the chips. */
const LANE_HALF_WIDTH = 0.12;

export const enum SpiderState {
  Idle = 0,
  Outbound = 1,
  Collecting = 2,
  Returning = 3,
  Unloading = 4,
  Patrolling = 5,
}
export type PacketKind = "market" | "news" | "network" | "results";
export type Packet = {
  zone: number;
  direction: 1 | -1;
  distance: number;
  payload: number;
  kind: PacketKind;
  tokens: number[] | null;
};
export type Reading = { token: number; price: number; change: number; delta: number; at: number };
export type BaseState = {
  queued: number;
  delivered: number;
  failed: number;
  outbox: number;
  received: number;
  readings: Reading[];
  uplinkTimer: number;
  lastOrderAt: number;
};
export type CoreState = {
  sent: number;
  processed: number;
  failed: number;
  packetsOut: number;
  packetsIn: number;
  headlines: number;
  nodeReports: number;
};

/** How many recent quotes a worker remembers and can pass on to its neighbours. */
const KNOWLEDGE_SIZE = 4;

/** Everything one worker is doing and everything it has collected, for its dossier. */
export type SpiderReport = {
  index: number;
  category: CategoryId;
  bay: number;
  state: SpiderState;
  target: number;
  trips: number;
  relayed: number;
  knowledge: Reading[];
  lastToken: number;
  lastPrice: number;
  lastChange: number;
  lastDelta: number;
  lastAt: number;
  distance: number;
  time: number;
};

export type SwarmSnapshot = {
  version: 1;
  zones: CategoryId[];
  time: number;
  core: CoreState;
  exchanges: number;
  bases: { delivered: number; failed: number; received: number; readings: Reading[] }[];
  samples: { index: number; lastSample: number; lastVisit: number }[];
  spiders: {
    category: CategoryId;
    bay: number;
    x: number;
    z: number;
    heading: number;
    gait: number;
    trips: number;
    relayed: number;
    lastToken: number;
    lastPrice: number;
    lastChange: number;
    lastDelta: number;
    lastAt: number;
    knowledge: Reading[];
  }[];
};

const ROUTE_POINTS = 14;
function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Spiders per sector: every sector gets at least `minimum` workers (the total budget outranks
 * that floor when it is too small), the rest follows sector size up to `maximum` parking bays.
 * A sector can never hold more workers than it has bays, so no spider has to share a spot.
 */
export function allocateSpiders(
  layout: WorldLayout,
  budget: number,
  minimum = 24,
  maximum = SECTOR_BAYS,
): number[] {
  if (!Number.isSafeInteger(budget) || budget < 0)
    throw new RangeError("Spider budget must be a non-negative integer");
  const cap = Math.max(0, Math.floor(maximum));
  const floor = Math.max(0, Math.min(cap, Math.floor(minimum)));
  const zones = layout.zones;
  if (budget > zones.length * cap)
    throw new RangeError(
      `Spider budget ${budget} exceeds the ${zones.length * cap} worker sector capacity`,
    );
  const out = zones.map(() => 0);
  let remaining = budget;
  // The total budget outranks the preferred minimum when there are too many zones.
  for (let round = 0; round < floor && remaining; round++) {
    for (let i = 0; i < out.length && remaining; i++) {
      out[i] = out[i]! + 1;
      remaining--;
    }
  }
  const weight = (i: number) => Math.max(1, zones[i]!.count);
  while (remaining > 0) {
    const active = out.map((_, i) => i).filter((i) => out[i]! < cap);
    if (!active.length) break;
    const before = remaining;
    const total = active.reduce((sum, i) => sum + weight(i), 0);
    const shares = active.map((i) => ({ i, share: (remaining * weight(i)) / total }));
    for (const { i, share } of shares) {
      const take = Math.min(cap - out[i]!, Math.floor(share));
      out[i] = out[i]! + take;
      remaining -= take;
    }
    // Leftover seats go to the sectors with the largest fractional share.
    const order = shares
      .map(({ i, share }) => ({ i, rest: share - Math.floor(share) }))
      .sort((a, b) => b.rest - a.rest || a.i - b.i);
    for (const { i } of order) {
      if (!remaining) break;
      if (out[i]! < cap) {
        out[i] = out[i]! + 1;
        remaining--;
      }
    }
    if (remaining === before) break;
  }
  return out;
}

export class SwarmSim {
  readonly layout: WorldLayout;
  readonly count: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly heading: Float32Array;
  /** Distance walked: drives the leg cycle. */
  readonly gait: Float32Array;
  /** 0 standing .. 1 walking, eased. */
  readonly moving: Float32Array;
  /** 0 empty .. 1 carrying a sample, eased. */
  readonly carry: Float32Array;
  readonly state: Uint8Array;
  readonly zone: Uint8Array;
  readonly target: Int32Array;
  /** Samples this worker has delivered to its base. */
  readonly trips: Uint32Array;
  /** Quotes this worker picked up from a neighbour. */
  readonly relayed: Uint32Array;
  readonly lastToken: Int32Array;
  readonly lastPrice: Float64Array;
  readonly lastChange: Float32Array;
  readonly lastDelta: Float32Array;
  readonly lastAt: Float32Array;
  /** Newest quotes this worker can pass on: its own samples and what neighbours told it. */
  private readonly knowledge: Reading[][];
  private readonly speed: Float32Array;
  private readonly lateral: Float32Array;
  private readonly timer: Float32Array;
  private readonly route: Float32Array;
  private readonly routeLength: Uint8Array;
  private readonly routeIndex: Uint8Array;
  private readonly patrolIndex: Uint8Array;
  private readonly carried: Float64Array;
  private readonly carriedChange: Float32Array;
  readonly peerLinks: {
    from: number;
    to: number;
    token: number;
    price: number;
    change: number;
    at: number;
  }[] = [];
  readonly peerReadings: (Reading | undefined)[];
  private peerTimer = 0;
  exchanges = 0;
  /** Each spider's own parking bay beside its base. */
  private readonly dockX: Float32Array;
  private readonly dockZ: Float32Array;
  readonly bases: BaseState[];
  readonly core: CoreState = {
    sent: 0,
    processed: 0,
    failed: 0,
    packetsOut: 0,
    packetsIn: 0,
    headlines: 0,
    nodeReports: 0,
  };
  readonly packets: Packet[] = [];
  /** Chips sampled since the renderer last drained this list. */
  readonly sampled: number[] = [];
  time = 0;
  private readonly price: Float64Array;
  private readonly change: Float32Array;
  private readonly lastSample: Float64Array;
  private readonly pending: Uint8Array;
  private readonly lastVisit: Float32Array;
  private readonly queues: number[][];
  private readonly random: () => number;
  private readonly peerBuckets = new Map<number, number[]>();
  private readonly activePeerBuckets: number[] = [];
  private readonly peerBucketStride: number;
  private readonly spacingBuckets = new Map<number, number[]>();
  private readonly activeSpacingBuckets: number[] = [];
  private readonly spacingStride: number;

  constructor(layout: WorldLayout, perZone: readonly number[], seed = 7) {
    this.layout = layout;
    this.random = mulberry(seed);
    this.count = layout.zones.reduce((sum, _zone, i) => sum + (perZone[i] ?? 0), 0);
    const n = this.count;
    this.x = new Float32Array(n);
    this.z = new Float32Array(n);
    this.heading = new Float32Array(n);
    this.gait = new Float32Array(n);
    this.moving = new Float32Array(n);
    this.carry = new Float32Array(n);
    this.state = new Uint8Array(n);
    this.zone = new Uint8Array(n);
    this.target = new Int32Array(n).fill(-1);
    this.trips = new Uint32Array(n);
    this.relayed = new Uint32Array(n);
    this.lastToken = new Int32Array(n).fill(-1);
    this.lastPrice = new Float64Array(n).fill(NaN);
    this.lastChange = new Float32Array(n).fill(NaN);
    this.lastDelta = new Float32Array(n).fill(0);
    this.lastAt = new Float32Array(n).fill(-1);
    this.knowledge = Array.from({ length: n }, () => []);
    this.speed = new Float32Array(n);
    this.lateral = new Float32Array(n);
    this.timer = new Float32Array(n);
    this.route = new Float32Array(n * ROUTE_POINTS * 2);
    this.routeLength = new Uint8Array(n);
    this.routeIndex = new Uint8Array(n);
    this.patrolIndex = new Uint8Array(n);
    this.carried = new Float64Array(n);
    this.carriedChange = new Float32Array(n);
    this.peerReadings = Array.from({ length: n });
    this.dockX = new Float32Array(n);
    this.dockZ = new Float32Array(n);
    this.price = new Float64Array(layout.total).fill(NaN);
    this.change = new Float32Array(layout.total).fill(NaN);
    this.lastSample = new Float64Array(layout.total).fill(NaN);
    this.pending = new Uint8Array(layout.total);
    this.lastVisit = new Float32Array(layout.total).fill(-1);
    this.queues = layout.zones.map(() => []);
    this.peerBucketStride = Math.ceil(layout.width / 1.8) + 4;
    this.spacingStride = Math.ceil(layout.width / SPIDER_SPACING) + 4;
    this.bases = layout.zones.map(() => ({
      queued: 0,
      delivered: 0,
      failed: 0,
      outbox: 0,
      received: 0,
      readings: [],
      uplinkTimer: 0,
      lastOrderAt: -1,
    }));
    let s = 0;
    layout.zones.forEach((zone, zi) => {
      for (let k = 0; k < (perZone[zi] ?? 0); k++, s++) {
        this.zone[s] = zi;
        const home = dockPoint(zone, k);
        this.x[s] = this.dockX[s] = home[0];
        this.z[s] = this.dockZ[s] = home[1];
        this.heading[s] = this.dockHeading(s);
        this.speed[s] = SPIDER_SPEED * (0.8 + this.random() * 0.45);
        this.lateral[s] = 0.25 + this.random() * 0.75;
        this.timer[s] = this.random() * 3;
      }
    });
  }

  /** Parked spiders face the corridor, ready to leave. */
  private dockHeading(s: number) {
    return this.dockX[s]! < this.layout.zones[this.zone[s]!]!.corridorX
      ? Math.PI / 2
      : -Math.PI / 2;
  }

  /** New quotes reach the core; one work-order packet per zone leaves on its cable. */
  ingestMarket(prices: ArrayLike<number>, changes: ArrayLike<number>) {
    const orders: number[][] = this.layout.zones.map(() => []);
    for (let i = 0; i < this.layout.total; i++) {
      const next = prices[i] ?? NaN;
      const moved = !(next === this.price[i]);
      this.price[i] = next;
      this.change[i] = changes[i] ?? NaN;
      if (Number.isFinite(next) && (moved || !Number.isFinite(this.lastSample[i]!)))
        orders[this.layout.zoneOf[i] ?? 0]!.push(i);
    }
    orders.forEach((tokens, zone) => {
      if (tokens.length)
        this.send({
          zone,
          direction: 1,
          distance: 0,
          payload: tokens.length,
          kind: "market",
          tokens,
        });
    });
  }
  /** A headline about one zone's token, or market-wide when `zone` is -1. */
  ingestNews(zone: number) {
    this.core.headlines++;
    const zones = zone >= 0 ? [zone] : this.layout.zones.map((z) => z.index);
    for (const z of zones)
      this.send({ zone: z, direction: 1, distance: 0, payload: 1, kind: "news", tokens: null });
  }
  /** A fresh block-height report from the node pool. */
  ingestNetwork(nodesOnline: number) {
    this.core.nodeReports++;
    for (const zone of this.layout.zones)
      this.send({
        zone: zone.index,
        direction: 1,
        distance: 0,
        payload: nodesOnline,
        kind: "network",
        tokens: null,
      });
  }
  private send(packet: Packet) {
    if (!this.layout.cables[packet.zone]) return;
    this.packets.push(packet);
    if (packet.direction === 1) {
      this.core.packetsOut++;
      this.core.sent += packet.payload;
    }
  }

  step(deltaSeconds: number, paused = false) {
    if (paused) return;
    const dt = Math.max(0, Math.min(deltaSeconds, 0.05));
    if (!dt) return;
    this.time += dt;
    this.stepPackets(dt);
    this.stepBases(dt);
    for (let s = 0; s < this.count; s++) this.stepSpider(s, dt);
    this.separate(dt);
    this.stepPeers(dt);
  }

  private stepPackets(dt: number) {
    for (let i = this.packets.length - 1; i >= 0; i--) {
      const packet = this.packets[i]!;
      const cable = this.layout.cables[packet.zone]!;
      packet.distance += PACKET_SPEED * dt;
      if (packet.distance < cable.length) continue;
      this.packets.splice(i, 1);
      if (packet.direction === -1) {
        this.core.packetsIn++;
        this.core.processed += packet.payload;
        continue;
      }
      const base = this.bases[packet.zone]!;
      base.received++;
      base.lastOrderAt = this.time;
      if (!packet.tokens) continue;
      const queue = this.queues[packet.zone]!;
      for (const token of packet.tokens)
        if (!this.pending[token]) {
          this.pending[token] = 1;
          queue.push(token);
        }
      // Longest-unvisited chips first. Equal ages follow a golden-ratio stride through the
      // sector's own chip order, so every prefix of the queue covers the whole sector from the
      // front rows to the back instead of only the rows nearest the base.
      const start = this.layout.zones[packet.zone]!.start;
      const stride = (token: number) => ((token - start + 0.5) * 0.6180339887498949) % 1;
      queue.sort((a, b) => this.lastVisit[a]! - this.lastVisit[b]! || stride(a) - stride(b));
      base.queued = queue.length;
    }
  }

  private stepBases(dt: number) {
    this.bases.forEach((base, zone) => {
      base.uplinkTimer += dt;
      if (base.uplinkTimer < UPLINK_INTERVAL || !base.outbox) return;
      base.uplinkTimer = 0;
      this.send({
        zone,
        direction: -1,
        distance: 0,
        payload: base.outbox,
        kind: "results",
        tokens: null,
      });
      base.outbox = 0;
    });
  }

  private setRoute(s: number, points: readonly Point[]) {
    const offset = s * ROUTE_POINTS * 2;
    const length = Math.min(points.length, ROUTE_POINTS);
    for (let i = 0; i < length; i++) {
      this.route[offset + i * 2] = points[i]![0];
      this.route[offset + i * 2 + 1] = points[i]![1];
    }
    this.routeLength[s] = length;
    this.routeIndex[s] = 1;
  }

  /** A full lap of the sector ring road, starting from the corridor entry so no leg cuts across chips. */
  private setPatrolRoute(s: number, zoneIndex: number) {
    const corners = sectorPatrol(this.layout.zones[zoneIndex]!, this.patrolIndex[s]!);
    this.setRoute(s, [[this.x[s]!, this.z[s]!], ...corners, corners[0]!]);
  }

  /**
   * Own sector first: a sector's crew works its own chips, so every sector keeps its spiders
   * busy in its own rows from the front lane to the back. A worker with nothing left in its own
   * queue helps the closest sector whose queue still holds its stalest pending chip.
   */
  private nextWork(spiderZone: number, x: number, z: number): number {
    if (this.queues[spiderZone]!.length) return spiderZone;
    let chosen = -1;
    let bestAge = Infinity;
    let bestCost = Infinity;
    for (let zi = 0; zi < this.queues.length; zi++) {
      const queue = this.queues[zi]!;
      if (!queue.length || zi === spiderZone) continue;
      const age = this.lastVisit[queue[0]!]!;
      if (age > bestAge) continue;
      const zone = this.layout.zones[zi]!;
      const cost = Math.abs(zone.base[0] - x) + Math.abs(zone.base[1] - z);
      if (age < bestAge) {
        chosen = zi;
        bestAge = age;
        bestCost = cost;
      } else if (cost < bestCost) {
        chosen = zi;
        bestCost = cost;
      }
    }
    return chosen;
  }

  private dispatch(s: number) {
    const spiderZone = this.zone[s]!;
    const zoneIndex = this.nextWork(spiderZone, this.x[s]!, this.z[s]!);
    if (zoneIndex < 0) return false;
    const queue = this.queues[zoneIndex]!;
    const token = queue.shift();
    if (token === undefined) return false;
    this.bases[zoneIndex]!.queued = queue.length;
    this.target[s] = token;
    // A patrolling worker reaches the corridor again along the nearer half of its ring before
    // heading for a chip: a straight line from the outer or back lane would cut across chips.
    const prefix = this.patrolExit(s);
    const from: Point = prefix.at(-1) ?? [this.x[s]!, this.z[s]!];
    const trip = spiderRoute(this.layout, token, from, this.lateral[s]!, spiderZone);
    this.setRoute(s, [[this.x[s]!, this.z[s]!], ...prefix, ...trip.slice(1)]);
    this.state[s] = SpiderState.Outbound;
    return true;
  }

  /** Points that lead a patrolling worker off its ring by the shorter way, back to clear floor. */
  private patrolExit(s: number): Point[] {
    if (this.state[s] !== SpiderState.Patrolling) return [];
    const offset = s * ROUTE_POINTS * 2;
    const length = this.routeLength[s]!;
    const next = Math.min(this.routeIndex[s]!, length - 1);
    const at = (i: number): Point => [this.route[offset + i * 2]!, this.route[offset + i * 2 + 1]!];
    const here: Point = [this.x[s]!, this.z[s]!];
    const path = (indices: number[]) => {
      const points: Point[] = [];
      let total = 0;
      let [px, pz] = here;
      for (const i of indices) {
        const point = at(i);
        total += Math.hypot(point[0] - px, point[1] - pz);
        points.push(point);
        [px, pz] = point;
      }
      return { points, total };
    };
    const forward: number[] = [];
    for (let i = next; i < length; i++) forward.push(i);
    const backward: number[] = [];
    for (let i = Math.min(next - 1, length - 1); i >= 0; i--) backward.push(i);
    if (!forward.length) return backward.length ? path(backward).points : [];
    if (!backward.length) return path(forward).points;
    return path(forward).total <= path(backward).total
      ? path(forward).points
      : path(backward).points;
  }

  /** Walk along the current route. Returns true on arrival. */
  private walk(s: number, dt: number, speed: number): boolean {
    const offset = s * ROUTE_POINTS * 2;
    let budget = speed * dt;
    while (budget > 0 && this.routeIndex[s]! < this.routeLength[s]!) {
      const i = this.routeIndex[s]!;
      const tx = this.route[offset + i * 2]!,
        tz = this.route[offset + i * 2 + 1]!;
      const dx = tx - this.x[s]!,
        dz = tz - this.z[s]!;
      const distance = Math.hypot(dx, dz);
      if (distance > 1e-4) this.turn(s, Math.atan2(dx, dz), dt);
      if (distance <= budget) {
        this.x[s] = tx;
        this.z[s] = tz;
        this.gait[s]! += distance;
        budget -= distance;
        this.routeIndex[s] = i + 1;
      } else {
        this.x[s]! += (dx / distance) * budget;
        this.z[s]! += (dz / distance) * budget;
        this.gait[s]! += budget;
        budget = 0;
      }
    }
    return this.routeIndex[s]! >= this.routeLength[s]!;
  }
  private turn(s: number, target: number, dt: number) {
    let diff = target - this.heading[s]!;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.heading[s]! += diff * Math.min(1, TURN_RATE * dt);
  }
  private ease(array: Float32Array, s: number, target: number, dt: number) {
    array[s]! += (target - array[s]!) * Math.min(1, 8 * dt);
  }

  private stepSpider(s: number, dt: number) {
    const zoneIndex = this.zone[s]!;
    const base = this.bases[zoneIndex]!;
    let walking = false;
    switch (this.state[s]) {
      case SpiderState.Idle: {
        if (!this.dispatch(s)) {
          this.state[s] = SpiderState.Patrolling;
          this.setPatrolRoute(s, zoneIndex);
        }
        break;
      }
      case SpiderState.Patrolling:
        if (this.dispatch(s)) break;
        walking = true;
        if (this.walk(s, dt, this.speed[s]!)) {
          this.patrolIndex[s] = (this.patrolIndex[s]! + 1) % 3;
          this.setPatrolRoute(s, zoneIndex);
        }
        break;
      case SpiderState.Outbound:
        walking = true;
        if (this.walk(s, dt, this.speed[s]!)) {
          this.state[s] = SpiderState.Collecting;
          this.timer[s] = COLLECT_SECONDS;
        }
        break;
      case SpiderState.Collecting: {
        const token = this.target[s]!;
        const tokenZone = this.layout.zones[this.layout.zoneOf[token] ?? 0]!;
        this.turn(s, tokenZone.side > 0 ? 0 : Math.PI, dt);
        if ((this.timer[s]! -= dt) > 0) break;
        this.carried[s] = this.price[token]!;
        this.carriedChange[s] = this.change[token]!;
        // The spider itself now knows this quote and can pass it to the crew it walks past.
        const seen = this.lastSample[token]!;
        this.learn(s, {
          token,
          price: this.carried[s]!,
          change: this.carriedChange[s]!,
          delta: Number.isFinite(seen) && seen > 0 ? (this.carried[s]! / seen - 1) * 100 : 0,
          at: this.time,
        });
        const back = spiderRoute(
          this.layout,
          token,
          [this.dockX[s]!, this.dockZ[s]!],
          -this.lateral[s]!,
          zoneIndex,
        ).reverse();
        this.setRoute(s, back);
        // Start from where the spider stands, not from the mirrored port.
        this.route[s * ROUTE_POINTS * 2] = this.x[s]!;
        this.route[s * ROUTE_POINTS * 2 + 1] = this.z[s]!;
        this.routeIndex[s] = 1;
        this.state[s] = SpiderState.Returning;
        break;
      }
      case SpiderState.Returning:
        walking = true;
        if (this.walk(s, dt, this.speed[s]!)) {
          this.state[s] = SpiderState.Unloading;
          this.timer[s] = UNLOAD_SECONDS;
        }
        break;
      case SpiderState.Unloading: {
        if ((this.timer[s]! -= dt) > 0) break;
        const token = this.target[s]!;
        const price = this.carried[s]!;
        if (Number.isFinite(price)) {
          const previous = this.lastSample[token]!;
          const reading: Reading = {
            token,
            price,
            change: this.carriedChange[s]!,
            delta: Number.isFinite(previous) && previous > 0 ? (price / previous - 1) * 100 : 0,
            at: this.time,
          };
          base.readings.unshift(reading);
          if (base.readings.length > 6) base.readings.length = 6;
          this.lastSample[token] = price;
          this.lastVisit[token] = this.time;
          this.sampled.push(token);
          base.delivered++;
          base.outbox++;
          this.trips[s]!++;
          this.lastToken[s] = token;
          this.lastPrice[s] = price;
          this.lastChange[s] = reading.change;
          this.lastDelta[s] = reading.delta;
          this.lastAt[s] = this.time;
        } else {
          base.failed++;
          this.core.failed++;
        }
        this.pending[token] = 0;
        // Revisit actual quotes continuously, behind all outstanding first visits.
        if (Number.isFinite(this.price[token]!)) {
          const tokenZone = this.layout.zoneOf[token] ?? 0;
          this.pending[token] = 1;
          const queue = this.queues[tokenZone]!;
          queue.push(token);
          this.bases[tokenZone]!.queued = queue.length;
        }
        this.target[s] = -1;
        this.routeLength[s] = 0;
        this.routeIndex[s] = 0;
        this.timer[s] = this.random();
        this.state[s] = SpiderState.Idle;
        break;
      }
    }
    this.ease(this.moving, s, walking ? 1 : 0, dt);
    this.ease(
      this.carry,
      s,
      this.state[s] === SpiderState.Returning || this.state[s] === SpiderState.Unloading ? 1 : 0,
      dt,
    );
  }

  /**
   * Workers keep personal space: a walker within `SPIDER_SPACING` of another worker steps aside
   * along the vector between them, never onto a chip and never leaving the board. Parked and
   * collecting workers hold their ground, so walkers move around them instead of through them.
   */
  private separate(dt: number) {
    const cell = SPIDER_SPACING;
    for (const key of this.activeSpacingBuckets) this.spacingBuckets.get(key)!.length = 0;
    this.activeSpacingBuckets.length = 0;
    for (let s = 0; s < this.count; s++) {
      const key =
        Math.floor(this.x[s]! / cell) + Math.floor(this.z[s]! / cell) * this.spacingStride;
      let bucket = this.spacingBuckets.get(key);
      if (!bucket) {
        bucket = [];
        this.spacingBuckets.set(key, bucket);
        this.activeSpacingBuckets.push(key);
      } else if (!bucket.length) this.activeSpacingBuckets.push(key);
      bucket.push(s);
    }
    const limitX = this.layout.width / 2 - 0.5,
      limitZ = this.layout.depth / 2 - 0.5;
    for (let s = 0; s < this.count; s++) {
      if (this.moving[s]! < 0.25) continue;
      // Only a walker on its route has a lane to stay inside; a standing worker holds its bay.
      const leg = this.routeIndex[s]!,
        offset = s * ROUTE_POINTS * 2;
      if (leg < 1 || leg >= this.routeLength[s]!) continue;
      const ax = this.route[offset + (leg - 1) * 2]!,
        az = this.route[offset + (leg - 1) * 2 + 1]!;
      let dirX = this.route[offset + leg * 2]! - ax,
        dirZ = this.route[offset + leg * 2 + 1]! - az;
      const legLength = Math.hypot(dirX, dirZ);
      if (legLength < 1e-4) continue;
      dirX /= legLength;
      dirZ /= legLength;
      const cellX = Math.floor(this.x[s]! / cell),
        cellZ = Math.floor(this.z[s]! / cell);
      let pushX = 0,
        pushZ = 0;
      for (let dx = -1; dx <= 1; dx++)
        for (let dz = -1; dz <= 1; dz++) {
          const bucket = this.spacingBuckets.get(cellX + dx + (cellZ + dz) * this.spacingStride);
          if (!bucket) continue;
          for (const other of bucket) {
            if (other === s) continue;
            const ox = this.x[s]! - this.x[other]!,
              oz = this.z[s]! - this.z[other]!;
            const d2 = ox * ox + oz * oz;
            if (d2 >= cell * cell || d2 < 1e-9) continue;
            const d = Math.sqrt(d2);
            const share = ((cell - d) / d) * (this.moving[other]! < 0.25 ? 1 : 0.5);
            pushX += ox * share;
            pushZ += oz * share;
          }
        }
      if (!pushX && !pushZ) continue;
      const magnitude = Math.hypot(pushX, pushZ);
      const maxStep = Math.min(SPACING_SPEED * dt, this.speed[s]! * dt * SPACING_SHARE);
      const scale = magnitude > maxStep ? maxStep / magnitude : 1;
      let nx = this.x[s]! + pushX * scale,
        nz = this.z[s]! + pushZ * scale;
      // Slide the step along the lane: sideways motion stops at the lane edge instead of
      // accumulating into the chips over many frames.
      const across = (nx - ax) * -dirZ + (nz - az) * dirX;
      const clamped = Math.max(-LANE_HALF_WIDTH, Math.min(LANE_HALF_WIDTH, across));
      if (clamped !== across) {
        nx += -dirZ * (clamped - across);
        nz += dirX * (clamped - across);
      }
      if (Math.abs(nx) > limitX || Math.abs(nz) > limitZ || onChip(this.layout, nx, nz, 0.06))
        continue;
      this.x[s] = nx;
      this.z[s] = nz;
    }
  }

  /** Newest quote for `token` this worker knows, if any. */
  private knows(spider: number, token: number) {
    return this.knowledge[spider]!.find((reading) => reading.token === token);
  }
  private learn(spider: number, reading: Reading) {
    const cache = this.knowledge[spider]!;
    const seen = cache.findIndex((known) => known.token === reading.token);
    if (seen >= 0) cache.splice(seen, 1);
    cache.unshift(reading);
    if (cache.length > KNOWLEDGE_SIZE) cache.length = KNOWLEDGE_SIZE;
  }
  /** True when the reading is news to this worker: a token it never heard, or a fresher price. */
  private isNews(spider: number, reading: Reading) {
    const known = this.knows(spider, reading.token);
    if (!known) return true;
    if (known.price !== reading.price) return reading.at - known.at > 0.5;
    return reading.at - known.at > 8;
  }

  /**
   * Swarm intel mesh: workers in the same sector trade what they know, so a quote sampled by one
   * worker reaches the whole crew within a few hops. Only real samples travel this way; work
   * orders and results still go through the base, the cable and the core.
   */
  private stepPeers(dt: number) {
    for (let i = this.peerLinks.length - 1; i >= 0; i--) {
      if (this.time - this.peerLinks[i]!.at > 0.6) this.peerLinks.splice(i, 1);
    }
    this.peerTimer += dt;
    if (this.peerTimer < 0.25) return;
    this.peerTimer = 0;
    for (const key of this.activePeerBuckets) this.peerBuckets.get(key)!.length = 0;
    this.activePeerBuckets.length = 0;
    for (let spider = 0; spider < this.count; spider++) {
      const cellX = Math.floor(this.x[spider]! / 1.8);
      const cellZ = Math.floor(this.z[spider]! / 1.8);
      const key = cellX + cellZ * this.peerBucketStride;
      let bucket = this.peerBuckets.get(key);
      if (!bucket) {
        bucket = [];
        this.peerBuckets.set(key, bucket);
        this.activePeerBuckets.push(key);
      } else if (!bucket.length) this.activePeerBuckets.push(key);
      bucket.push(spider);
    }
    for (let from = 0; from < this.count; from++) {
      const said = this.knowledge[from]!;
      if (!said.length) continue;
      const cellX = Math.floor(this.x[from]! / 1.8);
      const cellZ = Math.floor(this.z[from]! / 1.8);
      let exchanged = false;
      for (let dx = -1; dx <= 1 && !exchanged; dx++)
        for (let dz = -1; dz <= 1 && !exchanged; dz++) {
          const bucket = this.peerBuckets.get(cellX + dx + (cellZ + dz) * this.peerBucketStride);
          if (!bucket) continue;
          for (const to of bucket) {
            if (from === to || this.zone[from] !== this.zone[to]) continue;
            if (Math.hypot(this.x[from]! - this.x[to]!, this.z[from]! - this.z[to]!) > 1.8)
              continue;
            const reading = said.find((candidate) => this.isNews(to, candidate));
            if (!reading) continue;
            this.peerReadings[to] = reading;
            this.learn(to, reading);
            this.relayed[to]!++;
            if (this.peerLinks.length < this.count) this.peerLinks.push({ from, to, ...reading });
            this.exchanges++;
            exchanged = true;
            break;
          }
        }
    }
  }

  /** Live dossier for one worker: what it is doing and everything it has collected. */
  report(s: number): SpiderReport {
    const zoneIndex = this.zone[s]!;
    let first = s;
    while (first > 0 && this.zone[first - 1] === zoneIndex) first--;
    return {
      index: s,
      category: this.layout.zones[zoneIndex]!.category,
      bay: s - first,
      state: this.state[s] as SpiderState,
      target: this.target[s]!,
      trips: this.trips[s]!,
      relayed: this.relayed[s]!,
      knowledge: [...this.knowledge[s]!],
      lastToken: this.lastToken[s]!,
      lastPrice: this.lastPrice[s]!,
      lastChange: this.lastChange[s]!,
      lastDelta: this.lastDelta[s]!,
      lastAt: this.lastAt[s]!,
      distance: this.gait[s]!,
      time: this.time,
    };
  }

  /** Everything needed to bring this swarm back after a reload or a rebuilt board. */
  snapshot(): SwarmSnapshot {
    const zones = this.layout.zones.map((zone) => zone.category);
    const spiders: SwarmSnapshot["spiders"] = [];
    for (let s = 0; s < this.count; s++) {
      const zoneIndex = this.zone[s]!;
      let first = s;
      while (first > 0 && this.zone[first - 1] === zoneIndex) first--;
      spiders.push({
        category: zones[zoneIndex]!,
        bay: s - first,
        x: this.x[s]!,
        z: this.z[s]!,
        heading: this.heading[s]!,
        gait: this.gait[s]!,
        trips: this.trips[s]!,
        relayed: this.relayed[s]!,
        lastToken: this.lastToken[s]!,
        lastPrice: this.lastPrice[s]!,
        lastChange: this.lastChange[s]!,
        lastDelta: this.lastDelta[s]!,
        lastAt: this.lastAt[s]!,
        knowledge: this.knowledge[s]!.map((reading) => ({ ...reading })),
      });
    }
    const samples: SwarmSnapshot["samples"] = [];
    for (let i = 0; i < this.layout.total; i++)
      if (Number.isFinite(this.lastSample[i]!) || this.lastVisit[i]! >= 0)
        samples.push({
          index: i,
          lastSample: this.lastSample[i]!,
          lastVisit: this.lastVisit[i]!,
        });
    return {
      version: 1,
      zones,
      time: this.time,
      core: { ...this.core },
      exchanges: this.exchanges,
      bases: this.bases.map((base) => ({
        delivered: base.delivered,
        failed: base.failed,
        received: base.received,
        readings: base.readings.map((reading) => ({ ...reading })),
      })),
      samples,
      spiders,
    };
  }

  /**
   * Puts a snapshot back into this simulation. Sectors are matched by category and workers by
   * their bay, so the same crew keeps its record when the board is rebuilt with other tokens.
   * `mapToken` turns a token index from the snapshot into this board's index, or -1 once the
   * token is gone. Restored workers carry no half-finished route: the next order arrives over the
   * cable like any other, so no sample is ever counted twice.
   */
  restore(snap: SwarmSnapshot, mapToken: (index: number) => number, keepPositions = false) {
    if (snap.version !== 1) return;
    this.time = Math.max(this.time, snap.time);
    this.core.sent = snap.core.sent;
    this.core.processed = snap.core.processed;
    this.core.failed = snap.core.failed;
    this.core.packetsOut = snap.core.packetsOut;
    this.core.packetsIn = snap.core.packetsIn;
    this.core.headlines = snap.core.headlines;
    this.core.nodeReports = snap.core.nodeReports;
    this.exchanges = Math.max(this.exchanges, snap.exchanges);
    const zoneByCategory = new Map(this.layout.zones.map((zone) => [zone.category, zone]));
    snap.bases.forEach((saved, oldZone) => {
      const category = snap.zones[oldZone];
      const zone = category === undefined ? undefined : zoneByCategory.get(category);
      if (!zone) return;
      const base = this.bases[zone.index]!;
      base.delivered = saved.delivered;
      base.failed = saved.failed;
      base.received = saved.received;
      base.readings = saved.readings
        .map((reading) => ({ ...reading, token: mapToken(reading.token) }))
        .filter((reading) => reading.token >= 0)
        .slice(0, 6);
    });
    for (const sample of snap.samples) {
      const token = mapToken(sample.index);
      if (token < 0 || token >= this.layout.total) continue;
      this.lastSample[token] = sample.lastSample;
      this.lastVisit[token] = sample.lastVisit;
    }
    const crews = new Map<CategoryId, { first: number; crew: number }>();
    let cursor = 0;
    this.layout.zones.forEach((zone, zoneIndex) => {
      let crew = 0;
      while (cursor + crew < this.count && this.zone[cursor + crew] === zoneIndex) crew++;
      crews.set(zone.category, { first: cursor, crew });
      cursor += crew;
    });
    const limitX = this.layout.width / 2 - 0.5;
    const limitZ = this.layout.depth / 2 - 0.5;
    for (const saved of snap.spiders) {
      const group = crews.get(saved.category);
      if (!group || saved.bay < 0 || saved.bay >= group.crew) continue;
      const s = group.first + saved.bay;
      this.trips[s] = saved.trips;
      this.relayed[s] = saved.relayed;
      this.lastToken[s] = saved.lastToken < 0 ? -1 : mapToken(saved.lastToken);
      this.lastPrice[s] = saved.lastPrice;
      this.lastChange[s] = saved.lastChange;
      this.lastDelta[s] = saved.lastDelta;
      this.lastAt[s] = saved.lastAt;
      this.knowledge[s] = saved.knowledge
        .map((reading) => ({ ...reading, token: mapToken(reading.token) }))
        .filter((reading) => reading.token >= 0)
        .slice(0, KNOWLEDGE_SIZE);
      if (!keepPositions) continue;
      if (Math.abs(saved.x) > limitX || Math.abs(saved.z) > limitZ) continue;
      if (onChip(this.layout, saved.x, saved.z, 0.06)) continue;
      this.x[s] = saved.x;
      this.z[s] = saved.z;
      this.heading[s] = saved.heading;
      this.gait[s] = saved.gait;
    }
  }

  /** World position of a packet on its cable. */
  packetPosition(packet: Packet, out: Point = [0, 0]): Point {
    const cable = this.layout.cables[packet.zone]!;
    return pointAlong(
      cable.points,
      packet.direction === 1 ? packet.distance : cable.length - packet.distance,
      out,
    );
  }
  totals() {
    let queued = 0,
      delivered = 0,
      failed = 0,
      coveredSectors = 0,
      idle = 0,
      patrolling = 0,
      collecting = 0,
      returning = 0,
      unloading = 0,
      outbound = 0;
    for (const base of this.bases) {
      queued += base.queued;
      delivered += base.delivered;
      failed += base.failed;
      if (base.delivered > 0) coveredSectors++;
    }
    for (let s = 0; s < this.count; s++) {
      switch (this.state[s]) {
        case SpiderState.Idle:
          idle++;
          break;
        case SpiderState.Patrolling:
          patrolling++;
          break;
        case SpiderState.Outbound:
          outbound++;
          break;
        case SpiderState.Collecting:
          collecting++;
          break;
        case SpiderState.Returning:
          returning++;
          break;
        case SpiderState.Unloading:
          unloading++;
          break;
      }
    }
    const active = outbound + collecting + returning + unloading;
    return {
      spiders: this.count,
      busy: active,
      active,
      idle,
      patrolling,
      outbound,
      collecting,
      returning,
      unloading,
      queued,
      pendingAssignments: queued,
      delivered,
      failed,
      coveredSectors,
      sectors: this.bases.length,
      processed: this.core.processed,
      inFlight: this.packets.length,
      exchanges: this.exchanges,
      uptime: this.time,
    };
  }
}
