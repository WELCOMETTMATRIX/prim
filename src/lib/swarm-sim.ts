import { dockPoint, pointAlong, spiderRoute, type Point, type WorldLayout } from "./world-layout";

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

export const enum SpiderState { Idle = 0, Outbound = 1, Collecting = 2, Returning = 3, Unloading = 4, Patrolling = 5 }
export type PacketKind = "market" | "news" | "network" | "results";
export type Packet = { zone: number; direction: 1 | -1; distance: number; payload: number; kind: PacketKind; tokens: number[] | null };
export type Reading = { token: number; price: number; change: number; delta: number; at: number };
export type BaseState = { queued: number; delivered: number; failed: number; outbox: number; received: number; readings: Reading[]; uplinkTimer: number; lastOrderAt: number };
export type CoreState = { sent: number; processed: number; failed: number; packetsOut: number; packetsIn: number; headlines: number; nodeReports: number };

const ROUTE_POINTS = 10;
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
 */
export function allocateSpiders(layout: WorldLayout, budget: number, minimum = 50, maximum = 512): number[] {
  if (!Number.isSafeInteger(budget) || budget < 0) throw new RangeError("Spider budget must be a non-negative integer");
  const cap = Math.max(0, Math.floor(maximum));
  const floor = Math.max(0, Math.min(cap, Math.floor(minimum)));
  const zones = layout.zones;
  if (budget > zones.length * cap) throw new RangeError(`Spider budget ${budget} exceeds the ${zones.length * cap} worker sector capacity`);
  const out = zones.map(() => 0);
  let remaining = budget;
  // The total budget outranks the preferred minimum when there are too many zones.
  for (let round = 0; round < floor && remaining; round++) {
    for (let i = 0; i < out.length && remaining; i++) { out[i] = out[i]! + 1; remaining--; }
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
    const order = shares.map(({ i, share }) => ({ i, rest: share - Math.floor(share) })).sort((a, b) => b.rest - a.rest || a.i - b.i);
    for (const { i } of order) {
      if (!remaining) break;
      if (out[i]! < cap) { out[i] = out[i]! + 1; remaining--; }
    }
    if (remaining === before) break;
  }
  return out;
}

export class SwarmSim {
  readonly layout: WorldLayout;
  readonly count: number;
  readonly x: Float32Array; readonly z: Float32Array; readonly heading: Float32Array;
  /** Distance walked: drives the leg cycle. */
  readonly gait: Float32Array;
  /** 0 standing .. 1 walking, eased. */
  readonly moving: Float32Array;
  /** 0 empty .. 1 carrying a sample, eased. */
  readonly carry: Float32Array;
  readonly state: Uint8Array; readonly zone: Uint8Array; readonly target: Int32Array;
  private readonly speed: Float32Array; private readonly lateral: Float32Array; private readonly timer: Float32Array;
  private readonly route: Float32Array; private readonly routeLength: Uint8Array; private readonly routeIndex: Uint8Array;
  private readonly patrolIndex: Uint8Array;
  private readonly carried: Float64Array;
  private readonly carriedChange: Float32Array;
  readonly peerLinks: { from: number; to: number; token: number; price: number; change: number; at: number }[] = [];
  readonly peerReadings: (Reading | undefined)[];
  private peerTimer = 0;
  exchanges = 0;
  /** Each spider's own parking bay beside its base. */
  private readonly dockX: Float32Array; private readonly dockZ: Float32Array;
  readonly bases: BaseState[];
  readonly core: CoreState = { sent: 0, processed: 0, failed: 0, packetsOut: 0, packetsIn: 0, headlines: 0, nodeReports: 0 };
  readonly packets: Packet[] = [];
  /** Chips sampled since the renderer last drained this list. */
  readonly sampled: number[] = [];
  time = 0;
  private readonly price: Float64Array; private readonly change: Float32Array; private readonly lastSample: Float64Array;
  private readonly pending: Uint8Array; private readonly lastVisit: Float32Array;
  private readonly queues: number[][];
  private readonly random: () => number;
  private readonly peerBuckets = new Map<number, number[]>();
  private readonly activePeerBuckets: number[] = [];
  private readonly peerBucketStride: number;

  constructor(layout: WorldLayout, perZone: readonly number[], seed = 7) {
    this.layout = layout;
    this.random = mulberry(seed);
    this.count = layout.zones.reduce((sum, _zone, i) => sum + (perZone[i] ?? 0), 0);
    const n = this.count;
    this.x = new Float32Array(n); this.z = new Float32Array(n); this.heading = new Float32Array(n);
    this.gait = new Float32Array(n); this.moving = new Float32Array(n); this.carry = new Float32Array(n);
    this.state = new Uint8Array(n); this.zone = new Uint8Array(n); this.target = new Int32Array(n).fill(-1);
    this.speed = new Float32Array(n); this.lateral = new Float32Array(n); this.timer = new Float32Array(n);
    this.route = new Float32Array(n * ROUTE_POINTS * 2); this.routeLength = new Uint8Array(n); this.routeIndex = new Uint8Array(n);
    this.patrolIndex = new Uint8Array(n);
    this.carried = new Float64Array(n);
    this.carriedChange = new Float32Array(n);
    this.peerReadings = Array.from({ length: n });
    this.dockX = new Float32Array(n); this.dockZ = new Float32Array(n);
    this.price = new Float64Array(layout.total).fill(NaN); this.change = new Float32Array(layout.total).fill(NaN);
    this.lastSample = new Float64Array(layout.total).fill(NaN);
    this.pending = new Uint8Array(layout.total); this.lastVisit = new Float32Array(layout.total).fill(-1);
    this.queues = layout.zones.map(() => []);
    this.peerBucketStride = Math.ceil(layout.width / 1.8) + 4;
    this.bases = layout.zones.map(() => ({ queued: 0, delivered: 0, failed: 0, outbox: 0, received: 0, readings: [], uplinkTimer: 0, lastOrderAt: -1 }));
    let s = 0;
    layout.zones.forEach((zone, zi) => {
      for (let k = 0; k < (perZone[zi] ?? 0); k++, s++) {
        this.zone[s] = zi;
        const home = dockPoint(zone, k);
        this.x[s] = this.dockX[s] = home[0]; this.z[s] = this.dockZ[s] = home[1];
        this.heading[s] = this.dockHeading(s);
        this.speed[s] = SPIDER_SPEED * (0.8 + this.random() * 0.45);
        this.lateral[s] = 0.25 + this.random() * 0.75;
        this.timer[s] = this.random() * 3;
      }
    });
  }

  /** Parked spiders face the corridor, ready to leave. */
  private dockHeading(s: number) {
    return this.dockX[s]! < this.layout.zones[this.zone[s]!]!.corridorX ? Math.PI / 2 : -Math.PI / 2;
  }

  /** New quotes reach the core; one work-order packet per zone leaves on its cable. */
  ingestMarket(prices: ArrayLike<number>, changes: ArrayLike<number>) {
    const orders: number[][] = this.layout.zones.map(() => []);
    for (let i = 0; i < this.layout.total; i++) {
      const next = prices[i] ?? NaN;
      const moved = !(next === this.price[i]);
      this.price[i] = next; this.change[i] = changes[i] ?? NaN;
      if (Number.isFinite(next) && (moved || !Number.isFinite(this.lastSample[i]!))) orders[this.layout.zoneOf[i] ?? 0]!.push(i);
    }
    orders.forEach((tokens, zone) => { if (tokens.length) this.send({ zone, direction: 1, distance: 0, payload: tokens.length, kind: "market", tokens }); });
  }
  /** A headline about one zone's token, or market-wide when `zone` is -1. */
  ingestNews(zone: number) {
    this.core.headlines++;
    const zones = zone >= 0 ? [zone] : this.layout.zones.map((z) => z.index);
    for (const z of zones) this.send({ zone: z, direction: 1, distance: 0, payload: 1, kind: "news", tokens: null });
  }
  /** A fresh block-height report from the node pool. */
  ingestNetwork(nodesOnline: number) {
    this.core.nodeReports++;
    for (const zone of this.layout.zones) this.send({ zone: zone.index, direction: 1, distance: 0, payload: nodesOnline, kind: "network", tokens: null });
  }
  private send(packet: Packet) {
    if (!this.layout.cables[packet.zone]) return;
    this.packets.push(packet);
    if (packet.direction === 1) { this.core.packetsOut++; this.core.sent += packet.payload; }
  }

  step(deltaSeconds: number, paused = false) {
    if (paused) return;
    const dt = Math.max(0, Math.min(deltaSeconds, 0.05));
    if (!dt) return;
    this.time += dt;
    this.stepPackets(dt);
    this.stepBases(dt);
    for (let s = 0; s < this.count; s++) this.stepSpider(s, dt);
    this.stepPeers(dt);
  }

  private stepPackets(dt: number) {
    for (let i = this.packets.length - 1; i >= 0; i--) {
      const packet = this.packets[i]!;
      const cable = this.layout.cables[packet.zone]!;
      packet.distance += PACKET_SPEED * dt;
      if (packet.distance < cable.length) continue;
      this.packets.splice(i, 1);
      if (packet.direction === -1) { this.core.packetsIn++; this.core.processed += packet.payload; continue; }
      const base = this.bases[packet.zone]!;
      base.received++;
      base.lastOrderAt = this.time;
      if (!packet.tokens) continue;
      const queue = this.queues[packet.zone]!;
      for (const token of packet.tokens) if (!this.pending[token]) { this.pending[token] = 1; queue.push(token); }
      // Longest-unvisited chips first.
      queue.sort((a, b) => this.lastVisit[a]! - this.lastVisit[b]!);
      base.queued = queue.length;
    }
  }

  private stepBases(dt: number) {
    this.bases.forEach((base, zone) => {
      base.uplinkTimer += dt;
      if (base.uplinkTimer < UPLINK_INTERVAL || !base.outbox) return;
      base.uplinkTimer = 0;
      this.send({ zone, direction: -1, distance: 0, payload: base.outbox, kind: "results", tokens: null });
      base.outbox = 0;
    });
  }

  private setRoute(s: number, points: readonly Point[]) {
    const offset = s * ROUTE_POINTS * 2;
    const length = Math.min(points.length, ROUTE_POINTS);
    for (let i = 0; i < length; i++) { this.route[offset + i * 2] = points[i]![0]; this.route[offset + i * 2 + 1] = points[i]![1]; }
    this.routeLength[s] = length; this.routeIndex[s] = 1;
  }

  private setPatrolRoute(s: number, zoneIndex: number) {
    const zone = this.layout.zones[zoneIndex]!;
    const corners: Point[] = [
      [zone.corridorX - 1.7, zone.side * 11],
      [zone.corridorX + 1.7, zone.side * 11],
      [zone.corridorX + 1.7, zone.side * 21],
      [zone.corridorX - 1.7, zone.side * 21],
    ];
    const start = this.patrolIndex[s]! % corners.length;
    const points: Point[] = [[this.x[s]!, this.z[s]!]];
    for (let offset = 1; offset <= corners.length; offset++) points.push(corners[(start + offset) % corners.length]!);
    this.setRoute(s, points);
  }

  /**
   * Stalest pending chip in any sector, so an idle spider in one sector can collect for another.
   * The spider's own sector wins ties, then the closest sector; every sector's queue is sorted
   * longest-unvisited first, so its head is that sector's stalest chip.
   */
  private nextWork(spiderZone: number, x: number, z: number): number {
    let chosen = -1;
    let bestAge = Infinity;
    let bestCost = Infinity;
    for (let zi = 0; zi < this.queues.length; zi++) {
      const queue = this.queues[zi]!;
      if (!queue.length) continue;
      const age = this.lastVisit[queue[0]!]!;
      if (age > bestAge) continue;
      const zone = this.layout.zones[zi]!;
      const cost = zi === spiderZone ? -1 : Math.abs(zone.base[0] - x) + Math.abs(zone.base[1] - z);
      if (age < bestAge) { chosen = zi; bestAge = age; bestCost = cost; }
      else if (cost < bestCost) { chosen = zi; bestCost = cost; }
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
    this.setRoute(s, spiderRoute(this.layout, token, [this.x[s]!, this.z[s]!], this.lateral[s]!, spiderZone));
    this.state[s] = SpiderState.Outbound;
    return true;
  }

  /** Walk along the current route. Returns true on arrival. */
  private walk(s: number, dt: number, speed: number): boolean {
    const offset = s * ROUTE_POINTS * 2;
    let budget = speed * dt;
    while (budget > 0 && this.routeIndex[s]! < this.routeLength[s]!) {
      const i = this.routeIndex[s]!;
      const tx = this.route[offset + i * 2]!, tz = this.route[offset + i * 2 + 1]!;
      const dx = tx - this.x[s]!, dz = tz - this.z[s]!;
      const distance = Math.hypot(dx, dz);
      if (distance > 1e-4) this.turn(s, Math.atan2(dx, dz), dt);
      if (distance <= budget) { this.x[s] = tx; this.z[s] = tz; this.gait[s]! += distance; budget -= distance; this.routeIndex[s] = i + 1; }
      else { this.x[s]! += (dx / distance) * budget; this.z[s]! += (dz / distance) * budget; this.gait[s]! += budget; budget = 0; }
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
          this.patrolIndex[s] = (this.patrolIndex[s]! + 1) % 4;
          this.setPatrolRoute(s, zoneIndex);
        }
        break;
      case SpiderState.Outbound:
        walking = true;
        if (this.walk(s, dt, this.speed[s]!)) { this.state[s] = SpiderState.Collecting; this.timer[s] = COLLECT_SECONDS; }
        break;
      case SpiderState.Collecting: {
        const token = this.target[s]!;
        const tokenZone = this.layout.zones[this.layout.zoneOf[token] ?? 0]!;
        this.turn(s, tokenZone.side > 0 ? 0 : Math.PI, dt);
        if ((this.timer[s]! -= dt) > 0) break;
        this.carried[s] = this.price[token]!;
        this.carriedChange[s] = this.change[token]!;
        const back = spiderRoute(this.layout, token, [this.dockX[s]!, this.dockZ[s]!], -this.lateral[s]!, zoneIndex).reverse();
        this.setRoute(s, back);
        // Start from where the spider stands, not from the mirrored port.
        this.route[s * ROUTE_POINTS * 2] = this.x[s]!; this.route[s * ROUTE_POINTS * 2 + 1] = this.z[s]!;
        this.routeIndex[s] = 1;
        this.state[s] = SpiderState.Returning;
        break;
      }
      case SpiderState.Returning:
        walking = true;
        if (this.walk(s, dt, this.speed[s]!)) { this.state[s] = SpiderState.Unloading; this.timer[s] = UNLOAD_SECONDS; }
        break;
      case SpiderState.Unloading: {
        if ((this.timer[s]! -= dt) > 0) break;
        const token = this.target[s]!;
        const price = this.carried[s]!;
        if (Number.isFinite(price)) {
          const previous = this.lastSample[token]!;
          base.readings.unshift({ token, price, change: this.carriedChange[s]!, delta: Number.isFinite(previous) && previous > 0 ? (price / previous - 1) * 100 : 0, at: this.time });
          if (base.readings.length > 6) base.readings.length = 6;
          this.lastSample[token] = price; this.lastVisit[token] = this.time; this.sampled.push(token);
          base.delivered++; base.outbox++;
        } else {
          base.failed++; this.core.failed++;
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
        this.target[s] = -1; this.routeLength[s] = 0; this.routeIndex[s] = 0; this.timer[s] = this.random();
        this.state[s] = SpiderState.Idle;
        break;
      }
    }
    this.ease(this.moving, s, walking ? 1 : 0, dt);
    this.ease(this.carry, s, this.state[s] === SpiderState.Returning || this.state[s] === SpiderState.Unloading ? 1 : 0, dt);
  }

  /** Local telemetry exchanges: bounded, same-zone, actual samples only. No duplicate deliveries. */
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
      if (!bucket) { bucket = []; this.peerBuckets.set(key, bucket); this.activePeerBuckets.push(key); }
      else if (!bucket.length) this.activePeerBuckets.push(key);
      bucket.push(spider);
    }
    for (let from = 0; from < this.count; from++) {
      if (this.state[from] !== SpiderState.Returning || !Number.isFinite(this.carried[from]!)) continue;
      const token = this.target[from]!;
      const cellX = Math.floor(this.x[from]! / 1.8);
      const cellZ = Math.floor(this.z[from]! / 1.8);
      let exchanged = false;
      for (let dx = -1; dx <= 1 && !exchanged; dx++) for (let dz = -1; dz <= 1 && !exchanged; dz++) {
        const bucket = this.peerBuckets.get(cellX + dx + (cellZ + dz) * this.peerBucketStride);
        if (!bucket) continue;
        for (const to of bucket) {
          if (from === to || this.zone[from] !== this.zone[to]) continue;
          if (Math.hypot(this.x[from]! - this.x[to]!, this.z[from]! - this.z[to]!) > 1.8) continue;
          const known = this.peerReadings[to];
          if (known?.token === token && known.price === this.carried[from] && this.time - known.at < 10) continue;
          const reading = { token, price: this.carried[from]!, change: this.carriedChange[from]!, delta: 0, at: this.time };
          this.peerReadings[to] = reading;
          if (this.peerLinks.length < this.count) this.peerLinks.push({ from, to, ...reading });
          this.exchanges++;
          exchanged = true;
          break;
        }
      }
    }
  }

  /** World position of a packet on its cable. */
  packetPosition(packet: Packet, out: Point = [0, 0]): Point {
    const cable = this.layout.cables[packet.zone]!;
    return pointAlong(cable.points, packet.direction === 1 ? packet.distance : cable.length - packet.distance, out);
  }
  totals() {
    let queued = 0, delivered = 0, failed = 0, coveredSectors = 0, idle = 0, patrolling = 0, collecting = 0, returning = 0, unloading = 0, outbound = 0;
    for (const base of this.bases) {
      queued += base.queued; delivered += base.delivered; failed += base.failed;
      if (base.delivered > 0) coveredSectors++;
    }
    for (let s = 0; s < this.count; s++) {
      switch (this.state[s]) {
        case SpiderState.Idle: idle++; break;
        case SpiderState.Patrolling: patrolling++; break;
        case SpiderState.Outbound: outbound++; break;
        case SpiderState.Collecting: collecting++; break;
        case SpiderState.Returning: returning++; break;
        case SpiderState.Unloading: unloading++; break;
      }
    }
    const active = outbound + collecting + returning + unloading;
    return { spiders: this.count, busy: active, active, idle, patrolling, outbound, collecting, returning, unloading, queued, pendingAssignments: queued, delivered, failed, coveredSectors, sectors: this.bases.length, processed: this.core.processed, inFlight: this.packets.length, exchanges: this.exchanges, uptime: this.time };
  }
}
