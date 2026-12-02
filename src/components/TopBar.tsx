import React from 'react';
import { CameraPreset } from '../three/NetworkScene';
import { Play, Square } from 'lucide-react';

interface TopBarProps {
  cameraPreset: CameraPreset;
  onSelectCamera: (preset: CameraPreset) => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  onOpenTopologies: () => void;
  running: boolean;
  onToggleRunning: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  cameraPreset,
  onSelectCamera,
  inspectorOpen,
  onToggleInspector,
  onOpenTopologies,
  running,
  onToggleRunning,
}) => {
  return (
    <header className="fixed top-0 left-0 right-0 z-20 flex items-center justify-between gap-8 px-6 py-3 bg-[#151a2e]/95 border-b border-[#2b3556]">
      <span className="text-base font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
        NetLab 3D
      </span>

      <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300">
        <button
          type="button"
          onClick={() => onSelectCamera('isometric')}
          className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer pb-0.5 border-b-2 ${
            cameraPreset === 'isometric'
              ? 'text-white border-indigo-400'
              : 'border-transparent hover:text-white'
          }`}
        >
          3D Orbit
        </button>
        <button
          type="button"
          onClick={() => onSelectCamera('top')}
          className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer pb-0.5 border-b-2 ${
            cameraPreset === 'top'
              ? 'text-white border-indigo-400'
              : 'border-transparent hover:text-white'
          }`}
        >
          Schematic Top
        </button>
        <button
          type="button"
          onClick={() => onSelectCamera('front')}
          className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer pb-0.5 border-b-2 ${
            cameraPreset === 'front'
              ? 'text-white border-indigo-400'
              : 'border-transparent hover:text-white'
          }`}
        >
          Rack Front
        </button>
        <button
          type="button"
          onClick={onToggleInspector}
          className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer pb-0.5 border-b-2 ${
            inspectorOpen
              ? 'text-white border-indigo-400'
              : 'border-transparent hover:text-white'
          }`}
        >
          Packet Inspector
        </button>
        <button
          type="button"
          onClick={onOpenTopologies}
          className="whitespace-nowrap shrink-0 transition-colors cursor-pointer pb-0.5 border-b-2 border-transparent hover:text-white"
        >
          Topologies
        </button>
      </nav>

      <div className="flex items-center gap-3 shrink-0">
        <button
          type="button"
          onClick={onToggleRunning}
          className={`flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            running
              ? 'bg-rose-500 hover:bg-rose-600 text-white'
              : 'bg-indigo-500 hover:bg-indigo-600 text-white'
          }`}
        >
          {running ? (
            <>
              <Square className="w-3.5 h-3.5 fill-current" />
              Stop Simulation
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5 fill-current" />
              Start Simulation
            </>
          )}
        </button>
      </div>
    </header>
  );
};
