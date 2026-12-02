import {
  ConnectionType,
  DEVICE_CATALOG,
  DeviceType,
  MediumType,
  NetworkLink,
  NetworkNode,
  ProtocolType,
  QueueAlgorithm,
  RoutingAlgorithm,
  TransferMode,
} from './types';

export interface ExportedNetworkPayload {
  format: 'netlab-3d-topology';
  version: 1;
  exportedAt: string;
  name: string;
  description?: string;
  globalNoise: number;
  routingAlgorithm: RoutingAlgorithm;
  queueAlgorithm: QueueAlgorithm;
  protocol: ProtocolType;
  nodes: NetworkNode[];
  links: NetworkLink[];
}

const VALID_DEVICE_TYPES = new Set<DeviceType>(
  DEVICE_CATALOG.map((d) => d.type)
);
const VALID_ROUTING = new Set<RoutingAlgorithm>([
  'DIJKSTRA',
  'DSDV',
  'AODV',
  'DSR',
]);
const VALID_QUEUE = new Set<QueueAlgorithm>(['DROPTAIL', 'RED', 'FQ']);
const VALID_PROTOCOL = new Set<ProtocolType>(['TCP', 'UDP']);
const VALID_MEDIUM = new Set<MediumType>(['WIRED', 'WIRELESS']);
const VALID_TRANSFER = new Set<TransferMode>([
  'SIMPLEX',
  'HALF_DUPLEX',
  'FULL_DUPLEX',
]);
const VALID_CONN = new Set<ConnectionType>(['POINT_TO_POINT', 'MULTIPOINT']);

export function serializeNetworkTopology(snapshot: {
  name: string;
  description?: string;
  globalNoise: number;
  routingAlgorithm: RoutingAlgorithm;
  queueAlgorithm: QueueAlgorithm;
  protocol: ProtocolType;
  nodes: NetworkNode[];
  links: NetworkLink[];
}): string {
  const payload: ExportedNetworkPayload = {
    format: 'netlab-3d-topology',
    version: 1,
    exportedAt: new Date().toISOString(),
    name: snapshot.name || 'Exported Network',
    description: snapshot.description || 'Exported from NetLab 3D',
    globalNoise: snapshot.globalNoise,
    routingAlgorithm: snapshot.routingAlgorithm,
    queueAlgorithm: snapshot.queueAlgorithm,
    protocol: snapshot.protocol,
    nodes: snapshot.nodes,
    links: snapshot.links,
  };
  return JSON.stringify(payload, null, 2);
}

export function downloadNetworkJson(snapshot: {
  name: string;
  description?: string;
  globalNoise: number;
  routingAlgorithm: RoutingAlgorithm;
  queueAlgorithm: QueueAlgorithm;
  protocol: ProtocolType;
  nodes: NetworkNode[];
  links: NetworkLink[];
}): void {
  const json = serializeNetworkTopology(snapshot);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const safeName = (snapshot.name || 'network-topology')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-|-$/g, '');
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName || 'network-topology'}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function parseImportedNetworkJson(raw: string): {
  name: string;
  globalNoise: number;
  routingAlgorithm: RoutingAlgorithm;
  queueAlgorithm: QueueAlgorithm;
  protocol: ProtocolType;
  nodes: NetworkNode[];
  links: NetworkLink[];
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Invalid JSON file. Please select a valid NetLab 3D topology export.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Topology file must contain a JSON object.');
  }

  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.nodes) || !Array.isArray(obj.links)) {
    throw new Error('Topology JSON must include "nodes" and "links" arrays.');
  }

  if (obj.nodes.length > 50) {
    throw new Error('Imported network exceeds the 50-node laboratory limit.');
  }
  if (obj.links.length > 120) {
    throw new Error('Imported network exceeds the 120-link laboratory limit.');
  }

  const nodes: NetworkNode[] = obj.nodes.map((rawNode, idx) => {
    if (!rawNode || typeof rawNode !== 'object') {
      throw new Error(`Node at index ${idx} is malformed.`);
    }
    const n = rawNode as Record<string, unknown>;
    const id = typeof n.id === 'string' && n.id.trim() ? n.id.trim() : `node-${idx + 1}`;
    const type: DeviceType = VALID_DEVICE_TYPES.has(n.type as DeviceType)
      ? (n.type as DeviceType)
      : 'router';
    const label =
      typeof n.label === 'string' && n.label.trim()
        ? n.label.trim().slice(0, 60)
        : `Device ${idx + 1}`;
    const ip =
      typeof n.ip === 'string' && n.ip.trim()
        ? n.ip.trim().slice(0, 45)
        : `192.168.1.${10 + idx}`;
    const mac =
      typeof n.mac === 'string' && n.mac.trim()
        ? n.mac.trim().slice(0, 24)
        : `00:1A:2B:01:00:${String(10 + idx).padStart(2, '0')}`;
    const x = typeof n.x === 'number' && Number.isFinite(n.x)
      ? Math.max(-11, Math.min(11, n.x))
      : 0;
    const z = typeof n.z === 'number' && Number.isFinite(n.z)
      ? Math.max(-9, Math.min(9, n.z))
      : 0;

    return {
      id,
      type,
      label,
      subtitle: typeof n.subtitle === 'string' ? n.subtitle.slice(0, 60) : ip,
      ip,
      mac,
      x,
      z,
      failed: Boolean(n.failed),
      mobile: Boolean(n.mobile),
      mobileVx: typeof n.mobileVx === 'number' ? n.mobileVx : 0.35,
      mobileVz: typeof n.mobileVz === 'number' ? n.mobileVz : -0.25,
      maxQueueSize:
        typeof n.maxQueueSize === 'number' && Number.isFinite(n.maxQueueSize)
          ? Math.max(2, Math.min(32, Math.round(n.maxQueueSize)))
          : 10,
      queueAlgorithm: VALID_QUEUE.has(n.queueAlgorithm as QueueAlgorithm)
        ? (n.queueAlgorithm as QueueAlgorithm)
        : undefined,
    };
  });

  const nodeIdSet = new Set(nodes.map((n) => n.id));

  const links: NetworkLink[] = [];
  obj.links.forEach((rawLink, idx) => {
    if (!rawLink || typeof rawLink !== 'object') return;
    const l = rawLink as Record<string, unknown>;
    if (
      typeof l.sourceId !== 'string' ||
      typeof l.targetId !== 'string' ||
      !nodeIdSet.has(l.sourceId) ||
      !nodeIdSet.has(l.targetId) ||
      l.sourceId === l.targetId
    ) {
      return;
    }

    links.push({
      id:
        typeof l.id === 'string' && l.id.trim()
          ? l.id.trim()
          : `link-${idx + 1}`,
      sourceId: l.sourceId,
      targetId: l.targetId,
      medium: VALID_MEDIUM.has(l.medium as MediumType)
        ? (l.medium as MediumType)
        : 'WIRED',
      connectionType: VALID_CONN.has(l.connectionType as ConnectionType)
        ? (l.connectionType as ConnectionType)
        : 'POINT_TO_POINT',
      transferMode: VALID_TRANSFER.has(l.transferMode as TransferMode)
        ? (l.transferMode as TransferMode)
        : 'FULL_DUPLEX',
      latencyMs:
        typeof l.latencyMs === 'number' && Number.isFinite(l.latencyMs)
          ? Math.max(1, Math.min(500, l.latencyMs))
          : 6,
      bandwidthMbps:
        typeof l.bandwidthMbps === 'number' && Number.isFinite(l.bandwidthMbps)
          ? Math.max(1, Math.min(10000, l.bandwidthMbps))
          : 1000,
      noiseOverridePct:
        typeof l.noiseOverridePct === 'number'
          ? Math.max(0, Math.min(100, l.noiseOverridePct))
          : undefined,
      failed: Boolean(l.failed),
      multipointGroupId:
        typeof l.multipointGroupId === 'string' ? l.multipointGroupId : undefined,
    });
  });

  const name =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim().slice(0, 80)
      : 'Imported Network';

  const globalNoise =
    typeof obj.globalNoise === 'number' && Number.isFinite(obj.globalNoise)
      ? Math.max(0, Math.min(80, obj.globalNoise))
      : 10;

  const routingAlgorithm = VALID_ROUTING.has(
    obj.routingAlgorithm as RoutingAlgorithm
  )
    ? (obj.routingAlgorithm as RoutingAlgorithm)
    : 'DIJKSTRA';

  const queueAlgorithm = VALID_QUEUE.has(obj.queueAlgorithm as QueueAlgorithm)
    ? (obj.queueAlgorithm as QueueAlgorithm)
    : 'DROPTAIL';

  const protocol = VALID_PROTOCOL.has(obj.protocol as ProtocolType)
    ? (obj.protocol as ProtocolType)
    : 'TCP';

  return {
    name,
    globalNoise,
    routingAlgorithm,
    queueAlgorithm,
    protocol,
    nodes,
    links,
  };
}
