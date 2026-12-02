export type NodeDeviceType =
  | 'phone'
  | 'laptop'
  | 'desktop'
  | 'server'
  | 'printer';

export type NetworkDeviceType =
  | 'hub'
  | 'switch'
  | 'router'
  | 'repeater'
  | 'modem'
  | 'bridge'
  | 'gateway'
  | 'firewall'
  | 'internet';

export type DeviceType = NodeDeviceType | NetworkDeviceType;

export type TransferMode = 'SIMPLEX' | 'HALF_DUPLEX' | 'FULL_DUPLEX';
export type ConnectionType = 'POINT_TO_POINT' | 'MULTIPOINT';
export type MediumType = 'WIRED' | 'WIRELESS';
export type ProtocolType = 'TCP' | 'UDP';
export type RoutingAlgorithm = 'DIJKSTRA' | 'DSDV' | 'AODV' | 'DSR';
export type QueueAlgorithm = 'DROPTAIL' | 'RED' | 'FQ';

export interface DeviceCatalogEntry {
  type: DeviceType;
  category: 'node' | 'network';
  label: string;
  subtitle: string;
  defaultIpPrefix: string;
  supportsWireless: boolean;
  isForwarder: boolean;
}

export const DEVICE_CATALOG: DeviceCatalogEntry[] = [
  {
    type: 'router',
    category: 'network',
    label: 'Router',
    subtitle: 'L3 packet forwarding',
    defaultIpPrefix: '192.168.1',
    supportsWireless: true,
    isForwarder: true,
  },
  {
    type: 'switch',
    category: 'network',
    label: 'Switch',
    subtitle: 'L2 frame switching',
    defaultIpPrefix: '192.168.1',
    supportsWireless: false,
    isForwarder: true,
  },
  {
    type: 'hub',
    category: 'network',
    label: 'HUB',
    subtitle: 'Multipoint broadcast',
    defaultIpPrefix: '192.168.1',
    supportsWireless: false,
    isForwarder: true,
  },
  {
    type: 'firewall',
    category: 'network',
    label: 'Firewall',
    subtitle: 'Deep packet inspection',
    defaultIpPrefix: '10.0.0',
    supportsWireless: false,
    isForwarder: true,
  },
  {
    type: 'gateway',
    category: 'network',
    label: 'Gateway',
    subtitle: 'WAN protocol border',
    defaultIpPrefix: '172.16.0',
    supportsWireless: true,
    isForwarder: true,
  },
  {
    type: 'bridge',
    category: 'network',
    label: 'Bridge',
    subtitle: 'Segment bridging',
    defaultIpPrefix: '192.168.1',
    supportsWireless: false,
    isForwarder: true,
  },
  {
    type: 'repeater',
    category: 'network',
    label: 'Repeater',
    subtitle: 'RF & signal boost',
    defaultIpPrefix: '192.168.1',
    supportsWireless: true,
    isForwarder: true,
  },
  {
    type: 'modem',
    category: 'network',
    label: 'Modem',
    subtitle: 'Carrier modulation',
    defaultIpPrefix: '100.64.0',
    supportsWireless: false,
    isForwarder: true,
  },
  {
    type: 'internet',
    category: 'network',
    label: 'Internet',
    subtitle: 'Public WAN cloud',
    defaultIpPrefix: '8.8.8',
    supportsWireless: false,
    isForwarder: true,
  },
  {
    type: 'server',
    category: 'node',
    label: 'Server',
    subtitle: 'Host services',
    defaultIpPrefix: '192.168.1',
    supportsWireless: false,
    isForwarder: false,
  },
  {
    type: 'desktop',
    category: 'node',
    label: 'Desktop',
    subtitle: 'Workstation node',
    defaultIpPrefix: '192.168.1',
    supportsWireless: false,
    isForwarder: false,
  },
  {
    type: 'laptop',
    category: 'node',
    label: 'Laptop',
    subtitle: 'Mobile client',
    defaultIpPrefix: '192.168.1',
    supportsWireless: true,
    isForwarder: false,
  },
  {
    type: 'phone',
    category: 'node',
    label: 'Phone',
    subtitle: 'Wireless handset',
    defaultIpPrefix: '192.168.1',
    supportsWireless: true,
    isForwarder: false,
  },
  {
    type: 'printer',
    category: 'node',
    label: 'Printer',
    subtitle: 'Shared peripheral',
    defaultIpPrefix: '192.168.1',
    supportsWireless: true,
    isForwarder: false,
  },
];

export interface NetworkNode {
  id: string;
  type: DeviceType;
  label: string;
  subtitle: string;
  ip: string;
  mac: string;
  x: number; // 3D X coordinate
  z: number; // 3D Z coordinate
  failed: boolean;
  mobile: boolean;
  mobileVx?: number;
  mobileVz?: number;
  maxQueueSize: number;
  queueAlgorithm?: QueueAlgorithm;
}

export interface NetworkLink {
  id: string;
  sourceId: string;
  targetId: string;
  medium: MediumType;
  connectionType: ConnectionType;
  transferMode: TransferMode;
  latencyMs: number; // Propagation delay in ms
  bandwidthMbps: number; // Link capacity in Mbps
  noiseOverridePct?: number; // Optional per-link noise
  failed: boolean;
  multipointGroupId?: string;
}

export type PacketKind =
  | 'TCP_SYN'
  | 'TCP_SYN_ACK'
  | 'TCP_ACK'
  | 'TCP_DATA'
  | 'TCP_RETRANSMIT'
  | 'TCP_FIN'
  | 'UDP_DATA'
  | 'AODV_RREQ'
  | 'AODV_RREP'
  | 'AODV_RERR'
  | 'DSDV_UPDATE'
  | 'DSR_RREQ'
  | 'DSR_RREP';

export interface PacketHeader {
  packetId: string;
  kind: PacketKind;
  protocol: ProtocolType | 'CTRL';
  routingAlgorithm: RoutingAlgorithm;
  queueAlgorithm: QueueAlgorithm;
  srcNodeId: string;
  dstNodeId: string;
  srcIp: string;
  dstIp: string;
  srcMac: string;
  dstMac: string;
  srcPort: number;
  dstPort: number;
  seq: number;
  ack: number;
  ttl: number;
  windowSize: number;
  flags: string[];
  sizeBytes: number;
  sourceRoute?: string[]; // For DSR Source Routing
  payloadSummary: string;
  createdAtMs: number;
}

export type PacketOutcome =
  | 'IN_FLIGHT'
  | 'DELIVERED'
  | 'DROPPED_NOISE'
  | 'DROPPED_QUEUE_TAIL'
  | 'DROPPED_QUEUE_RED'
  | 'DROPPED_LINK_DOWN'
  | 'DROPPED_NODE_DOWN'
  | 'DROPPED_SIMPLEX'
  | 'DROPPED_COLLISION'
  | 'DROPPED_NO_ROUTE'
  | 'RETRANSMITTED';

export interface ActivePacket {
  id: string;
  header: PacketHeader;
  path: string[]; // Node IDs from source to dest
  hopIndex: number; // Currently moving from path[hopIndex] -> path[hopIndex + 1]
  currentLinkId: string;
  progress: number; // 0..1 along current hop
  hopDurationMs: number;
  elapsedOnHopMs: number;
  totalDelayMs: number;
  queuingDelayMs: number;
  transmissionDelayMs: number;
  propagationDelayMs: number;
  outcome: PacketOutcome;
  queueReason?: string;
  tcpSessionId?: string;
  isControl?: boolean;
}

export interface PacketLogEntry {
  id: string;
  timestampMs: number;
  header: PacketHeader;
  pathLabels: string[];
  outcome: PacketOutcome;
  totalDelayMs: number;
  queuingDelayMs: number;
  note: string;
}

export interface TcpSessionState {
  id: string;
  srcNodeId: string;
  dstNodeId: string;
  phase: 'SYN_SENT' | 'SYN_ACK_SENT' | 'ESTABLISHED' | 'RETRANSMITTING' | 'CLOSED';
  seq: number;
  ack: number;
  cwnd: number;
  ssthresh: number;
  rtoMs: number;
  pendingPackets: number;
  retransmissions: number;
  lastActivityMs: number;
}

export interface LinkRuntimeTelemetry {
  linkId: string;
  activePackets: number;
  utilizationPct: number;
  recentSuccesses: number;
  recentFailures: number;
  health: 'healthy' | 'degraded' | 'failed' | 'idle';
  collisionFlashMs: number;
}

export interface NodeRuntimeTelemetry {
  nodeId: string;
  queueDepth: number;
  maxQueueSize: number;
  avgQueueRed: number;
  droppedCount: number;
  forwardedCount: number;
  flowQueues: Record<string, number>;
}

export interface RoutingTableEntry {
  destinationId: string;
  destinationIp: string;
  nextHopId: string;
  nextHopLabel: string;
  costMs: number;
  hopCount: number;
  seqNum: number;
  protocol: RoutingAlgorithm;
}

export interface SimulationStats {
  packetsSent: number;
  packetsDelivered: number;
  packetsDropped: number;
  retransmissions: number;
  collisions: number;
  controlPackets: number;
  successRatePct: number;
  avgDelayMs: number;
  throughputMbps: number;
  healthyLinks: number;
  totalLinks: number;
}

export interface AlgorithmComparisonRow {
  algorithm: RoutingAlgorithm;
  deliveryPct: number;
  avgDelayMs: number;
  throughputMbps: number;
  avgHops: number;
  controlOverhead: number;
}

export interface TopologyPreset {
  id: string;
  name: string;
  description: string;
  globalNoise: number;
  routingAlgorithm: RoutingAlgorithm;
  queueAlgorithm: QueueAlgorithm;
  protocol: ProtocolType;
  nodes: NetworkNode[];
  links: NetworkLink[];
}
