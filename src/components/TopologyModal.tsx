import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  deleteUserTopology,
  listUserTopologies,
  SavedTopologyRecord,
  saveUserTopology,
  signInWithGoogle,
  signOutUser,
} from '../lib/firebase';
import { TOPOLOGY_PRESETS } from '../sim/presets';
import {
  NetworkLink,
  NetworkNode,
  ProtocolType,
  QueueAlgorithm,
  RoutingAlgorithm,
  TopologyPreset,
} from '../sim/types';
import { Cloud, Download, LogIn, LogOut, Trash2, Upload, X } from 'lucide-react';

interface TopologyModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  currentSnapshot: {
    name: string;
    globalNoise: number;
    routingAlgorithm: RoutingAlgorithm;
    queueAlgorithm: QueueAlgorithm;
    protocol: ProtocolType;
    nodes: NetworkNode[];
    links: NetworkLink[];
  };
  onLoadPreset: (preset: TopologyPreset) => void;
  onLoadSaved: (record: SavedTopologyRecord) => void;
  onExportNetwork: () => void;
  onImportNetworkFile: (file: File) => Promise<void>;
}

export const TopologyModal: React.FC<TopologyModalProps> = ({
  open,
  onClose,
  user,
  currentSnapshot,
  onLoadPreset,
  onLoadSaved,
  onExportNetwork,
  onImportNetworkFile,
}) => {
  const [savedList, setSavedList] = useState<SavedTopologyRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [saveName, setSaveName] = useState(currentSnapshot.name);
  const [saveDesc, setSaveDesc] = useState('Custom 3D laboratory topology');
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSaveName(currentSnapshot.name);
  }, [currentSnapshot.name]);

  useEffect(() => {
    if (!open || !user) {
      setSavedList([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    listUserTopologies(user.uid)
      .then((rows) => {
        if (!cancelled) setSavedList(rows);
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Failed to load topologies.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, user]);

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await saveUserTopology({
        name: saveName,
        description: saveDesc,
        globalNoise: currentSnapshot.globalNoise,
        routingAlgorithm: currentSnapshot.routingAlgorithm,
        queueAlgorithm: currentSnapshot.queueAlgorithm,
        protocol: currentSnapshot.protocol,
        nodes: currentSnapshot.nodes,
        links: currentSnapshot.links,
      });
      const updated = await listUserTopologies(user.uid);
      setSavedList(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save topology.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!user) return;
    try {
      await deleteUserTopology(id);
      setSavedList((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete topology.');
    }
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-2xl bg-[#191f34] border border-[#313c63] rounded-xl shadow-2xl overflow-hidden max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#151a2d] border-b border-[#2b3556]">
          <h2 className="text-base font-semibold text-white">
            Network Topologies
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto">
          {/* Built-in Presets */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-400">
              Laboratory Scenarios
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {TOPOLOGY_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    onLoadPreset(preset);
                    onClose();
                  }}
                  className="text-left p-3 bg-[#222a47] hover:bg-[#2a3458] border border-[#333f68] rounded-lg transition-colors cursor-pointer"
                >
                  <div className="text-sm font-semibold text-white">
                    {preset.name}
                  </div>
                  <div className="text-xs text-slate-400 mt-1 line-clamp-2">
                    {preset.description}
                  </div>
                  <div className="text-[11px] text-indigo-300 font-mono-tabular mt-2">
                    {preset.nodes.length} nodes · {preset.links.length} links · {preset.routingAlgorithm}
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* Local JSON Import / Export */}
          <section className="space-y-2.5 pt-2 border-t border-[#2a3354]">
            <h3 className="text-xs font-semibold text-slate-300">
              Export & Import Network File (.json)
            </h3>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onExportNetwork}
                className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-[#232b47] hover:bg-[#2d385c] border border-[#36426b] text-slate-100 rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-indigo-300" />
                Export Current Network
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Import Network JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setErrorMsg(null);
                  setImportStatus(null);
                  try {
                    await onImportNetworkFile(file);
                    setImportStatus(`Imported "${file.name}" successfully.`);
                    onClose();
                  } catch (err) {
                    setErrorMsg(
                      err instanceof Error ? err.message : 'Failed to import network.'
                    );
                  } finally {
                    e.target.value = '';
                  }
                }}
              />
              {importStatus && (
                <span className="text-xs text-emerald-400">{importStatus}</span>
              )}
            </div>
          </section>

          {/* Cloud Saved Topologies */}
          <section className="space-y-3 pt-2 border-t border-[#2a3354]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cloud className="w-4 h-4 text-indigo-400" />
                <h3 className="text-xs font-semibold text-slate-300">
                  Saved Cloud Topologies
                </h3>
              </div>
              {user ? (
                <div className="flex items-center gap-3 text-xs text-slate-400">
                  <span>{user.email}</span>
                  <button
                    type="button"
                    onClick={() => void signOutUser()}
                    className="flex items-center gap-1 text-slate-300 hover:text-white cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign out
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded-md cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Sign in with Google
                </button>
              )}
            </div>

            {errorMsg && (
              <div className="p-2.5 text-xs text-rose-300 bg-rose-950/60 border border-rose-800 rounded-md">
                {errorMsg}
              </div>
            )}

            {user && (
              <>
                <form onSubmit={handleSave} className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={saveName}
                    onChange={(e) => setSaveName(e.target.value)}
                    placeholder="Topology name"
                    className="flex-1 min-w-[180px] bg-[#14192b] border border-[#313c63] rounded-md px-3 py-1.5 text-xs text-white outline-none"
                  />
                  <input
                    type="text"
                    maxLength={240}
                    value={saveDesc}
                    onChange={(e) => setSaveDesc(e.target.value)}
                    placeholder="Short description"
                    className="flex-1 min-w-[180px] bg-[#14192b] border border-[#313c63] rounded-md px-3 py-1.5 text-xs text-white outline-none"
                  />
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-md cursor-pointer whitespace-nowrap"
                  >
                    {saving ? 'Saving...' : 'Save Current'}
                  </button>
                </form>

                {loading ? (
                  <div className="text-xs text-slate-400 py-3">
                    Loading saved topologies...
                  </div>
                ) : savedList.length === 0 ? (
                  <div className="text-xs text-slate-400 py-3">
                    No saved topologies yet. Configure a network and save it above.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {savedList.map((rec) => (
                      <div
                        key={rec.id}
                        className="flex items-center justify-between gap-3 p-3 bg-[#222a47] border border-[#313c63] rounded-lg"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onLoadSaved(rec);
                            onClose();
                          }}
                          className="flex-1 text-left cursor-pointer"
                        >
                          <div className="text-sm font-semibold text-white">
                            {rec.name}
                          </div>
                          <div className="text-xs text-slate-400 font-mono-tabular mt-0.5">
                            {rec.nodes.length} nodes · {rec.links.length} links · {rec.routingAlgorithm} · {rec.protocol}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(rec.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-400 cursor-pointer"
                          title="Delete topology"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
