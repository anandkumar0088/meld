'use client';

import React from 'react';
import { Settings, History, Layers, HelpCircle, Download } from 'lucide-react';

interface HeaderProps {
  currentView: 'main' | 'history';
  onNavigateMain: () => void;
  onOpenSettings: () => void;
  onOpenHistory: () => void;
  onOpenQueue: () => void;
  onOpenGuide: () => void;
  activeDownloadsCount: number;
  totalQueueCount: number;
  historyCount: number;
  engineReady?: boolean | null;
}

export const Header: React.FC<HeaderProps> = ({
  currentView,
  onNavigateMain,
  onOpenSettings,
  onOpenHistory,
  onOpenQueue,
  onOpenGuide,
  activeDownloadsCount,
  totalQueueCount,
  historyCount,
  engineReady,
}) => {
  return (
    <header className="w-full bg-[#111216]/90 backdrop-blur-md border-b border-[#22252f] sticky top-0 z-30 select-none">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 h-15 flex items-center justify-between gap-3">
        {/* Brand mark + title */}
        <button
          type="button"
          onClick={onNavigateMain}
          className="flex items-center gap-2.5 group rounded-xl py-1 pr-2 transition-colors cursor-pointer"
          title="MediaVault Home"
        >
          <div className="w-9 h-9 rounded-xl bg-[#344F87]/25 border border-[#344F87]/50 flex items-center justify-center text-[#8ab4f8] group-hover:bg-[#344F87]/40 transition-colors">
            <svg
              className="w-5 h-5 fill-current"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 14.5v-9l6 4.5-6 4.5z" />
            </svg>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-base font-medium tracking-tight text-white">
              MediaVault
            </span>
            {engineReady !== undefined && engineReady !== null && (
              <span
                className={`hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                  engineReady
                    ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                    : 'bg-amber-500/10 text-amber-300 border-amber-500/25'
                }`}
                title={engineReady ? 'Extraction & download engine ready' : 'Analysis only (no local worker)'}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    engineReady ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                {engineReady ? 'Ready' : 'Extract Only'}
              </span>
            )}
          </div>
        </button>

        {/* Center/Right navigation & utilities */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Primary View Switcher */}
          <nav
            aria-label="Primary navigation"
            className="flex items-center bg-[#181a20] border border-[#2a2e3b] rounded-xl p-0.5"
          >
            <button
              type="button"
              onClick={onNavigateMain}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                currentView === 'main'
                  ? 'bg-[#344F87] text-white shadow-xs'
                  : 'text-[#9aa0a6] hover:text-[#f0f0f3]'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Downloader</span>
            </button>

            <button
              type="button"
              onClick={onOpenHistory}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                currentView === 'history'
                  ? 'bg-[#344F87] text-white shadow-xs'
                  : 'text-[#9aa0a6] hover:text-[#f0f0f3]'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>History</span>
              {historyCount > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                    currentView === 'history'
                      ? 'bg-white/20 text-white'
                      : 'bg-[#252833] text-[#9aa0a6]'
                  }`}
                >
                  {historyCount}
                </span>
              )}
            </button>
          </nav>

          {/* Queue button */}
          <button
            type="button"
            onClick={onOpenQueue}
            className="h-9 px-2.5 rounded-xl flex items-center gap-1.5 text-[#9aa0a6] hover:text-[#f0f0f3] hover:bg-[#1a1d25] border border-transparent hover:border-[#2a2e3b] transition-colors relative cursor-pointer"
            title="Download Queue"
            aria-label="Download Queue"
          >
            <Layers className="w-4 h-4" />
            <span className="hidden md:inline text-xs font-medium">Queue</span>
            {activeDownloadsCount > 0 ? (
              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#344F87] text-white text-[10px] font-mono">
                {activeDownloadsCount}
              </span>
            ) : totalQueueCount > 0 ? (
              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#252833] text-[#9aa0a6] text-[10px] font-mono">
                {totalQueueCount}
              </span>
            ) : null}
          </button>

          {/* Platform Guide */}
          <button
            type="button"
            onClick={onOpenGuide}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#9aa0a6] hover:text-[#f0f0f3] hover:bg-[#1a1d25] border border-transparent hover:border-[#2a2e3b] transition-colors cursor-pointer"
            title="Platform & Legal Guide"
            aria-label="Platform Guide"
          >
            <HelpCircle className="w-4 h-4" />
          </button>

          {/* Settings */}
          <button
            type="button"
            onClick={onOpenSettings}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#9aa0a6] hover:text-[#f0f0f3] hover:bg-[#1a1d25] border border-transparent hover:border-[#2a2e3b] transition-colors cursor-pointer"
            title="Settings & Engine Status"
            aria-label="Settings"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
};
