import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { SavedTopologyRecord, subscribeAuth } from './lib/firebase';
import {
  computeRoutingTableForNode,
  NetworkSimulationEngine,
} from './sim/engine';
import { TOPOLOGY_PRESETS } from './sim/presets';
import {
  downloadNetworkJson,
  parseImportedNetworkJson,
} from './sim/serialization';
import {
  ActivePacket,
  AlgorithmComparisonRow,
  ConnectionType,
  DEVICE_CATALOG,
  DeviceType,
  MediumType,
  NetworkLink,
  NetworkNode,
  PacketHeader,
  PacketLogEntry,
  ProtocolType,
  QueueAlgorithm,
  RoutingAlgorithm,
  SimulationStats,
  TopologyPreset,
  TransferMode,
} from './sim/types';
import {
  CameraPreset,
  NetworkSceneController,
  ProjectedNodeLabel,
} from './three/NetworkScene';
import { TopBar } from './components/TopBar';
import { BottomDock, DockTab } from './components/BottomDock';
import { InspectorDrawer } from './components/InspectorDrawer';
import { TopologyModal } from './components/TopologyModal';

class LabErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(err: Error) {
    return { hasError: true, message: err.message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-screen h-screen bg-[#14192b] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md bg-[#1a2035] border border-[#2f3a5f] rounded-xl p-6 space-y-3">
            <h2 className="text-base font-semibold text-rose-400">
              Laboratory Error
            </h2>
            <p className="text-xs text-slate-300 font-mono-tabular break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 rounded-lg cursor-pointer"
            >
              Reload Simulator
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function clonePreset(preset: TopologyPreset) {
  return {
    name: preset.name,
    globalNoise: preset.globalNoise,
    routingAlgorithm: preset.routingAlgorithm,
    queueAlgorithm: preset.queueAlgorithm,
    protocol: preset.protocol,
    nodes: preset.nodes.map((n) => ({ ...n })),
    links: preset.links.map((l) => ({ ...l })),
  };
}

function NetLabApp() {
  const initial = useMemo(() => clonePreset(TOPOLOGY_PRESETS[0]), []);

  const [topologyName, setTopologyName] = useState(initial.name);
  const [nodes, setNodes] = useState<NetworkNode[]>(initial.nodes);
  const [links, setLinks] = useState<NetworkLink[]>(initial.links);
  const [globalNoise, setGlobalNoise] = useState<number>(initial.globalNoise);
  const [protocol, setProtocol] = useState<ProtocolType>(initial.protocol);
  const [routingAlgorithm, setRoutingAlgorithm] = useState<RoutingAlgorithm>(
    initial.routingAlgorithm
  );
  const [queueAlgorithm, setQueueAlgorithm] = useState<QueueAlgorithm>(
    initial.queueAlgorithm
  );
  const [running, setRunning] = useState<boolean>(true);

  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('isometric');
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [dockTab, setDockTab] = useState<DockTab>('lab');
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(false);
  const [topologiesOpen, setTopologiesOpen] = useState<boolean>(false);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null);
  const [selectedHeader, setSelectedHeader] = useState<PacketHeader | null>(null);
  const [linkConnectSourceId, setLinkConnectSourceId] = useState<string | null>(
    null
  );

  const [newLinkMedium, setNewLinkMedium] = useState<MediumType>('WIRED');
  const [newLinkTransferMode, setNewLinkTransferMode] =
    useState<TransferMode>('FULL_DUPLEX');
  const [newLinkConnectionType, setNewLinkConnectionType] =
    useState<ConnectionType>('POINT_TO_POINT');

  const [stats, setStats] = useState<SimulationStats>({
    packetsSent: 0,
    packetsDelivered: 0,
    packetsDropped: 0,
    retransmissions: 0,
    collisions: 0,
    controlPackets: 0,
    successRatePct: 100,
    avgDelayMs: 0,
    throughputMbps: 0,
    healthyLinks: initial.links.length,
    totalLinks: initial.links.length,
  });
  const [packetLogs, setPacketLogs] = useState<PacketLogEntry[]>([]);
  const [comparisonRows, setComparisonRows] = useState<AlgorithmComparisonRow[]>(
    []
  );
  const [user, setUser] = useState<User | null>(null);
  const [contextLost, setContextLost] = useState<boolean>(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [canUndo, setCanUndo] = useState<boolean>(false);
  const [canRedo, setCanRedo] = useState<boolean>(false);

  interface HistorySnapshot {
    topologyName: string;
    nodes: NetworkNode[];
    links: NetworkLink[];
    globalNoise: number;
    protocol: ProtocolType;
    routingAlgorithm: RoutingAlgorithm;
    queueAlgorithm: QueueAlgorithm;
  }

  const pastRef = useRef<HistorySnapshot[]>([]);
  const futureRef = useRef<HistorySnapshot[]>([]);
  const lastCoalesceRef = useRef<{ key: string; at: number } | null>(null);

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const labelRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const sceneControllerRef = useRef<NetworkSceneController | null>(null);
  const engineRef = useRef<NetworkSimulationEngine>(
    new NetworkSimulationEngine()
  );

  // Mutable live state ref read by the 60fps Three.js loop without recreating WebGL
  const liveStateRef = useRef({
    topologyName,
    nodes,
    links,
    globalNoise,
    protocol,
    routingAlgorithm,
    queueAlgorithm,
    running,
    linkConnectSourceId,
  });

  liveStateRef.current = {
    topologyName,
    nodes,
    links,
    globalNoise,
    protocol,
    routingAlgorithm,
    queueAlgorithm,
    running,
    linkConnectSourceId,
  };

  const captureSnapshot = useCallback((): HistorySnapshot => {
    const s = liveStateRef.current;
    return {
      topologyName: s.topologyName,
      nodes: s.nodes.map((n) => ({ ...n })),
      links: s.links.map((l) => ({ ...l })),
      globalNoise: s.globalNoise,
      protocol: s.protocol,
      routingAlgorithm: s.routingAlgorithm,
      queueAlgorithm: s.queueAlgorithm,
    };
  }, []);

  const applySnapshot = useCallback((snap: HistorySnapshot) => {
    setTopologyName(snap.topologyName);
    setNodes(snap.nodes.map((n) => ({ ...n })));
    setLinks(snap.links.map((l) => ({ ...l })));
    setGlobalNoise(snap.globalNoise);
    setProtocol(snap.protocol);
    setRoutingAlgorithm(snap.routingAlgorithm);
    setQueueAlgorithm(snap.queueAlgorithm);
    engineRef.current.aodvRouteCache.clear();
  }, []);

  const recordHistory = useCallback(
    (coalesceKey?: string) => {
      const now = performance.now();
      if (
        coalesceKey &&
        lastCoalesceRef.current &&
        lastCoalesceRef.current.key === coalesceKey &&
        now - lastCoalesceRef.current.at < 650
      ) {
        lastCoalesceRef.current.at = now;
        return;
      }
      lastCoalesceRef.current = coalesceKey ? { key: coalesceKey, at: now } : null;

      pastRef.current.push(captureSnapshot());
      if (pastRef.current.length > 50) {
        pastRef.current.shift();
      }
      futureRef.current = [];
      setCanUndo(true);
      setCanRedo(false);
    },
    [captureSnapshot]
  );

  const handleUndo = useCallback(() => {
    const prev = pastRef.current.pop();
    if (!prev) return;
    lastCoalesceRef.current = null;
    futureRef.current.push(captureSnapshot());
    applySnapshot(prev);
    setCanUndo(pastRef.current.length > 0);
    setCanRedo(true);
  }, [applySnapshot, captureSnapshot]);

  const handleRedo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    lastCoalesceRef.current = null;
    pastRef.current.push(captureSnapshot());
    applySnapshot(next);
    setCanUndo(true);
    setCanRedo(futureRef.current.length > 0);
  }, [applySnapshot, captureSnapshot]);

  useEffect(() => {
    const unsub = subscribeAuth((u) => setUser(u));
    return unsub;
  }, []);

  // Keyboard shortcuts: Ctrl/Cmd+Z Undo, Ctrl+Y / Ctrl+Shift+Z Redo, H Zen mode, Esc cancel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (
        (mod && e.key.toLowerCase() === 'y') ||
        (mod && e.key.toLowerCase() === 'z' && e.shiftKey)
      ) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      } else if (e.key === 'Escape') {
        setLinkConnectSourceId(null);
        setSelectedNodeId(null);
        setSelectedLinkId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo, handleRedo]);

  // Re-run algorithm comparison whenever topology or compare tab opens
  const runComparison = useCallback(() => {
    const s = liveStateRef.current;
    const rows = NetworkSimulationEngine.runAlgorithmComparison(
      s.nodes,
      s.links,
      s.globalNoise,
      s.protocol,
      s.queueAlgorithm
    );
    setComparisonRows(rows);
  }, []);

  useEffect(() => {
    if (dockTab === 'compare') {
      runComparison();
    }
  }, [dockTab, nodes.length, links.length, globalNoise, protocol, queueAlgorithm, runComparison]);

  const handleSelectNodeOrConnect = useCallback(
    (nodeId: string | null) => {
      const pendingSrc = liveStateRef.current.linkConnectSourceId;
      if (pendingSrc && nodeId) {
        if (pendingSrc === '__PENDING__') {
          setLinkConnectSourceId(nodeId);
          setSelectedNodeId(nodeId);
          return;
        }
        if (pendingSrc !== nodeId) {
          // Create new link between pendingSrc -> nodeId
          const alreadyExists = liveStateRef.current.links.some(
            (l) =>
              (l.sourceId === pendingSrc && l.targetId === nodeId) ||
              (l.sourceId === nodeId && l.targetId === pendingSrc)
          );
          if (!alreadyExists) {
            recordHistory();
            setLinks((prev) => {
              const nextLink: NetworkLink = {
                id: `link-${Date.now().toString(36)}`,
                sourceId: pendingSrc,
                targetId: nodeId,
                medium: newLinkMedium,
                connectionType: newLinkConnectionType,
                transferMode: newLinkTransferMode,
                latencyMs: newLinkMedium === 'WIRELESS' ? 14 : 6,
                bandwidthMbps: newLinkMedium === 'WIRELESS' ? 150 : 1000,
                failed: false,
              };
              return [...prev, nextLink];
            });
          }
          setLinkConnectSourceId(null);
          return;
        }
      }

      setSelectedNodeId(nodeId);
      if (nodeId) {
        setSelectedLinkId(null);
        setDockTab('selected');
      }
    },
    [newLinkMedium, newLinkConnectionType, newLinkTransferMode, recordHistory]
  );

  // Keep refs to callbacks so Three.js mount effect runs strictly once
  const selectNodeCbRef = useRef(handleSelectNodeOrConnect);
  selectNodeCbRef.current = handleSelectNodeOrConnect;

  const recordHistoryCbRef = useRef(recordHistory);
  recordHistoryCbRef.current = recordHistory;

  const dropDeviceCbRef = useRef((type: string, x: number, z: number) => {
    addDeviceAt(type as DeviceType, x, z);
  });

  const addDeviceAt = useCallback(
    (type: DeviceType, x?: number, z?: number) => {
      const entry = DEVICE_CATALOG.find((d) => d.type === type);
      if (!entry) return;
      if (liveStateRef.current.nodes.length >= 45) return;
      recordHistory();
      setNodes((prev) => {
        if (prev.length >= 45) return prev;
        const idx = prev.length + 1;
        const posX =
          x !== undefined ? x : ((idx * 2.7) % 12) - 6;
        const posZ =
          z !== undefined ? z : ((idx * 1.9) % 8) - 4;
        const ipHost = 20 + idx;
        const newNode: NetworkNode = {
          id: `${type}-${Date.now().toString(36)}-${idx}`,
          type,
          label: `${entry.label} ${idx}`,
          subtitle: `${entry.defaultIpPrefix}.${ipHost}`,
          ip: `${entry.defaultIpPrefix}.${ipHost}`,
          mac: `00:1A:2B:${String(idx).padStart(2, '0')}:00:${String(ipHost).padStart(2, '0')}`,
          x: posX,
          z: posZ,
          failed: false,
          mobile: type === 'phone' || type === 'laptop',
          mobileVx: 0.35,
          mobileVz: -0.25,
          maxQueueSize: entry.isForwarder ? 12 : 8,
        };
        return [...prev, newNode];
      });
    },
    [recordHistory]
  );

  dropDeviceCbRef.current = (type: string, x: number, z: number) => {
    addDeviceAt(type as DeviceType, x, z);
  };

  // Mount Three.js WebGL scene once
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    let uiSyncAccumMs = 0;

    const controller = new NetworkSceneController(mount, {
      onSelectNode: (nodeId) => selectNodeCbRef.current(nodeId),
      onSelectLink: (linkId) => {
        setSelectedLinkId(linkId);
        if (linkId) {
          setSelectedNodeId(null);
          setDockTab('selected');
        }
      },
      onSelectPacket: (pkt: ActivePacket) => {
        setSelectedHeader(pkt.header);
        setInspectorOpen(true);
      },
      onNodeDragStart: () => {
        recordHistoryCbRef.current();
      },
      onMoveNode: (nodeId, x, z) => {
        setNodes((prev) =>
          prev.map((n) => (n.id === nodeId ? { ...n, x, z } : n))
        );
      },
      onDropNewDevice: (type, x, z) => {
        dropDeviceCbRef.current(type, x, z);
      },
      onFrameTick: (dtMs) => {
        const s = liveStateRef.current;
        const engine = engineRef.current;
        if (s.running) {
          engine.step(dtMs, {
            nodes: s.nodes,
            links: s.links,
            protocol: s.protocol,
            routingAlgorithm: s.routingAlgorithm,
            queueAlgorithm: s.queueAlgorithm,
            globalNoisePct: s.globalNoise,
            emitContinuousTraffic: true,
            onMobileMove: (updates) => {
              const map = new Map(updates.map((u) => [u.id, u]));
              for (const n of s.nodes) {
                const u = map.get(n.id);
                if (u) {
                  n.x = u.x;
                  n.z = u.z;
                }
              }
            },
          });
        }

        uiSyncAccumMs += dtMs;
        if (uiSyncAccumMs >= 180) {
          uiSyncAccumMs = 0;
          setStats({ ...engine.stats });
          setPacketLogs([...engine.packetLogs]);
        }

        return {
          nodes: s.nodes,
          links: s.links,
          packets: engine.activePackets,
          linkTelemetry: engine.linkTelemetry,
          nodeTelemetry: engine.nodeTelemetry,
        };
      },
      onLabelsUpdated: (labels: ProjectedNodeLabel[]) => {
        for (const item of labels) {
          const el = labelRefs.current.get(item.id);
          if (!el) continue;
          if (!item.visible) {
            el.style.opacity = '0';
          } else {
            el.style.opacity = '1';
            el.style.transform = `translate3d(${item.x.toFixed(1)}px, ${item.y.toFixed(1)}px, 0) translate(-50%, 0)`;
          }
        }
      },
      onContextLost: () => setContextLost(true),
    });

    sceneControllerRef.current = controller;

    return () => {
      controller.dispose();
      sceneControllerRef.current = null;
    };
  }, []);

  // Sync selection highlights into Three.js scene
  useEffect(() => {
    sceneControllerRef.current?.setSelection(selectedNodeId, selectedLinkId);
  }, [selectedNodeId, selectedLinkId]);

  const handleSelectCamera = (preset: CameraPreset) => {
    setCameraPreset(preset);
    sceneControllerRef.current?.setCameraPreset(preset);
  };

  const handleStartTcpHandshake = () => {
    const alive = nodes.filter((n) => !n.failed);
    if (alive.length < 2) return;
    const src =
      (selectedNodeId && alive.find((n) => n.id === selectedNodeId)) ||
      alive[alive.length - 1];
    const dst = alive.find((n) => n.id !== src.id) ?? alive[0];
    setProtocol('TCP');
    engineRef.current.startTcpHandshake({
      nodes,
      links,
      srcNodeId: src.id,
      dstNodeId: dst.id,
      routingAlgorithm,
      queueAlgorithm,
      globalNoisePct: globalNoise,
    });
    setRunning(true);
  };

  const handleSendBurst = () => {
    const alive = nodes.filter((n) => !n.failed);
    if (alive.length < 2) return;
    for (let i = 0; i < 6; i++) {
      const a = alive[i % alive.length];
      const b = alive[(i + 2) % alive.length];
      if (a.id === b.id) continue;
      engineRef.current.sendPacket({
        nodes,
        links,
        srcNodeId: a.id,
        dstNodeId: b.id,
        protocol,
        routingAlgorithm,
        queueAlgorithm,
        globalNoisePct: globalNoise,
      });
    }
    setRunning(true);
  };

  const handleInjectFailure = () => {
    recordHistory();
    setLinks((prev) => {
      const healthyIdx = prev.findIndex((l) => !l.failed);
      if (healthyIdx === -1) {
        return prev.map((l) => ({ ...l, failed: false }));
      }
      return prev.map((l, idx) =>
        idx === healthyIdx ? { ...l, failed: true } : l
      );
    });
    engineRef.current.aodvRouteCache.clear();
  };

  const handleResetNetwork = () => {
    recordHistory();
    const preset =
      TOPOLOGY_PRESETS.find((p) => p.name === topologyName) ??
      TOPOLOGY_PRESETS[0];
    const fresh = clonePreset(preset);
    setNodes(fresh.nodes);
    setLinks(fresh.links);
    setGlobalNoise(fresh.globalNoise);
    setProtocol(fresh.protocol);
    setRoutingAlgorithm(fresh.routingAlgorithm);
    setQueueAlgorithm(fresh.queueAlgorithm);
    setSelectedNodeId(null);
    setSelectedLinkId(null);
    engineRef.current.reset();
  };

  const handleLoadPreset = (preset: TopologyPreset) => {
    recordHistory();
    const fresh = clonePreset(preset);
    setTopologyName(fresh.name);
    setNodes(fresh.nodes);
    setLinks(fresh.links);
    setGlobalNoise(fresh.globalNoise);
    setProtocol(fresh.protocol);
    setRoutingAlgorithm(fresh.routingAlgorithm);
    setQueueAlgorithm(fresh.queueAlgorithm);
    setSelectedNodeId(null);
    setSelectedLinkId(null);
    engineRef.current.reset();
  };

  const handleLoadSaved = (record: SavedTopologyRecord) => {
    recordHistory();
    setTopologyName(record.name);
    setNodes(record.nodes.map((n) => ({ ...n })));
    setLinks(record.links.map((l) => ({ ...l })));
    setGlobalNoise(record.globalNoise);
    setProtocol(record.protocol);
    setRoutingAlgorithm(record.routingAlgorithm);
    setQueueAlgorithm(record.queueAlgorithm);
    setSelectedNodeId(null);
    setSelectedLinkId(null);
    engineRef.current.reset();
  };

  const handleExportNetwork = () => {
    downloadNetworkJson({
      name: topologyName,
      globalNoise,
      routingAlgorithm,
      queueAlgorithm,
      protocol,
      nodes,
      links,
    });
    setNotice({ type: 'ok', text: `Exported "${topologyName}" JSON.` });
    window.setTimeout(() => setNotice(null), 3200);
  };

  const handleImportNetworkFile = async (file: File) => {
    try {
      const text = await file.text();
      const imported = parseImportedNetworkJson(text);
      recordHistory();
      setTopologyName(imported.name);
      setNodes(imported.nodes);
      setLinks(imported.links);
      setGlobalNoise(imported.globalNoise);
      setProtocol(imported.protocol);
      setRoutingAlgorithm(imported.routingAlgorithm);
      setQueueAlgorithm(imported.queueAlgorithm);
      setSelectedNodeId(null);
      setSelectedLinkId(null);
      engineRef.current.reset();
      setNotice({
        type: 'ok',
        text: `Imported "${imported.name}" (${imported.nodes.length} nodes, ${imported.links.length} links).`,
      });
      window.setTimeout(() => setNotice(null), 3600);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to import topology JSON.';
      setNotice({ type: 'err', text: msg });
      window.setTimeout(() => setNotice(null), 4500);
      throw err;
    }
  };

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId]
  );

  const selectedLink = useMemo(
    () => links.find((l) => l.id === selectedLinkId) ?? null,
    [links, selectedLinkId]
  );

  const selectedNodeRoutes = useMemo(() => {
    if (!selectedNode) return [];
    return computeRoutingTableForNode(
      selectedNode.id,
      nodes,
      links,
      routingAlgorithm,
      globalNoise,
      engineRef.current.seqEpoch
    );
  }, [selectedNode, nodes, links, routingAlgorithm, globalNoise]);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#14192b] select-none">
      {/* Dedicated WebGL Mount Container */}
      <div
        ref={canvasMountRef}
        className="absolute inset-0 w-full h-full"
      />

      {/* WebGL Context Lost Fallback */}
      {contextLost && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#14192b]/95">
          <div className="p-6 bg-[#1a2035] border border-[#2f3a5f] rounded-xl text-center space-y-3">
            <h2 className="text-base font-semibold text-white">
              3D Graphics Context Suspended
            </h2>
            <p className="text-xs text-slate-400">
              WebGL context was interrupted. Reload to resume the 3D laboratory.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-lg cursor-pointer"
            >
              Restore Scene
            </button>
          </div>
        </div>
      )}

      {/* Projected 2D Semantic Node Labels */}
      <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
        {nodes.map((node) => (
          <div
            key={node.id}
            ref={(el) => {
              if (el) labelRefs.current.set(node.id, el);
              else labelRefs.current.delete(node.id);
            }}
            style={{ left: 0, top: 0, opacity: 0 }}
            className="absolute px-2 py-0.5 rounded bg-[#14192b]/90 border border-[#2c3759] text-center whitespace-nowrap"
          >
            <div className="text-[11px] font-semibold text-slate-100 leading-tight">
              {node.label}
              {node.failed ? ' · Offline' : ''}
            </div>
            <div className="text-[10px] text-slate-400 font-mono-tabular leading-tight">
              {node.ip}
            </div>
          </div>
        ))}
      </div>

      {/* Minimal Top-Left Topology Context (Unboxed clean text) */}
      <div className="pointer-events-none fixed top-14 left-6 z-10">
        <div className="text-[11px] font-medium text-slate-400">
          Live Topology
        </div>
        <h1 className="text-lg font-semibold text-slate-100 tracking-tight">
          {topologyName}
        </h1>
        {notice && (
          <div
            className={`mt-1.5 px-2.5 py-1 rounded text-xs font-medium border ${
              notice.type === 'ok'
                ? 'bg-[#172536] border-emerald-700 text-emerald-300'
                : 'bg-[#2a1721] border-rose-700 text-rose-300'
            }`}
          >
            {notice.text}
          </div>
        )}
      </div>

      <TopBar
        cameraPreset={cameraPreset}
        onSelectCamera={handleSelectCamera}
        inspectorOpen={inspectorOpen}
        onToggleInspector={() => setInspectorOpen((p) => !p)}
        onOpenTopologies={() => setTopologiesOpen(true)}
        running={running}
        onToggleRunning={() => setRunning((r) => !r)}
      />

      <BottomDock
        collapsed={dockCollapsed}
        onToggleCollapse={() => setDockCollapsed((c) => !c)}
        activeTab={dockTab}
        onChangeTab={setDockTab}
        stats={stats}
        globalNoise={globalNoise}
        onChangeNoise={(val) => {
          recordHistory('noise');
          setGlobalNoise(val);
        }}
        protocol={protocol}
        onChangeProtocol={(p) => {
          recordHistory();
          setProtocol(p);
        }}
        routingAlgorithm={routingAlgorithm}
        onChangeRouting={(algo) => {
          recordHistory();
          setRoutingAlgorithm(algo);
          engineRef.current.aodvRouteCache.clear();
        }}
        queueAlgorithm={queueAlgorithm}
        onChangeQueue={(q) => {
          recordHistory();
          setQueueAlgorithm(q);
        }}
        onStartTcpHandshake={handleStartTcpHandshake}
        onSendBurst={handleSendBurst}
        onInjectFailure={handleInjectFailure}
        onResetNetwork={handleResetNetwork}
        linkConnectSourceId={linkConnectSourceId}
        onToggleConnectMode={() =>
          setLinkConnectSourceId((prev) =>
            prev === null ? '__PENDING__' : null
          )
        }
        newLinkMedium={newLinkMedium}
        onChangeNewLinkMedium={setNewLinkMedium}
        newLinkTransferMode={newLinkTransferMode}
        onChangeNewLinkTransferMode={setNewLinkTransferMode}
        newLinkConnectionType={newLinkConnectionType}
        onChangeNewLinkConnectionType={setNewLinkConnectionType}
        onAddDevice={(type) => addDeviceAt(type)}
        selectedNode={selectedNode}
        selectedLink={selectedLink}
        selectedNodeRoutes={selectedNodeRoutes}
        onUpdateNode={(id, patch) => {
          recordHistory(`node:${id}`);
          setNodes((prev) =>
            prev.map((n) => (n.id === id ? { ...n, ...patch } : n))
          );
          engineRef.current.aodvRouteCache.clear();
        }}
        onDeleteNode={(id) => {
          recordHistory();
          setNodes((prev) => prev.filter((n) => n.id !== id));
          setLinks((prev) =>
            prev.filter((l) => l.sourceId !== id && l.targetId !== id)
          );
          setSelectedNodeId(null);
        }}
        onUpdateLink={(id, patch) => {
          recordHistory(`link:${id}`);
          setLinks((prev) =>
            prev.map((l) => (l.id === id ? { ...l, ...patch } : l))
          );
          engineRef.current.aodvRouteCache.clear();
        }}
        onDeleteLink={(id) => {
          recordHistory();
          setLinks((prev) => prev.filter((l) => l.id !== id));
          setSelectedLinkId(null);
        }}
        comparisonRows={comparisonRows}
        onRunComparison={runComparison}
        onExportNetwork={handleExportNetwork}
        onImportNetworkFile={(file) => {
          void handleImportNetworkFile(file).catch(() => {});
        }}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={handleUndo}
        onRedo={handleRedo}
      />

      <InspectorDrawer
        open={inspectorOpen}
        onClose={() => setInspectorOpen(false)}
        logs={packetLogs}
        selectedHeader={selectedHeader}
        onSelectHeader={setSelectedHeader}
      />

      <TopologyModal
        open={topologiesOpen}
        onClose={() => setTopologiesOpen(false)}
        user={user}
        currentSnapshot={{
          name: topologyName,
          globalNoise,
          routingAlgorithm,
          queueAlgorithm,
          protocol,
          nodes,
          links,
        }}
        onLoadPreset={handleLoadPreset}
        onLoadSaved={handleLoadSaved}
        onExportNetwork={handleExportNetwork}
        onImportNetworkFile={handleImportNetworkFile}
      />
    </div>
  );
}

export default function App() {
  return (
    <LabErrorBoundary>
      <NetLabApp />
    </LabErrorBoundary>
  );
}
