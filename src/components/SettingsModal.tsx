'use client';

import React, { useState, useEffect } from 'react';
import {
  X,
  CheckCircle2,
  Shield,
  HardDrive,
  Info,
  Server,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  autoSaveEnabled: boolean;
  onToggleAutoSave: (enabled: boolean) => void;
}

interface HealthData {
  success: boolean;
  storage?: {
    mode: 'sqlite' | 'memory';
    tempFilesCount: number;
    tempBytes: number;
  };
  engines?: {
    downloadWorker?: {
      backendUrlConfigured: boolean;
      available: boolean;
      status: string;
      mode: string;
      description: string;
    };
    ffmpeg?: {
      available: boolean;
      path: string | null;
    };
    localPython?: {
      available: boolean;
      ytDlpVersion?: string | null;
    };
  };
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  autoSaveEnabled,
  onToggleAutoSave,
}) => {
  const [health, setHealth] = useState<HealthData | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    async function loadHealth() {
      try {
        const res = await fetch('/api/health');
        const data = await res.json();
        if (!cancelled) {
          setHealth(data);
        }
      } catch {
        // Ignore
      }
    }

    void loadHealth();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await fetch('/api/health');
      const data = await res.json();
      setHealth(data);
    } catch {
      // Ignore
    } finally {
      setRefreshing(false);
    }
  };

  if (!isOpen) return null;

  const worker = health?.engines?.downloadWorker;
  const isLocalReady = worker?.mode === 'local_process' && worker.available;
  const isExternalHealthy = worker?.mode === 'external_worker' && worker.status === 'healthy';
  const isServerlessRestricted = worker?.mode === 'serverless_restricted';
  const isWorkerConfigured = Boolean(worker?.backendUrlConfigured);

  const engineLabel = isExternalHealthy
    ? 'Connected'
    : isLocalReady
    ? 'Local Ready'
    : isWorkerConfigured
    ? 'Offline'
    : health
    ? 'Serverless Direct'
    : 'Checking...';

  const engineSubtitle = isExternalHealthy
    ? 'Connected (FastAPI + FFmpeg worker)'
    : isLocalReady
    ? `Local Python${health?.engines?.localPython?.ytDlpVersion ? ` · yt-dlp ${health.engines.localPython.ytDlpVersion}` : ''}`
    : isWorkerConfigured
    ? `Worker unreachable (${worker?.status})`
    : health
    ? 'Direct MP4/M4A ready; add MEDIAVAULT_BACKEND_URL for 4K muxing'
    : 'Checking engine status...';

  const tempMb = health?.storage?.tempBytes
    ? `${(health.storage.tempBytes / (1024 * 1024)).toFixed(1)} MB`
    : '0 MB';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="System Status & Settings"
    >
      <div
        className="relative w-full max-w-md bg-[#181a20] border border-[#2e3240] rounded-2xl p-5 sm:p-6 text-[#f0f0f3] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-[#2a2e3b]">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-medium text-white">System Status & Settings</h3>
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={refreshing}
              className="text-[#9aa0a6] hover:text-white transition-colors cursor-pointer p-1 rounded-lg hover:bg-[#252833]"
              title="Refresh health check"
              aria-label="Refresh health check"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#9aa0a6] hover:text-white hover:bg-[#252833] transition-colors cursor-pointer"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content list */}
        <div className="mt-4 flex flex-col gap-3 text-sm">
          {/* Download Engine */}
          <div className="p-3 rounded-xl bg-[#20232c] border border-[#2e3240] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Server
                className={`w-4 h-4 shrink-0 ${
                  isExternalHealthy || isLocalReady
                    ? 'text-emerald-400'
                    : isWorkerConfigured
                    ? 'text-red-400'
                    : 'text-amber-400'
                }`}
              />
              <div className="min-w-0">
                <p className="font-medium text-white text-xs">Download Engine</p>
                <p className="text-[11px] text-[#9aa0a6] truncate">{engineSubtitle}</p>
              </div>
            </div>
            <span
              className={`text-[11px] font-mono shrink-0 ${
                isExternalHealthy || isLocalReady
                  ? 'text-emerald-400'
                  : isWorkerConfigured
                  ? 'text-red-400'
                  : 'text-amber-400'
              }`}
            >
              {engineLabel}
            </span>
          </div>

          {/* Stream Muxing & FFmpeg */}
          <div className="p-3 rounded-xl bg-[#20232c] border border-[#2e3240] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2
                className={`w-4 h-4 shrink-0 ${
                  isExternalHealthy || health?.engines?.ffmpeg?.available
                    ? 'text-emerald-400'
                    : 'text-amber-400'
                }`}
              />
              <div>
                <p className="font-medium text-white text-xs">FFmpeg Stream Multiplexing</p>
                <p className="text-[11px] text-[#9aa0a6]">DASH video + audio lossless muxing</p>
              </div>
            </div>
            <span
              className={`text-[11px] font-mono shrink-0 ${
                isExternalHealthy || health?.engines?.ffmpeg?.available
                  ? 'text-emerald-400'
                  : 'text-amber-400'
              }`}
            >
              {isExternalHealthy || health?.engines?.ffmpeg?.available ? 'Ready' : 'Missing'}
            </span>
          </div>

          {/* Database & temp cache */}
          <div className="p-3 rounded-xl bg-[#20232c] border border-[#2e3240] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <HardDrive className="w-4 h-4 text-[#8ab4f8] shrink-0" />
              <div>
                <p className="font-medium text-white text-xs">History & Temp Cache</p>
                <p className="text-[11px] text-[#9aa0a6]">
                  {health?.storage?.mode === 'sqlite' ? 'SQLite database' : 'Session memory'} ·{' '}
                  {health?.storage?.tempFilesCount ?? 0} temp files ({tempMb})
                </p>
              </div>
            </div>
            <span className="text-[11px] text-zinc-300 font-mono shrink-0">
              {health?.storage?.mode === 'sqlite' ? 'SQLite' : 'Active'}
            </span>
          </div>

          {/* Security status */}
          <div className="p-3 rounded-xl bg-[#20232c] border border-[#2e3240] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Shield className="w-4 h-4 text-[#8ab4f8] shrink-0" />
              <div>
                <p className="font-medium text-white text-xs">SSRF & Path Guard</p>
                <p className="text-[11px] text-[#9aa0a6]">Private IP, metadata & traversal protection</p>
              </div>
            </div>
            <span className="text-[11px] text-emerald-400 font-mono shrink-0">Enforced</span>
          </div>

          {/* Auto-save preference */}
          <div className="p-3 rounded-xl bg-[#20232c] border border-[#2e3240] flex items-center justify-between gap-3">
            <div>
              <p className="font-medium text-white text-xs">Auto-save on completion</p>
              <p className="text-[11px] text-[#9aa0a6]">
                Automatically trigger browser download when muxing finishes
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoSaveEnabled}
              onClick={() => onToggleAutoSave(!autoSaveEnabled)}
              className={`w-10 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                autoSaveEnabled ? 'bg-[#344F87]' : 'bg-[#323645]'
              }`}
              aria-label="Toggle auto-save on completion"
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                  autoSaveEnabled ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Only show Vercel worker notice when actually in serverless direct mode */}
          {isServerlessRestricted && (
            <div className="p-3 rounded-xl bg-[#201c16] border border-[#443622] text-xs text-[#d1d5db] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-amber-300 font-medium">Serverless Direct Mode Active</p>
                <p className="text-[11px] text-[#9ca3af] mt-0.5 leading-relaxed">
                  Progressive MP4 and native M4A audio stream directly on Vercel. Deploy{' '}
                  <code className="text-[#f0f0f3]">backend/</code> and set{' '}
                  <code className="text-[#f0f0f3]">MEDIAVAULT_BACKEND_URL</code> for FFmpeg 1080p/4K muxing &amp; MP3 encoding.
                </p>
              </div>
            </div>
          )}

          {/* Legal note */}
          <div className="p-3 rounded-xl bg-[#111216] border border-[#2a2e3b] text-xs text-[#9aa0a6] flex items-start gap-2 leading-relaxed">
            <Info className="w-4 h-4 text-[#8ab4f8] shrink-0 mt-0.5" />
            <p>
              Download only media you own, have permission to save, or that is released under Creative Commons or Public Domain.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[#344F87] hover:bg-[#3f5fa0] text-white text-xs font-medium transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
