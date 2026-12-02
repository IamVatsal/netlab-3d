import React from 'react';
import { PacketHeader, PacketLogEntry } from '../sim/types';
import { X } from 'lucide-react';

interface InspectorDrawerProps {
  open: boolean;
  onClose: () => void;
  logs: PacketLogEntry[];
  selectedHeader: PacketHeader | null;
  onSelectHeader: (header: PacketHeader) => void;
}

export const InspectorDrawer: React.FC<InspectorDrawerProps> = ({
  open,
  onClose,
  logs,
  selectedHeader,
  onSelectHeader,
}) => {
  if (!open) return null;

  const active = selectedHeader ?? logs[0]?.header ?? null;

  return (
    <aside className="fixed top-14 right-4 bottom-24 z-20 w-[min(410px,92vw)] bg-[#191f34] border border-[#2f3a5f] rounded-xl shadow-2xl flex flex-col overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 bg-[#151a2d] border-b border-[#2a3354]">
        <h3 className="text-sm font-semibold text-white">
          Packet Header Inspector
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
          aria-label="Close inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Selected Packet Header Breakdown */}
      <div className="p-4 border-b border-[#2a3354] space-y-3 overflow-y-auto max-h-[52%]">
        {active ? (
          <>
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono-tabular font-semibold text-indigo-300">
                {active.packetId} · {active.kind}
              </span>
              <span className="font-mono-tabular text-slate-400">
                {active.sizeBytes} bytes
              </span>
            </div>

            {/* L2 Ethernet Header */}
            <div className="bg-[#13182a] border border-[#273052] rounded-lg p-2.5 space-y-1 overflow-x-auto">
              <div className="text-[11px] font-semibold text-slate-400">
                Layer 2 · Data Link Frame
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs font-mono-tabular text-slate-200">
                <div className="truncate">Src MAC: {active.srcMac}</div>
                <div className="truncate">Dst MAC: {active.dstMac}</div>
              </div>
            </div>

            {/* L3 IPv4 / Routing Header */}
            <div className="bg-[#13182a] border border-[#273052] rounded-lg p-2.5 space-y-1 overflow-x-auto">
              <div className="text-[11px] font-semibold text-slate-400">
                Layer 3 · IPv4 & Routing ({active.routingAlgorithm})
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-xs font-mono-tabular text-slate-200">
                <div>Src IP: {active.srcIp}</div>
                <div>Dst IP: {active.dstIp}</div>
                <div>TTL: {active.ttl}</div>
                <div>Queue: {active.queueAlgorithm}</div>
              </div>
              {active.sourceRoute && active.sourceRoute.length > 0 && (
                <div className="text-[11px] font-mono-tabular text-sky-300 pt-1 whitespace-nowrap overflow-x-auto">
                  DSR Route: {active.sourceRoute.join(' → ')}
                </div>
              )}
            </div>

            {/* L4 Transport Header */}
            <div className="bg-[#13182a] border border-[#273052] rounded-lg p-2.5 space-y-1">
              <div className="text-[11px] font-semibold text-slate-400">
                Layer 4 · {active.protocol} Segment
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-xs font-mono-tabular text-slate-200">
                <div>Src Port: {active.srcPort}</div>
                <div>Dst Port: {active.dstPort}</div>
                <div>Seq: {active.seq}</div>
                <div>Ack: {active.ack}</div>
                <div>Window: {active.windowSize}</div>
                <div>Flags: {active.flags.join(', ')}</div>
              </div>
              <div className="text-[11px] text-slate-400 pt-1">
                Payload: {active.payloadSummary}
              </div>
            </div>
          </>
        ) : (
          <p className="text-xs text-slate-400">
            Click any flying packet in 3D or select a captured frame below to dissect headers.
          </p>
        )}
      </div>

      {/* Live Packet Capture Log */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#232b47]">
        {logs.map((entry) => {
          const isOk = entry.outcome === 'DELIVERED';
          return (
            <button
              key={entry.id + entry.timestampMs}
              type="button"
              onClick={() => onSelectHeader(entry.header)}
              className="w-full text-left px-4 py-2 hover:bg-[#222a47] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-mono-tabular">
                <span className="font-semibold text-slate-100">
                  {entry.header.packetId} · {entry.header.kind}
                </span>
                <span className={isOk ? 'text-emerald-400' : 'text-rose-400'}>
                  {entry.outcome}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-400 mt-0.5">
                <span className="truncate pr-2">{entry.note}</span>
                <span className="font-mono-tabular shrink-0">
                  {entry.totalDelayMs} ms
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </aside>
  );
};
