import React, { useState } from 'react';
import {
  AlgorithmComparisonRow,
  ConnectionType,
  DEVICE_CATALOG,
  DeviceType,
  MediumType,
  NetworkLink,
  NetworkNode,
  ProtocolType,
  QueueAlgorithm,
  RoutingAlgorithm,
  RoutingTableEntry,
  SimulationStats,
  TransferMode,
} from '../sim/types';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Link2,
  Plus,
  Redo2,
  RotateCcw,
  Send,
  ShieldAlert,
  Trash2,
  Undo2,
  Upload,
  Zap,
} from 'lucide-react';

export type DockTab = 'lab' | 'devices' | 'selected' | 'compare';

interface BottomDockProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  activeTab: DockTab;
  onChangeTab: (tab: DockTab) => void;
  stats: SimulationStats;
  globalNoise: number;
  onChangeNoise: (val: number) => void;
  protocol: ProtocolType;
  onChangeProtocol: (p: ProtocolType) => void;
  routingAlgorithm: RoutingAlgorithm;
  onChangeRouting: (r: RoutingAlgorithm) => void;
  queueAlgorithm: QueueAlgorithm;
  onChangeQueue: (q: QueueAlgorithm) => void;
  onStartTcpHandshake: () => void;
  onSendBurst: () => void;
  onInjectFailure: () => void;
  onResetNetwork: () => void;
  // Devices & links
  linkConnectSourceId: string | null;
  onToggleConnectMode: () => void;
  newLinkMedium: MediumType;
  onChangeNewLinkMedium: (m: MediumType) => void;
  newLinkTransferMode: TransferMode;
  onChangeNewLinkTransferMode: (t: TransferMode) => void;
  newLinkConnectionType: ConnectionType;
  onChangeNewLinkConnectionType: (c: ConnectionType) => void;
  onAddDevice: (type: DeviceType) => void;
  // Selected node or link
  selectedNode: NetworkNode | null;
  selectedLink: NetworkLink | null;
  selectedNodeRoutes: RoutingTableEntry[];
  onUpdateNode: (id: string, patch: Partial<NetworkNode>) => void;
  onDeleteNode: (id: string) => void;
  onUpdateLink: (id: string, patch: Partial<NetworkLink>) => void;
  onDeleteLink: (id: string) => void;
  // Algorithm comparison & I/O & History
  comparisonRows: AlgorithmComparisonRow[];
  onRunComparison: () => void;
  onExportNetwork: () => void;
  onImportNetworkFile: (file: File) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}

export const BottomDock: React.FC<BottomDockProps> = ({
  collapsed,
  onToggleCollapse,
  activeTab,
  onChangeTab,
  stats,
  globalNoise,
  onChangeNoise,
  protocol,
  onChangeProtocol,
  routingAlgorithm,
  onChangeRouting,
  queueAlgorithm,
  onChangeQueue,
  onStartTcpHandshake,
  onSendBurst,
  onInjectFailure,
  onResetNetwork,
  linkConnectSourceId,
  onToggleConnectMode,
  newLinkMedium,
  onChangeNewLinkMedium,
  newLinkTransferMode,
  onChangeNewLinkTransferMode,
  newLinkConnectionType,
  onChangeNewLinkConnectionType,
  onAddDevice,
  selectedNode,
  selectedLink,
  selectedNodeRoutes,
  onUpdateNode,
  onDeleteNode,
  onUpdateLink,
  onDeleteLink,
  comparisonRows,
  onRunComparison,
  onExportNetwork,
  onImportNetworkFile,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}) => {
  const [deviceFilter, setDeviceFilter] = useState<'all' | 'node' | 'network'>('all');
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const filteredDevices = DEVICE_CATALOG.filter(
    (d) => deviceFilter === 'all' || d.category === deviceFilter
  );

  return (
    <div
      className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-20 w-[min(940px,95vw)] transition-transform duration-200 ease-out ${
        collapsed ? 'translate-y-[calc(100%-10px)]' : 'translate-y-0'
      }`}
    >
      {/* Collapse handle */}
      <div className="flex justify-center">
        <button
          type="button"
          onClick={onToggleCollapse}
          className="flex items-center gap-1.5 px-4 py-1 text-xs font-medium text-slate-200 bg-[#1a2035] border border-b-0 border-[#2f3a5f] rounded-t-lg hover:text-white cursor-pointer whitespace-nowrap"
        >
          {collapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              Show Controls
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              Hide Controls
            </>
          )}
        </button>
      </div>

      {/* Main Dock Surface (Solid dark indigo, zero backdrop-filter over WebGL) */}
      <div className="bg-[#1a2035] border border-[#2f3a5f] rounded-xl shadow-2xl overflow-hidden">
        {/* Compact Tab Strip + Live Numeric Summary */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 px-3 sm:px-4 py-2 bg-[#161b2e] border-b border-[#283254] min-w-0">
          <div className="flex items-center gap-1 w-full md:w-auto min-w-0 overflow-x-auto touch-pan-x touch-pan-y pb-0.5 md:pb-0">
            {(
              [
                ['lab', 'Simulation'],
                ['devices', 'Devices & Links'],
                ['selected', selectedNode ? `Node: ${selectedNode.label}` : selectedLink ? 'Selected Link' : 'Inspector'],
                ['compare', 'Compare Routing'],
              ] as [DockTab, string][]
            ).map(([tabKey, label]) => (
              <button
                key={tabKey}
                type="button"
                onClick={() => onChangeTab(tabKey)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === tabKey
                    ? 'bg-indigo-500 text-white'
                    : 'text-slate-300 hover:text-white hover:bg-[#232b47]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2.5 w-full md:w-auto min-w-0">
            {/* Undo / Redo */}
            <div className="flex items-center gap-1 border-r border-[#2b3556] pr-2.5 shrink-0">
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-[#232b47] disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
                title="Undo (Ctrl+Z)"
                aria-label="Undo"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onRedo}
                disabled={!canRedo}
                className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-[#232b47] disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
                title="Redo (Ctrl+Y)"
                aria-label="Redo"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Unboxed clean tabular metrics (horizontally scrollable on narrow screens) */}
            <div className="flex items-center gap-2.5 text-xs text-slate-300 font-mono-tabular whitespace-nowrap min-w-0 flex-1 md:flex-initial overflow-x-auto touch-pan-x touch-pan-y pb-0.5 md:pb-0 pr-1">
              <span className="shrink-0">
                Success <strong className="text-emerald-400">{stats.successRatePct}%</strong>
              </span>
              <span aria-hidden="true" className="text-slate-600 shrink-0">·</span>
              <span className="shrink-0">
                Sent <strong className="text-slate-100">{stats.packetsSent}</strong>
              </span>
              <span aria-hidden="true" className="text-slate-600 shrink-0">·</span>
              <span className="shrink-0">
                Delay <strong className="text-sky-300">{stats.avgDelayMs} ms</strong>
              </span>
              <span aria-hidden="true" className="text-slate-600 shrink-0">·</span>
              <span className="shrink-0">
                Paths <strong className="text-emerald-400">{stats.healthyLinks}/{stats.totalLinks}</strong>
              </span>
            </div>
          </div>
        </div>

        {/* Dock Body */}
        <div className="p-3.5 max-h-[240px] overflow-y-auto overflow-x-auto touch-pan-x touch-pan-y min-w-0">
          {activeTab === 'lab' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
              {/* Noise Slider */}
              <div className="md:col-span-4 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-200">Signal noise</span>
                  <span className="font-mono-tabular font-semibold text-indigo-300">
                    {globalNoise}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={80}
                  value={globalNoise}
                  onChange={(e) => onChangeNoise(Number(e.target.value))}
                  className="w-full net-slider"
                />
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>Stable</span>
                  <span>Unreliable</span>
                </div>
              </div>

              {/* Protocol, Routing, Queue Selectors */}
              <div className="md:col-span-5 grid grid-cols-1 sm:grid-cols-3 gap-2 min-w-0">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Transport
                  </label>
                  <select
                    value={protocol}
                    onChange={(e) => onChangeProtocol(e.target.value as ProtocolType)}
                    className="w-full bg-[#242c49] border border-[#36426b] rounded-md px-2 py-1.5 text-xs text-slate-100 outline-none"
                  >
                    <option value="TCP">TCP (Reliable)</option>
                    <option value="UDP">UDP (Datagram)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Routing
                  </label>
                  <select
                    value={routingAlgorithm}
                    onChange={(e) => onChangeRouting(e.target.value as RoutingAlgorithm)}
                    className="w-full bg-[#242c49] border border-[#36426b] rounded-md px-2 py-1.5 text-xs text-slate-100 outline-none"
                  >
                    <option value="DIJKSTRA">OSPF / Dijkstra</option>
                    <option value="DSDV">DSDV (Vector)</option>
                    <option value="AODV">AODV (Reactive)</option>
                    <option value="DSR">DSR (Source)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Queue
                  </label>
                  <select
                    value={queueAlgorithm}
                    onChange={(e) => onChangeQueue(e.target.value as QueueAlgorithm)}
                    className="w-full bg-[#242c49] border border-[#36426b] rounded-md px-2 py-1.5 text-xs text-slate-100 outline-none"
                  >
                    <option value="DROPTAIL">DropTail</option>
                    <option value="RED">RED</option>
                    <option value="FQ">Fair Queuing</option>
                  </select>
                </div>
              </div>

              {/* Actions */}
              <div className="md:col-span-3 flex flex-wrap gap-1.5 justify-start md:justify-end min-w-0">
                <button
                  type="button"
                  onClick={onStartTcpHandshake}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-md cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  TCP Handshake
                </button>
                <button
                  type="button"
                  onClick={onSendBurst}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-md cursor-pointer whitespace-nowrap"
                >
                  <Zap className="w-3.5 h-3.5" />
                  Burst
                </button>
                <button
                  type="button"
                  onClick={onInjectFailure}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-amber-600 hover:bg-amber-500 text-white rounded-md cursor-pointer whitespace-nowrap"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Fail Link
                </button>
                <button
                  type="button"
                  onClick={onResetNetwork}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#27304f] hover:bg-[#333f66] text-slate-200 rounded-md cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset
                </button>
                <button
                  type="button"
                  onClick={onExportNetwork}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#27304f] hover:bg-[#333f66] text-slate-200 rounded-md cursor-pointer whitespace-nowrap"
                  title="Export network as JSON"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#27304f] hover:bg-[#333f66] text-slate-200 rounded-md cursor-pointer whitespace-nowrap"
                  title="Import network from JSON file"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      onImportNetworkFile(file);
                      e.target.value = '';
                    }
                  }}
                />
              </div>
            </div>
          )}

          {activeTab === 'devices' && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 bg-[#14192b] p-0.5 rounded-md">
                  {(['all', 'network', 'node'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setDeviceFilter(f)}
                      className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer capitalize ${
                        deviceFilter === f
                          ? 'bg-[#2a3457] text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {f === 'all' ? 'All Devices' : f === 'network' ? 'Network' : 'Endpoints'}
                    </button>
                  ))}
                </div>

                {/* Link builder bar */}
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={newLinkMedium}
                    onChange={(e) => onChangeNewLinkMedium(e.target.value as MediumType)}
                    className="bg-[#242c49] border border-[#36426b] rounded px-2 py-1 text-xs text-slate-200"
                  >
                    <option value="WIRED">Wired</option>
                    <option value="WIRELESS">Wireless</option>
                  </select>
                  <select
                    value={newLinkTransferMode}
                    onChange={(e) =>
                      onChangeNewLinkTransferMode(e.target.value as TransferMode)
                    }
                    className="bg-[#242c49] border border-[#36426b] rounded px-2 py-1 text-xs text-slate-200"
                  >
                    <option value="FULL_DUPLEX">Full-Duplex</option>
                    <option value="HALF_DUPLEX">Half-Duplex</option>
                    <option value="SIMPLEX">Simplex</option>
                  </select>
                  <select
                    value={newLinkConnectionType}
                    onChange={(e) =>
                      onChangeNewLinkConnectionType(e.target.value as ConnectionType)
                    }
                    className="bg-[#242c49] border border-[#36426b] rounded px-2 py-1 text-xs text-slate-200"
                  >
                    <option value="POINT_TO_POINT">Point-to-Point</option>
                    <option value="MULTIPOINT">Multipoint</option>
                  </select>
                  <button
                    type="button"
                    onClick={onToggleConnectMode}
                    className={`flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded cursor-pointer whitespace-nowrap ${
                      linkConnectSourceId !== null
                        ? 'bg-emerald-600 text-white'
                        : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                    }`}
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    {linkConnectSourceId === '__PENDING__'
                      ? 'Click Source Node'
                      : linkConnectSourceId
                      ? 'Click Target Node'
                      : 'Connect Nodes'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-1.5">
                {filteredDevices.map((dev) => (
                  <button
                    key={dev.type}
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('application/netlab-device', dev.type);
                    }}
                    onClick={() => onAddDevice(dev.type)}
                    className="flex items-center justify-between gap-1.5 px-2.5 py-2 text-left bg-[#232b47] hover:bg-[#2d385c] border border-[#333f66] rounded-lg transition-colors cursor-grab active:cursor-grabbing"
                    title={`Drag onto 3D floor or click to add ${dev.label}`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        {dev.label}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {dev.subtitle}
                      </div>
                    </div>
                    <Plus className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'selected' && (
            <div>
              {selectedNode ? (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                  <div className="md:col-span-6 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-200 capitalize">
                        {selectedNode.type} Configuration
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateNode(selectedNode.id, {
                              failed: !selectedNode.failed,
                            })
                          }
                          className={`px-2.5 py-1 text-xs font-semibold rounded cursor-pointer ${
                            selectedNode.failed
                              ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                              : 'bg-rose-600 hover:bg-rose-500 text-white'
                          }`}
                        >
                          {selectedNode.failed ? 'Restore Node' : 'Fail Node'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteNode(selectedNode.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-400 bg-[#232b47] rounded cursor-pointer"
                          title="Remove node"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Editable Name, IP, and MAC */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">
                          Device Name
                        </label>
                        <input
                          type="text"
                          maxLength={40}
                          value={selectedNode.label}
                          onChange={(e) =>
                            onUpdateNode(selectedNode.id, {
                              label: e.target.value,
                            })
                          }
                          className="w-full bg-[#14192b] border border-[#36426b] focus:border-indigo-400 rounded px-2 py-1 text-xs text-white outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">
                          IP Address
                        </label>
                        <input
                          type="text"
                          maxLength={39}
                          value={selectedNode.ip}
                          onChange={(e) =>
                            onUpdateNode(selectedNode.id, {
                              ip: e.target.value,
                              subtitle: e.target.value,
                            })
                          }
                          className="w-full bg-[#14192b] border border-[#36426b] focus:border-indigo-400 rounded px-2 py-1 text-xs font-mono-tabular text-white outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">
                          MAC Address
                        </label>
                        <input
                          type="text"
                          maxLength={23}
                          value={selectedNode.mac}
                          onChange={(e) =>
                            onUpdateNode(selectedNode.id, {
                              mac: e.target.value,
                            })
                          }
                          className="w-full bg-[#14192b] border border-[#36426b] focus:border-indigo-400 rounded px-2 py-1 text-xs font-mono-tabular text-white outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">
                          Max Queue ({selectedNode.maxQueueSize} pkts)
                        </label>
                        <input
                          type="range"
                          min={2}
                          max={24}
                          value={selectedNode.maxQueueSize}
                          onChange={(e) =>
                            onUpdateNode(selectedNode.id, {
                              maxQueueSize: Number(e.target.value),
                            })
                          }
                          className="w-full net-slider"
                        />
                      </div>
                      <div className="flex items-end">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateNode(selectedNode.id, {
                              mobile: !selectedNode.mobile,
                            })
                          }
                          className={`w-full px-2.5 py-1.5 text-xs font-medium rounded border cursor-pointer ${
                            selectedNode.mobile
                              ? 'bg-indigo-600 border-indigo-400 text-white'
                              : 'bg-[#232b47] border-[#36426b] text-slate-300'
                          }`}
                        >
                          {selectedNode.mobile ? 'Mobile Roaming: On' : 'Mobile Roaming: Off'}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Node Routing Table */}
                  <div className="md:col-span-6 min-w-0">
                    <div className="text-[11px] font-medium text-slate-400 mb-1">
                      Routing Table ({routingAlgorithm})
                    </div>
                    <div className="bg-[#14192b] border border-[#2a3354] rounded-lg overflow-x-auto overflow-y-auto touch-pan-x touch-pan-y max-h-[115px]">
                      <table className="w-full min-w-[400px] text-left text-xs font-mono-tabular whitespace-nowrap">
                        <thead className="bg-[#1b223a] text-slate-400">
                          <tr>
                            <th className="px-2.5 py-1 font-medium">Destination</th>
                            <th className="px-2.5 py-1 font-medium">Next Hop</th>
                            <th className="px-2.5 py-1 font-medium">Hops</th>
                            <th className="px-2.5 py-1 font-medium">Cost</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#232b47] text-slate-200">
                          {selectedNodeRoutes.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="px-2.5 py-2 text-slate-500">
                                No reachable destinations
                              </td>
                            </tr>
                          ) : (
                            selectedNodeRoutes.map((r) => (
                              <tr key={r.destinationId}>
                                <td className="px-2.5 py-1">{r.destinationIp}</td>
                                <td className="px-2.5 py-1 text-indigo-300">{r.nextHopLabel}</td>
                                <td className="px-2.5 py-1">{r.hopCount}</td>
                                <td className="px-2.5 py-1">{r.costMs} ms</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              ) : selectedLink ? (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                  <div className="md:col-span-3 space-y-1">
                    <div className="text-xs font-semibold text-white">
                      Link Configuration
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateLink(selectedLink.id, {
                            failed: !selectedLink.failed,
                          })
                        }
                        className={`px-3 py-1.5 text-xs font-semibold rounded cursor-pointer ${
                          selectedLink.failed
                            ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                            : 'bg-rose-600 hover:bg-rose-500 text-white'
                        }`}
                      >
                        {selectedLink.failed ? 'Restore Link' : 'Cut Link'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteLink(selectedLink.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-400 bg-[#232b47] rounded cursor-pointer"
                        title="Delete link"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="md:col-span-5 grid grid-cols-1 sm:grid-cols-3 gap-2 min-w-0">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Transfer Mode
                      </label>
                      <select
                        value={selectedLink.transferMode}
                        onChange={(e) =>
                          onUpdateLink(selectedLink.id, {
                            transferMode: e.target.value as TransferMode,
                          })
                        }
                        className="w-full bg-[#242c49] border border-[#36426b] rounded px-2 py-1.5 text-xs text-slate-100"
                      >
                        <option value="FULL_DUPLEX">Full-Duplex</option>
                        <option value="HALF_DUPLEX">Half-Duplex</option>
                        <option value="SIMPLEX">Simplex</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Medium
                      </label>
                      <select
                        value={selectedLink.medium}
                        onChange={(e) =>
                          onUpdateLink(selectedLink.id, {
                            medium: e.target.value as MediumType,
                          })
                        }
                        className="w-full bg-[#242c49] border border-[#36426b] rounded px-2 py-1.5 text-xs text-slate-100"
                      >
                        <option value="WIRED">Wired</option>
                        <option value="WIRELESS">Wireless</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Topology
                      </label>
                      <select
                        value={selectedLink.connectionType}
                        onChange={(e) =>
                          onUpdateLink(selectedLink.id, {
                            connectionType: e.target.value as ConnectionType,
                          })
                        }
                        className="w-full bg-[#242c49] border border-[#36426b] rounded px-2 py-1.5 text-xs text-slate-100"
                      >
                        <option value="POINT_TO_POINT">Point-to-Point</option>
                        <option value="MULTIPOINT">Multipoint</option>
                      </select>
                    </div>
                  </div>

                  <div className="md:col-span-4 grid grid-cols-2 gap-3">
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                        <span>Latency</span>
                        <span className="font-mono-tabular">{selectedLink.latencyMs} ms</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={120}
                        value={selectedLink.latencyMs}
                        onChange={(e) =>
                          onUpdateLink(selectedLink.id, {
                            latencyMs: Number(e.target.value),
                          })
                        }
                        className="w-full net-slider"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                        <span>Bandwidth</span>
                        <span className="font-mono-tabular">{selectedLink.bandwidthMbps} Mbps</span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={1000}
                        step={5}
                        value={selectedLink.bandwidthMbps}
                        onChange={(e) =>
                          onUpdateLink(selectedLink.id, {
                            bandwidthMbps: Number(e.target.value),
                          })
                        }
                        className="w-full net-slider"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-4 text-center text-xs text-slate-400">
                  Click any 3D device or network cable in the scene to inspect its routing table, transfer mode, latency, bandwidth, or inject a failure.
                </div>
              )}
            </div>
          )}

          {activeTab === 'compare' && (
            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-slate-300">
                  Benchmarking routing protocols on current topology ({protocol}, {queueAlgorithm}, {globalNoise}% noise)
                </span>
                <button
                  type="button"
                  onClick={onRunComparison}
                  className="px-3 py-1 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded cursor-pointer whitespace-nowrap shrink-0"
                >
                  Re-run Benchmark
                </button>
              </div>
              <div className="bg-[#14192b] border border-[#2a3354] rounded-lg overflow-x-auto touch-pan-x touch-pan-y max-w-full">
                <table className="w-full min-w-[560px] text-left text-xs font-mono-tabular whitespace-nowrap">
                  <thead className="bg-[#1b223a] text-slate-400">
                    <tr>
                      <th className="px-3 py-1.5 font-medium">Algorithm</th>
                      <th className="px-3 py-1.5 font-medium">Delivery Ratio</th>
                      <th className="px-3 py-1.5 font-medium">Avg Delay</th>
                      <th className="px-3 py-1.5 font-medium">Throughput</th>
                      <th className="px-3 py-1.5 font-medium">Avg Hops</th>
                      <th className="px-3 py-1.5 font-medium">Ctrl Overhead</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#232b47] text-slate-200">
                    {comparisonRows.map((row) => (
                      <tr
                        key={row.algorithm}
                        className={
                          row.algorithm === routingAlgorithm ? 'bg-indigo-950/50' : ''
                        }
                      >
                        <td className="px-3 py-1.5 font-semibold text-indigo-300">
                          {row.algorithm}
                        </td>
                        <td className="px-3 py-1.5">{row.deliveryPct}%</td>
                        <td className="px-3 py-1.5">{row.avgDelayMs} ms</td>
                        <td className="px-3 py-1.5">{row.throughputMbps} Mbps</td>
                        <td className="px-3 py-1.5">{row.avgHops}</td>
                        <td className="px-3 py-1.5">{row.controlOverhead} pkts</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
