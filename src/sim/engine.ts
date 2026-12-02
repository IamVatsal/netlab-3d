import {
  ActivePacket,
  AlgorithmComparisonRow,
  LinkRuntimeTelemetry,
  NetworkLink,
  NetworkNode,
  NodeRuntimeTelemetry,
  PacketHeader,
  PacketKind,
  PacketLogEntry,
  PacketOutcome,
  ProtocolType,
  QueueAlgorithm,
  RoutingAlgorithm,
  RoutingTableEntry,
  SimulationStats,
  TcpSessionState,
} from './types';

function dist2D(a: NetworkNode, b: NetworkNode): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dz * dz);
}

export interface LinkEdge {
  link: NetworkLink;
  neighborId: string;
  effectiveLatencyMs: number;
  effectiveNoisePct: number;
  directionAllowed: boolean;
}

export function getEffectiveLinkMetrics(
  link: NetworkLink,
  fromNode: NetworkNode,
  toNode: NetworkNode,
  globalNoisePct: number
): { latencyMs: number; noisePct: number; allowed: boolean } {
  const d = dist2D(fromNode, toNode);
  const wirelessPenalty =
    link.medium === 'WIRELESS' ? Math.max(0, (d - 4.5) * 2.4) : 0;
  const wirelessNoise =
    link.medium === 'WIRELESS' ? Math.max(0, (d - 5.5) * 1.8) : 0;

  const allowed =
    link.transferMode !== 'SIMPLEX' || link.sourceId === fromNode.id;

  const baseNoise =
    link.noiseOverridePct !== undefined ? link.noiseOverridePct : globalNoisePct;

  return {
    latencyMs: Math.round((link.latencyMs + wirelessPenalty) * 10) / 10,
    noisePct: Math.min(98, Math.max(0, baseNoise + wirelessNoise)),
    allowed,
  };
}

export function computeShortestPath(
  nodes: NetworkNode[],
  links: NetworkLink[],
  srcId: string,
  dstId: string,
  algorithm: RoutingAlgorithm,
  globalNoisePct: number
): { path: string[]; costMs: number } | null {
  if (srcId === dstId) return { path: [srcId], costMs: 0 };
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const srcNode = nodeMap.get(srcId);
  const dstNode = nodeMap.get(dstId);
  if (!srcNode || !dstNode || srcNode.failed || dstNode.failed) return null;

  const dist = new Map<string, number>();
  const prev = new Map<string, string | null>();
  const unvisited = new Set<string>();

  for (const n of nodes) {
    if (!n.failed) {
      dist.set(n.id, Infinity);
      prev.set(n.id, null);
      unvisited.add(n.id);
    }
  }
  dist.set(srcId, 0);

  while (unvisited.size > 0) {
    let u: string | null = null;
    let best = Infinity;
    for (const id of unvisited) {
      const d = dist.get(id) ?? Infinity;
      if (d < best) {
        best = d;
        u = id;
      }
    }
    if (u === null || best === Infinity) break;
    if (u === dstId) break;
    unvisited.delete(u);

    const uNode = nodeMap.get(u)!;
    for (const link of links) {
      if (link.failed) continue;
      let vId: string | null = null;
      if (link.sourceId === u) vId = link.targetId;
      else if (link.targetId === u) vId = link.sourceId;
      if (!vId || !unvisited.has(vId)) continue;

      const vNode = nodeMap.get(vId);
      if (!vNode || vNode.failed) continue;

      const metrics = getEffectiveLinkMetrics(link, uNode, vNode, globalNoisePct);
      if (!metrics.allowed) continue;

      // DSDV/AODV/DSR prioritize hop count slightly more; Dijkstra weights latency + inverse bandwidth
      let edgeWeight = metrics.latencyMs + 100 / Math.max(10, link.bandwidthMbps);
      if (algorithm === 'AODV' || algorithm === 'DSR') {
        edgeWeight = 10 + metrics.latencyMs * 0.25;
      } else if (algorithm === 'DSDV') {
        edgeWeight = 8 + metrics.latencyMs * 0.4;
      }

      const alt = best + edgeWeight;
      if (alt < (dist.get(vId) ?? Infinity)) {
        dist.set(vId, alt);
        prev.set(vId, u);
      }
    }
  }

  if ((dist.get(dstId) ?? Infinity) === Infinity) return null;

  const path: string[] = [];
  let curr: string | null = dstId;
  while (curr) {
    path.unshift(curr);
    curr = prev.get(curr) ?? null;
  }
  if (path[0] !== srcId) return null;

  return {
    path,
    costMs: Math.round((dist.get(dstId) ?? 0) * 10) / 10,
  };
}

export function computeRoutingTableForNode(
  nodeId: string,
  nodes: NetworkNode[],
  links: NetworkLink[],
  algorithm: RoutingAlgorithm,
  globalNoisePct: number,
  seqEpoch: number
): RoutingTableEntry[] {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const entries: RoutingTableEntry[] = [];
  for (const target of nodes) {
    if (target.id === nodeId) continue;
    const res = computeShortestPath(
      nodes,
      links,
      nodeId,
      target.id,
      algorithm,
      globalNoisePct
    );
    if (res && res.path.length >= 2) {
      const nextHopId = res.path[1];
      const nextHop = nodeMap.get(nextHopId);
      entries.push({
        destinationId: target.id,
        destinationIp: target.ip,
        nextHopId,
        nextHopLabel: nextHop?.label ?? nextHopId,
        costMs: res.costMs,
        hopCount: res.path.length - 1,
        seqNum: seqEpoch * 2 + (res.path.length - 1),
        protocol: algorithm,
      });
    }
  }
  return entries;
}

export class NetworkSimulationEngine {
  public activePackets: ActivePacket[] = [];
  public packetLogs: PacketLogEntry[] = [];
  public tcpSessions = new Map<string, TcpSessionState>();
  public linkTelemetry = new Map<string, LinkRuntimeTelemetry>();
  public nodeTelemetry = new Map<string, NodeRuntimeTelemetry>();
  public aodvRouteCache = new Map<string, { path: string[]; expiresAtMs: number }>();

  public simTimeMs = 0;
  public seqEpoch = 1;
  private packetCounter = 1;
  private backgroundEmitTimerMs = 0;
  private mobilityTimerMs = 0;
  private totalBytesDelivered = 0;
  private totalLatencySampleSum = 0;
  private totalLatencySamples = 0;

  public stats: SimulationStats = {
    packetsSent: 0,
    packetsDelivered: 0,
    packetsDropped: 0,
    retransmissions: 0,
    collisions: 0,
    controlPackets: 0,
    successRatePct: 100,
    avgDelayMs: 0,
    throughputMbps: 0,
    healthyLinks: 0,
    totalLinks: 0,
  };

  public reset(): void {
    this.activePackets = [];
    this.packetLogs = [];
    this.tcpSessions.clear();
    this.linkTelemetry.clear();
    this.nodeTelemetry.clear();
    this.aodvRouteCache.clear();
    this.simTimeMs = 0;
    this.seqEpoch = 1;
    this.packetCounter = 1;
    this.backgroundEmitTimerMs = 0;
    this.totalBytesDelivered = 0;
    this.totalLatencySampleSum = 0;
    this.totalLatencySamples = 0;
    this.stats = {
      packetsSent: 0,
      packetsDelivered: 0,
      packetsDropped: 0,
      retransmissions: 0,
      collisions: 0,
      controlPackets: 0,
      successRatePct: 100,
      avgDelayMs: 0,
      throughputMbps: 0,
      healthyLinks: 0,
      totalLinks: 0,
    };
  }

  private ensureTelemetry(nodes: NetworkNode[], links: NetworkLink[]): void {
    for (const n of nodes) {
      if (!this.nodeTelemetry.has(n.id)) {
        this.nodeTelemetry.set(n.id, {
          nodeId: n.id,
          queueDepth: 0,
          maxQueueSize: n.maxQueueSize,
          avgQueueRed: 0,
          droppedCount: 0,
          forwardedCount: 0,
          flowQueues: {},
        });
      } else {
        const nt = this.nodeTelemetry.get(n.id)!;
        nt.maxQueueSize = n.maxQueueSize;
      }
    }
    for (const l of links) {
      if (!this.linkTelemetry.has(l.id)) {
        this.linkTelemetry.set(l.id, {
          linkId: l.id,
          activePackets: 0,
          utilizationPct: 0,
          recentSuccesses: 0,
          recentFailures: 0,
          health: l.failed ? 'failed' : 'idle',
          collisionFlashMs: 0,
        });
      }
    }
  }

  private nextPacketId(): string {
    const id = `pkt-${String(this.packetCounter++).padStart(4, '0')}`;
    return id;
  }

  private findLinkBetween(
    links: NetworkLink[],
    a: string,
    b: string
  ): NetworkLink | undefined {
    return links.find(
      (l) =>
        !l.failed &&
        ((l.sourceId === a && l.targetId === b) ||
          (l.sourceId === b && l.targetId === a))
    );
  }

  public sendPacket(params: {
    nodes: NetworkNode[];
    links: NetworkLink[];
    srcNodeId: string;
    dstNodeId: string;
    protocol: ProtocolType;
    routingAlgorithm: RoutingAlgorithm;
    queueAlgorithm: QueueAlgorithm;
    globalNoisePct: number;
    kind?: PacketKind;
    seq?: number;
    ack?: number;
    flags?: string[];
    sizeBytes?: number;
    payloadSummary?: string;
    tcpSessionId?: string;
    isControl?: boolean;
  }): ActivePacket | null {
    const {
      nodes,
      links,
      srcNodeId,
      dstNodeId,
      protocol,
      routingAlgorithm,
      queueAlgorithm,
      globalNoisePct,
    } = params;

    this.ensureTelemetry(nodes, links);
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const src = nodeMap.get(srcNodeId);
    const dst = nodeMap.get(dstNodeId);
    if (!src || !dst || src.failed || dst.failed) return null;

    // For AODV/DSR reactive route discovery
    const cacheKey = `${srcNodeId}->${dstNodeId}:${routingAlgorithm}`;
    if (
      !params.isControl &&
      (routingAlgorithm === 'AODV' || routingAlgorithm === 'DSR')
    ) {
      const cached = this.aodvRouteCache.get(cacheKey);
      const cacheStillValid =
        cached &&
        cached.expiresAtMs > this.simTimeMs &&
        cached.path.every((nid) => !nodeMap.get(nid)?.failed) &&
        cached.path.slice(0, -1).every((nid, idx) =>
          Boolean(this.findLinkBetween(links, nid, cached.path[idx + 1]))
        );

      if (!cacheStillValid) {
        const discovered = computeShortestPath(
          nodes,
          links,
          srcNodeId,
          dstNodeId,
          routingAlgorithm,
          globalNoisePct
        );
        if (discovered) {
          this.aodvRouteCache.set(cacheKey, {
            path: discovered.path,
            expiresAtMs: this.simTimeMs + 12000,
          });
          // Spawn reactive RREQ control packet visually
          this.spawnControlWave(
            nodes,
            links,
            src,
            dst,
            discovered.path,
            routingAlgorithm === 'AODV' ? 'AODV_RREQ' : 'DSR_RREQ',
            routingAlgorithm,
            queueAlgorithm,
            globalNoisePct
          );
        }
      }
    }

    const route = computeShortestPath(
      nodes,
      links,
      srcNodeId,
      dstNodeId,
      routingAlgorithm,
      globalNoisePct
    );

    if (!route || route.path.length < 2) {
      const failedHeader: PacketHeader = {
        packetId: this.nextPacketId(),
        kind: params.kind ?? (protocol === 'TCP' ? 'TCP_DATA' : 'UDP_DATA'),
        protocol: params.isControl ? 'CTRL' : protocol,
        routingAlgorithm,
        queueAlgorithm,
        srcNodeId,
        dstNodeId,
        srcIp: src.ip,
        dstIp: dst.ip,
        srcMac: src.mac,
        dstMac: dst.mac,
        srcPort: 51420,
        dstPort: protocol === 'TCP' ? 443 : 5353,
        seq: params.seq ?? 1001,
        ack: params.ack ?? 0,
        ttl: 64,
        windowSize: 65535,
        flags: params.flags ?? (protocol === 'TCP' ? ['PSH', 'ACK'] : ['DGRAM']),
        sizeBytes: params.sizeBytes ?? 1400,
        payloadSummary: params.payloadSummary ?? 'Application frame',
        createdAtMs: this.simTimeMs,
      };
      this.stats.packetsSent += 1;
      this.stats.packetsDropped += 1;
      this.pushLog({
        id: failedHeader.packetId,
        timestampMs: this.simTimeMs,
        header: failedHeader,
        pathLabels: [src.label, '?', dst.label],
        outcome: 'DROPPED_NO_ROUTE',
        totalDelayMs: 0,
        queuingDelayMs: 0,
        note: `No reachable path from ${src.label} to ${dst.label} (${routingAlgorithm})`,
      });
      this.recomputeSummaryStats(links);
      return null;
    }

    const firstLink = this.findLinkBetween(links, route.path[0], route.path[1]);
    if (!firstLink) return null;

    const nextHopNode = nodeMap.get(route.path[1])!;
    const linkMetrics = getEffectiveLinkMetrics(
      firstLink,
      src,
      nextHopNode,
      globalNoisePct
    );

    const sizeBytes = params.sizeBytes ?? (params.isControl ? 96 : 1400);
    const transmissionDelayMs =
      ((sizeBytes * 8) / (firstLink.bandwidthMbps * 1000)) * 1000;
    const hopDurationMs = Math.max(
      180,
      Math.min(1800, linkMetrics.latencyMs * 28 + transmissionDelayMs * 16)
    );

    const header: PacketHeader = {
      packetId: this.nextPacketId(),
      kind: params.kind ?? (protocol === 'TCP' ? 'TCP_DATA' : 'UDP_DATA'),
      protocol: params.isControl ? 'CTRL' : protocol,
      routingAlgorithm,
      queueAlgorithm,
      srcNodeId,
      dstNodeId,
      srcIp: src.ip,
      dstIp: dst.ip,
      srcMac: src.mac,
      dstMac: nextHopNode.mac,
      srcPort: 51000 + (this.packetCounter % 900),
      dstPort: protocol === 'TCP' ? 443 : 5060,
      seq: params.seq ?? 1000 + this.packetCounter * 128,
      ack: params.ack ?? 0,
      ttl: 64,
      windowSize: 64240,
      flags:
        params.flags ??
        (protocol === 'TCP' ? ['PSH', 'ACK'] : ['UDP']),
      sizeBytes,
      sourceRoute:
        routingAlgorithm === 'DSR'
          ? route.path.map((id) => nodeMap.get(id)?.ip ?? id)
          : undefined,
      payloadSummary:
        params.payloadSummary ??
        (protocol === 'TCP' ? 'TLS Application Data' : 'Real-Time Media Datagram'),
      createdAtMs: this.simTimeMs,
    };

    const pkt: ActivePacket = {
      id: header.packetId,
      header,
      path: route.path,
      hopIndex: 0,
      currentLinkId: firstLink.id,
      progress: 0,
      hopDurationMs,
      elapsedOnHopMs: 0,
      totalDelayMs: 0,
      queuingDelayMs: 0,
      transmissionDelayMs,
      propagationDelayMs: linkMetrics.latencyMs,
      outcome: 'IN_FLIGHT',
      tcpSessionId: params.tcpSessionId,
      isControl: params.isControl,
    };

    this.activePackets.push(pkt);
    if (params.isControl) {
      this.stats.controlPackets += 1;
    } else {
      this.stats.packetsSent += 1;
    }

    return pkt;
  }

  private spawnControlWave(
    nodes: NetworkNode[],
    links: NetworkLink[],
    src: NetworkNode,
    dst: NetworkNode,
    path: string[],
    kind: PacketKind,
    routingAlgorithm: RoutingAlgorithm,
    queueAlgorithm: QueueAlgorithm,
    globalNoisePct: number
  ): void {
    if (path.length < 2) return;
    const firstLink = this.findLinkBetween(links, path[0], path[1]);
    if (!firstLink) return;
    const nextNode = nodes.find((n) => n.id === path[1]);
    if (!nextNode) return;
    const metrics = getEffectiveLinkMetrics(firstLink, src, nextNode, globalNoisePct);

    const header: PacketHeader = {
      packetId: this.nextPacketId(),
      kind,
      protocol: 'CTRL',
      routingAlgorithm,
      queueAlgorithm,
      srcNodeId: src.id,
      dstNodeId: dst.id,
      srcIp: src.ip,
      dstIp: dst.ip,
      srcMac: src.mac,
      dstMac: 'FF:FF:FF:FF:FF:FF',
      srcPort: 654,
      dstPort: 654,
      seq: this.seqEpoch++,
      ack: 0,
      ttl: 16,
      windowSize: 0,
      flags: [kind],
      sizeBytes: 64,
      sourceRoute: routingAlgorithm === 'DSR' ? [src.ip] : undefined,
      payloadSummary: `${routingAlgorithm} route discovery to ${dst.ip}`,
      createdAtMs: this.simTimeMs,
    };

    this.activePackets.push({
      id: header.packetId,
      header,
      path,
      hopIndex: 0,
      currentLinkId: firstLink.id,
      progress: 0,
      hopDurationMs: Math.max(150, metrics.latencyMs * 18),
      elapsedOnHopMs: 0,
      totalDelayMs: 0,
      queuingDelayMs: 0,
      transmissionDelayMs: 0.2,
      propagationDelayMs: metrics.latencyMs,
      outcome: 'IN_FLIGHT',
      isControl: true,
    });
    this.stats.controlPackets += 1;
  }

  public startTcpHandshake(params: {
    nodes: NetworkNode[];
    links: NetworkLink[];
    srcNodeId: string;
    dstNodeId: string;
    routingAlgorithm: RoutingAlgorithm;
    queueAlgorithm: QueueAlgorithm;
    globalNoisePct: number;
  }): string | null {
    const sessionId = `tcp-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 6)}`;
    this.tcpSessions.set(sessionId, {
      id: sessionId,
      srcNodeId: params.srcNodeId,
      dstNodeId: params.dstNodeId,
      phase: 'SYN_SENT',
      seq: 1000,
      ack: 0,
      cwnd: 2,
      ssthresh: 8,
      rtoMs: 1200,
      pendingPackets: 3,
      retransmissions: 0,
      lastActivityMs: this.simTimeMs,
    });

    const pkt = this.sendPacket({
      ...params,
      protocol: 'TCP',
      kind: 'TCP_SYN',
      seq: 1000,
      ack: 0,
      flags: ['SYN'],
      sizeBytes: 64,
      payloadSummary: 'TCP 3-Way Handshake: SYN',
      tcpSessionId: sessionId,
    });

    return pkt ? sessionId : null;
  }

  public step(
    dtMs: number,
    state: {
      nodes: NetworkNode[];
      links: NetworkLink[];
      protocol: ProtocolType;
      routingAlgorithm: RoutingAlgorithm;
      queueAlgorithm: QueueAlgorithm;
      globalNoisePct: number;
      emitContinuousTraffic: boolean;
      onMobileMove?: (updates: { id: string; x: number; z: number }[]) => void;
    }
  ): void {
    const clampedDt = Math.min(dtMs, 80);
    this.simTimeMs += clampedDt;
    this.ensureTelemetry(state.nodes, state.links);

    const nodeMap = new Map(state.nodes.map((n) => [n.id, n]));
    const linkMap = new Map(state.links.map((l) => [l.id, l]));

    // Decay link collision flashes and reset active packet counters
    for (const lt of this.linkTelemetry.values()) {
      lt.activePackets = 0;
      lt.collisionFlashMs = Math.max(0, lt.collisionFlashMs - clampedDt);
    }

    // Mobile node gentle roaming if enabled
    this.mobilityTimerMs += clampedDt;
    if (state.onMobileMove && this.mobilityTimerMs >= 50) {
      const mdt = this.mobilityTimerMs / 1000;
      this.mobilityTimerMs = 0;
      const moved: { id: string; x: number; z: number }[] = [];
      for (const n of state.nodes) {
        if (n.mobile && !n.failed) {
          let vx = n.mobileVx ?? 0.35;
          let vz = n.mobileVz ?? 0.25;
          let nx = n.x + vx * mdt;
          let nz = n.z + vz * mdt;
          if (nx > 8.5 || nx < -8.5) {
            vx = -vx;
            n.mobileVx = vx;
            nx = Math.max(-8.5, Math.min(8.5, nx));
          }
          if (nz > 7.5 || nz < -7.5) {
            vz = -vz;
            n.mobileVz = vz;
            nz = Math.max(-7.5, Math.min(7.5, nz));
          }
          moved.push({ id: n.id, x: nx, z: nz });
        }
      }
      if (moved.length > 0) state.onMobileMove(moved);
    }

    // Continuous background packet flow across random healthy endpoint pairs
    if (state.emitContinuousTraffic && state.nodes.length >= 2) {
      this.backgroundEmitTimerMs += clampedDt;
      if (this.backgroundEmitTimerMs >= 680) {
        this.backgroundEmitTimerMs = 0;
        const alive = state.nodes.filter((n) => !n.failed);
        if (alive.length >= 2) {
          const endpoints = alive.filter(
            (n) =>
              n.type === 'server' ||
              n.type === 'laptop' ||
              n.type === 'phone' ||
              n.type === 'desktop' ||
              n.type === 'printer' ||
              n.type === 'internet'
          );
          const pool = endpoints.length >= 2 ? endpoints : alive;
          const a = pool[Math.floor(Math.random() * pool.length)];
          let b = pool[Math.floor(Math.random() * pool.length)];
          if (b.id === a.id) {
            b = alive.find((x) => x.id !== a.id) ?? a;
          }
          if (a.id !== b.id) {
            this.sendPacket({
              nodes: state.nodes,
              links: state.links,
              srcNodeId: a.id,
              dstNodeId: b.id,
              protocol: state.protocol,
              routingAlgorithm: state.routingAlgorithm,
              queueAlgorithm: state.queueAlgorithm,
              globalNoisePct: state.globalNoisePct,
            });
          }
        }
      }
    }

    // Check half-duplex collisions on active packets
    const linkDirectionCounts = new Map<string, { fwd: number; rev: number }>();
    for (const p of this.activePackets) {
      const l = linkMap.get(p.currentLinkId);
      if (!l) continue;
      const u = p.path[p.hopIndex];
      const entry = linkDirectionCounts.get(l.id) ?? { fwd: 0, rev: 0 };
      if (u === l.sourceId) entry.fwd += 1;
      else entry.rev += 1;
      linkDirectionCounts.set(l.id, entry);
    }

    const nextActive: ActivePacket[] = [];

    for (const pkt of this.activePackets) {
      const link = linkMap.get(pkt.currentLinkId);
      const uId = pkt.path[pkt.hopIndex];
      const vId = pkt.path[pkt.hopIndex + 1];
      const uNode = nodeMap.get(uId);
      const vNode = nodeMap.get(vId);

      // Check sudden mid-flight node or link failure
      if (!link || link.failed || !uNode || !vNode || uNode.failed || vNode.failed) {
        const reason: PacketOutcome =
          !link || link.failed ? 'DROPPED_LINK_DOWN' : 'DROPPED_NODE_DOWN';
        this.handlePacketDrop(pkt, reason, state, `Mid-flight failure on hop ${uId} -> ${vId}`);
        if (link) {
          const lt = this.linkTelemetry.get(link.id);
          if (lt) {
            lt.recentFailures += 1;
            lt.health = 'failed';
          }
        }
        // Invalidate AODV cache & emit RERR if AODV
        this.aodvRouteCache.clear();
        continue;
      }

      // Simplex enforcement
      if (link.transferMode === 'SIMPLEX' && link.sourceId !== uId) {
        this.handlePacketDrop(
          pkt,
          'DROPPED_SIMPLEX',
          state,
          `Simplex link ${link.sourceId} -> ${link.targetId} blocks reverse packet`
        );
        continue;
      }

      // Half-duplex collision check
      if (link.transferMode === 'HALF_DUPLEX' && !pkt.isControl) {
        const counts = linkDirectionCounts.get(link.id);
        if (counts && counts.fwd > 0 && counts.rev > 0 && pkt.progress > 0.35 && pkt.progress < 0.65) {
          if (Math.random() < 0.25) {
            this.stats.collisions += 1;
            const lt = this.linkTelemetry.get(link.id);
            if (lt) {
              lt.collisionFlashMs = 450;
              lt.recentFailures += 1;
            }
            this.handlePacketDrop(
              pkt,
              'DROPPED_COLLISION',
              state,
              `Half-duplex CSMA/CD collision on ${uNode.label} <-> ${vNode.label}`
            );
            continue;
          }
        }
      }

      pkt.elapsedOnHopMs += clampedDt;
      pkt.progress = Math.min(1, pkt.elapsedOnHopMs / pkt.hopDurationMs);

      const lt = this.linkTelemetry.get(link.id);
      if (lt) {
        lt.activePackets += 1;
        lt.utilizationPct = Math.min(
          100,
          Math.round((lt.activePackets * 12 * 100) / Math.max(10, link.bandwidthMbps / 10))
        );
      }

      if (pkt.progress < 1) {
        nextActive.push(pkt);
        continue;
      }

      // Arrived at vNode! Check noise / bit error on this hop
      const metrics = getEffectiveLinkMetrics(
        link,
        uNode,
        vNode,
        state.globalNoisePct
      );
      if (!pkt.isControl && Math.random() * 100 < metrics.noisePct) {
        if (lt) lt.recentFailures += 1;
        this.handlePacketDrop(
          pkt,
          'DROPPED_NOISE',
          state,
          `Signal noise (${Math.round(metrics.noisePct)}%) corrupted frame on ${uNode.label} -> ${vNode.label}`
        );
        continue;
      }

      if (lt) lt.recentSuccesses += 1;
      pkt.totalDelayMs += pkt.propagationDelayMs + pkt.transmissionDelayMs;

      // Check if reached final destination
      if (pkt.hopIndex + 1 >= pkt.path.length - 1) {
        this.handlePacketDelivered(pkt, state);
        continue;
      }

      // Intermediate hop: simulate Queue Management (DropTail / RED / FQ)
      const activeHopNode = vNode;
      const nt = this.nodeTelemetry.get(activeHopNode.id)!;
      const effectiveQueueAlgo = activeHopNode.queueAlgorithm ?? state.queueAlgorithm;
      const flowKey = `${pkt.header.srcIp}:${pkt.header.dstIp}`;

      if (!pkt.isControl) {
        nt.queueDepth = Math.min(nt.maxQueueSize + 1, nt.queueDepth + 1);
        nt.avgQueueRed = 0.75 * nt.avgQueueRed + 0.25 * nt.queueDepth;
        nt.flowQueues[flowKey] = (nt.flowQueues[flowKey] ?? 0) + 1;

        if (effectiveQueueAlgo === 'DROPTAIL') {
          if (nt.queueDepth > nt.maxQueueSize) {
            nt.queueDepth = nt.maxQueueSize;
            nt.droppedCount += 1;
            this.handlePacketDrop(
              pkt,
              'DROPPED_QUEUE_TAIL',
              state,
              `DropTail buffer full (${nt.maxQueueSize} pkts) at ${activeHopNode.label}`
            );
            continue;
          }
        } else if (effectiveQueueAlgo === 'RED') {
          const minTh = nt.maxQueueSize * 0.45;
          const maxTh = nt.maxQueueSize * 0.85;
          if (nt.avgQueueRed >= maxTh || nt.queueDepth > nt.maxQueueSize) {
            nt.queueDepth = Math.max(0, nt.queueDepth - 1);
            nt.droppedCount += 1;
            this.handlePacketDrop(
              pkt,
              'DROPPED_QUEUE_RED',
              state,
              `RED hard threshold drop (avg=${nt.avgQueueRed.toFixed(1)}) at ${activeHopNode.label}`
            );
            continue;
          } else if (nt.avgQueueRed > minTh) {
            const dropProb =
              ((nt.avgQueueRed - minTh) / Math.max(0.1, maxTh - minTh)) * 0.35;
            if (Math.random() < dropProb) {
              nt.queueDepth = Math.max(0, nt.queueDepth - 1);
              nt.droppedCount += 1;
              this.handlePacketDrop(
                pkt,
                'DROPPED_QUEUE_RED',
                state,
                `RED early congestion drop (p=${Math.round(dropProb * 100)}%) at ${activeHopNode.label}`
              );
              continue;
            }
          }
        } else if (effectiveQueueAlgo === 'FQ') {
          const flowCount = nt.flowQueues[flowKey] ?? 1;
          const fairShare = Math.max(2, Math.floor(nt.maxQueueSize / Math.max(1, Object.keys(nt.flowQueues).length)));
          if (nt.queueDepth > nt.maxQueueSize && flowCount > fairShare) {
            nt.queueDepth = nt.maxQueueSize;
            nt.flowQueues[flowKey] = Math.max(0, flowCount - 1);
            nt.droppedCount += 1;
            this.handlePacketDrop(
              pkt,
              'DROPPED_QUEUE_TAIL',
              state,
              `FQ dropped heavy flow (${flowCount} > fair share ${fairShare}) at ${activeHopNode.label}`
            );
            continue;
          }
        }

        const qDelay = nt.queueDepth * 2.5;
        pkt.queuingDelayMs += qDelay;
        pkt.totalDelayMs += qDelay;
        nt.forwardedCount += 1;
        // Drain queue gradually
        setTimeout(() => {
          nt.queueDepth = Math.max(0, nt.queueDepth - 1);
          if (nt.flowQueues[flowKey]) {
            nt.flowQueues[flowKey] = Math.max(0, nt.flowQueues[flowKey] - 1);
          }
        }, 120);
      }

      // Advance to next hop!
      const nextNodeId = pkt.path[pkt.hopIndex + 2];
      const nextLink = this.findLinkBetween(state.links, vId, nextNodeId);
      const nextNode = nodeMap.get(nextNodeId);
      if (!nextLink || !nextNode || nextNode.failed) {
        this.handlePacketDrop(
          pkt,
          'DROPPED_LINK_DOWN',
          state,
          `Next hop link ${vNode.label} -> ${nextNode?.label ?? nextNodeId} unavailable`
        );
        continue;
      }

      const nextMetrics = getEffectiveLinkMetrics(
        nextLink,
        vNode,
        nextNode,
        state.globalNoisePct
      );
      const nextTxDelay =
        ((pkt.header.sizeBytes * 8) / (nextLink.bandwidthMbps * 1000)) * 1000;

      pkt.hopIndex += 1;
      pkt.currentLinkId = nextLink.id;
      pkt.progress = 0;
      pkt.elapsedOnHopMs = 0;
      pkt.transmissionDelayMs = nextTxDelay;
      pkt.propagationDelayMs = nextMetrics.latencyMs;
      pkt.hopDurationMs = Math.max(
        180,
        Math.min(1800, nextMetrics.latencyMs * 28 + nextTxDelay * 16)
      );
      pkt.header.ttl = Math.max(1, pkt.header.ttl - 1);
      pkt.header.dstMac = nextNode.mac;

      nextActive.push(pkt);
    }

    this.activePackets = nextActive;
    this.recomputeSummaryStats(state.links);
  }

  private handlePacketDelivered(
    pkt: ActivePacket,
    state: {
      nodes: NetworkNode[];
      links: NetworkLink[];
      protocol: ProtocolType;
      routingAlgorithm: RoutingAlgorithm;
      queueAlgorithm: QueueAlgorithm;
      globalNoisePct: number;
    }
  ): void {
    const nodeMap = new Map(state.nodes.map((n) => [n.id, n]));
    const pathLabels = pkt.path.map((id) => nodeMap.get(id)?.label ?? id);

    if (!pkt.isControl) {
      this.stats.packetsDelivered += 1;
      this.totalBytesDelivered += pkt.header.sizeBytes;
      this.totalLatencySampleSum += pkt.totalDelayMs;
      this.totalLatencySamples += 1;
    }

    this.pushLog({
      id: pkt.id,
      timestampMs: this.simTimeMs,
      header: pkt.header,
      pathLabels,
      outcome: 'DELIVERED',
      totalDelayMs: Math.round(pkt.totalDelayMs * 10) / 10,
      queuingDelayMs: Math.round(pkt.queuingDelayMs * 10) / 10,
      note: `${pkt.header.kind} delivered (${pathLabels.join(' → ')})`,
    });

    // Advance TCP 3-way handshake state machine
    if (pkt.tcpSessionId) {
      const sess = this.tcpSessions.get(pkt.tcpSessionId);
      if (sess) {
        sess.lastActivityMs = this.simTimeMs;
        if (pkt.header.kind === 'TCP_SYN' && sess.phase === 'SYN_SENT') {
          sess.phase = 'SYN_ACK_SENT';
          sess.ack = pkt.header.seq + 1;
          this.sendPacket({
            nodes: state.nodes,
            links: state.links,
            srcNodeId: sess.dstNodeId,
            dstNodeId: sess.srcNodeId,
            protocol: 'TCP',
            routingAlgorithm: state.routingAlgorithm,
            queueAlgorithm: state.queueAlgorithm,
            globalNoisePct: state.globalNoisePct,
            kind: 'TCP_SYN_ACK',
            seq: 5000,
            ack: sess.ack,
            flags: ['SYN', 'ACK'],
            sizeBytes: 64,
            payloadSummary: 'TCP 3-Way Handshake: SYN-ACK',
            tcpSessionId: sess.id,
          });
        } else if (
          pkt.header.kind === 'TCP_SYN_ACK' &&
          sess.phase === 'SYN_ACK_SENT'
        ) {
          sess.phase = 'ESTABLISHED';
          this.sendPacket({
            nodes: state.nodes,
            links: state.links,
            srcNodeId: sess.srcNodeId,
            dstNodeId: sess.dstNodeId,
            protocol: 'TCP',
            routingAlgorithm: state.routingAlgorithm,
            queueAlgorithm: state.queueAlgorithm,
            globalNoisePct: state.globalNoisePct,
            kind: 'TCP_ACK',
            seq: pkt.header.ack,
            ack: pkt.header.seq + 1,
            flags: ['ACK'],
            sizeBytes: 52,
            payloadSummary: 'TCP 3-Way Handshake: ACK (Connection Established)',
            tcpSessionId: sess.id,
          });
          // Send initial cwnd data bursts
          for (let i = 0; i < Math.min(3, sess.cwnd); i++) {
            this.sendPacket({
              nodes: state.nodes,
              links: state.links,
              srcNodeId: sess.srcNodeId,
              dstNodeId: sess.dstNodeId,
              protocol: 'TCP',
              routingAlgorithm: state.routingAlgorithm,
              queueAlgorithm: state.queueAlgorithm,
              globalNoisePct: state.globalNoisePct,
              kind: 'TCP_DATA',
              seq: pkt.header.ack + i * 1400,
              ack: pkt.header.seq + 1,
              flags: ['PSH', 'ACK'],
              sizeBytes: 1400,
              payloadSummary: `TCP Segment #${i + 1} (cwnd=${sess.cwnd})`,
              tcpSessionId: sess.id,
            });
          }
        }
      }
    }
  }

  private handlePacketDrop(
    pkt: ActivePacket,
    reason: PacketOutcome,
    state: {
      nodes: NetworkNode[];
      links: NetworkLink[];
      protocol: ProtocolType;
      routingAlgorithm: RoutingAlgorithm;
      queueAlgorithm: QueueAlgorithm;
      globalNoisePct: number;
    },
    note: string
  ): void {
    const nodeMap = new Map(state.nodes.map((n) => [n.id, n]));
    const pathLabels = pkt.path.map((id) => nodeMap.get(id)?.label ?? id);

    if (!pkt.isControl) {
      this.stats.packetsDropped += 1;
    }

    this.pushLog({
      id: pkt.id,
      timestampMs: this.simTimeMs,
      header: pkt.header,
      pathLabels,
      outcome: reason,
      totalDelayMs: Math.round(pkt.totalDelayMs * 10) / 10,
      queuingDelayMs: Math.round(pkt.queuingDelayMs * 10) / 10,
      note,
    });

    // TCP Automatic Retransmission on loss (up to 2 retries per packet)
    const retryCount = pkt.header.flags.filter((f) => f === 'REXMIT').length;
    if (
      pkt.header.protocol === 'TCP' &&
      !pkt.isControl &&
      retryCount < 2 &&
      reason !== 'DROPPED_SIMPLEX'
    ) {
      this.stats.retransmissions += 1;
      if (pkt.tcpSessionId) {
        const sess = this.tcpSessions.get(pkt.tcpSessionId);
        if (sess) {
          sess.cwnd = Math.max(1, Math.floor(sess.cwnd / 2));
          sess.retransmissions += 1;
          sess.phase = 'RETRANSMITTING';
        }
      }

      this.sendPacket({
        nodes: state.nodes,
        links: state.links,
        srcNodeId: pkt.header.srcNodeId,
        dstNodeId: pkt.header.dstNodeId,
        protocol: 'TCP',
        routingAlgorithm: state.routingAlgorithm,
        queueAlgorithm: state.queueAlgorithm,
        globalNoisePct: state.globalNoisePct,
        kind: 'TCP_RETRANSMIT',
        seq: pkt.header.seq,
        ack: pkt.header.ack,
        flags: [...pkt.header.flags, 'REXMIT'],
        sizeBytes: pkt.header.sizeBytes,
        payloadSummary: `TCP Retransmit (seq=${pkt.header.seq}, RTO backoff)`,
        tcpSessionId: pkt.tcpSessionId,
      });
    }
  }

  private pushLog(entry: PacketLogEntry): void {
    this.packetLogs.unshift(entry);
    if (this.packetLogs.length > 80) {
      this.packetLogs.length = 80;
    }
  }

  private recomputeSummaryStats(links: NetworkLink[]): void {
    const totalCompleted =
      this.stats.packetsDelivered + this.stats.packetsDropped;
    this.stats.successRatePct =
      totalCompleted > 0
        ? Math.round((this.stats.packetsDelivered / totalCompleted) * 100)
        : 100;

    this.stats.avgDelayMs =
      this.totalLatencySamples > 0
        ? Math.round(
            (this.totalLatencySampleSum / this.totalLatencySamples) * 10
          ) / 10
        : 0;

    const elapsedSec = Math.max(1, this.simTimeMs / 1000);
    this.stats.throughputMbps =
      Math.round(((this.totalBytesDelivered * 8) / elapsedSec / 1_000_000) * 1000) /
      10; // Scaled nicely for interactive lab readability

    let healthy = 0;
    for (const l of links) {
      const lt = this.linkTelemetry.get(l.id);
      if (l.failed) {
        if (lt) lt.health = 'failed';
      } else if (lt) {
        const total = lt.recentSuccesses + lt.recentFailures;
        if (total === 0) {
          lt.health = 'idle';
          healthy += 1;
        } else {
          const failRatio = lt.recentFailures / total;
          if (failRatio > 0.35 || lt.collisionFlashMs > 0) {
            lt.health = 'degraded';
          } else {
            lt.health = 'healthy';
            healthy += 1;
          }
        }
        // Slowly decay sliding counters
        if (total > 30) {
          lt.recentSuccesses = Math.round(lt.recentSuccesses * 0.7);
          lt.recentFailures = Math.round(lt.recentFailures * 0.7);
        }
      } else {
        healthy += 1;
      }
    }
    this.stats.healthyLinks = healthy;
    this.stats.totalLinks = links.length;
  }

  public static runAlgorithmComparison(
    nodes: NetworkNode[],
    links: NetworkLink[],
    globalNoisePct: number,
    protocol: ProtocolType,
    queueAlgorithm: QueueAlgorithm
  ): AlgorithmComparisonRow[] {
    const algorithms: RoutingAlgorithm[] = ['DIJKSTRA', 'DSDV', 'AODV', 'DSR'];
    const alive = nodes.filter((n) => !n.failed);
    if (alive.length < 2) {
      return algorithms.map((algorithm) => ({
        algorithm,
        deliveryPct: 0,
        avgDelayMs: 0,
        throughputMbps: 0,
        avgHops: 0,
        controlOverhead: 0,
      }));
    }

    return algorithms.map((algorithm) => {
      let delivered = 0;
      let total = 0;
      let delaySum = 0;
      let hopSum = 0;
      let controlCount = 0;

      // Deterministic 24-flow evaluation across topology pairs
      for (let i = 0; i < 24; i++) {
        const src = alive[i % alive.length];
        const dst = alive[(i * 3 + 1) % alive.length];
        if (src.id === dst.id) continue;
        total += 1;

        const route = computeShortestPath(
          nodes,
          links,
          src.id,
          dst.id,
          algorithm,
          globalNoisePct
        );
        if (!route || route.path.length < 2) continue;

        if (algorithm === 'AODV' || algorithm === 'DSR') {
          controlCount += i < 8 ? 2 : 0;
        } else if (algorithm === 'DSDV') {
          controlCount += i % 4 === 0 ? 1 : 0;
        } else {
          controlCount += i === 0 ? alive.length : 0;
        }

        let hopDelay = 0;
        let dropped = false;
        for (let h = 0; h < route.path.length - 1; h++) {
          const u = nodes.find((n) => n.id === route.path[h])!;
          const v = nodes.find((n) => n.id === route.path[h + 1])!;
          const link = links.find(
            (l) =>
              !l.failed &&
              ((l.sourceId === u.id && l.targetId === v.id) ||
                (l.sourceId === v.id && l.targetId === u.id))
          );
          if (!link) {
            dropped = true;
            break;
          }
          const m = getEffectiveLinkMetrics(link, u, v, globalNoisePct);
          const qPenalty =
            queueAlgorithm === 'RED' ? 2.1 : queueAlgorithm === 'FQ' ? 1.8 : 3.4;
          hopDelay += m.latencyMs + qPenalty;
          // Pseudo-random deterministic noise check
          const hash = ((i * 73 + h * 31 + algorithm.length * 17) % 100);
          if (hash < m.noisePct && protocol === 'UDP') {
            dropped = true;
            break;
          }
        }

        if (!dropped) {
          delivered += 1;
          const overheadDelay =
            algorithm === 'AODV' ? 4.5 : algorithm === 'DSR' ? 3.2 : 0;
          delaySum += hopDelay + overheadDelay;
          hopSum += route.path.length - 1;
        }
      }

      const deliveryPct = total > 0 ? Math.round((delivered / total) * 100) : 0;
      const avgDelayMs =
        delivered > 0 ? Math.round((delaySum / delivered) * 10) / 10 : 0;
      const avgHops =
        delivered > 0 ? Math.round((hopSum / delivered) * 10) / 10 : 0;
      const throughputMbps =
        delivered > 0
          ? Math.round(((delivered / Math.max(1, total)) * 850) / Math.max(1, avgDelayMs * 0.12)) / 10
          : 0;

      return {
        algorithm,
        deliveryPct,
        avgDelayMs,
        throughputMbps,
        avgHops,
        controlOverhead: controlCount,
      };
    });
  }
}
