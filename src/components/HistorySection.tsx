'use client';

import React, { useState } from 'react';
import {
  Search,
  Trash2,
  Download,
  RotateCcw,
  Film,
  CheckCircle2,
  XCircle,
  ArrowLeft,
  X,
  Copy,
  Check,
  RefreshCw,
} from 'lucide-react';
import { DownloadHistoryItem } from '@/lib/types';

interface HistorySectionProps {
  history: DownloadHistoryItem[];
  onRefreshHistory: () => void;
  onDeleteHistoryItem: (id: string) => void;
  onClearHistory: () => void;
  onAnalyzeUrl: (url: string) => void;
  onSaveFile: (jobId: string) => void;
  onBack: () => void;
}

export const HistorySection: React.FC<HistorySectionProps> = ({
  history,
  onRefreshHistory,
  onDeleteHistoryItem,
  onClearHistory,
  onAnalyzeUrl,
  onSaveFile,
  onBack,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'completed' | 'failed'>('all');
  const [confirmClear, setConfirmClear] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({});

  const completedCount = history.filter((item) => item.status === 'completed').length;
  const failedCount = history.filter(
    (item) => item.status === 'failed' || item.status === 'cancelled'
  ).length;

  const filtered = history.filter((item) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      item.title.toLowerCase().includes(q) ||
      item.url.toLowerCase().includes(q) ||
      (item.uploader || '').toLowerCase().includes(q);

    if (!matchesSearch) return false;
    if (filterStatus === 'all') return true;
    if (filterStatus === 'completed') return item.status === 'completed';
    if (filterStatus === 'failed') return item.status === 'failed' || item.status === 'cancelled';
    return true;
  });

  const formatSize = (bytes?: number) => {
    if (!bytes || bytes <= 0) return '';
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const formatDate = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      return d.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return dateStr;
    }
  };

  const handleCopyUrl = async (id: string, targetUrl: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(targetUrl);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = targetUrl;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Clipboard write unavailable
    }
  };

  return (
    <div className="w-full text-[#f0f0f3]">
      {/* Top Bar for History View */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#2a2e3b] mb-4">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#9aa0a6] hover:text-white hover:bg-[#1a1d25] border border-transparent hover:border-[#2a2e3b] transition-colors cursor-pointer"
            title="Back to downloader"
            aria-label="Back to downloader"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h2 className="text-lg font-medium text-white">Download history</h2>
            <p className="text-xs text-[#7c8392]">
              {history.length === 0
                ? 'No recorded downloads yet'
                : `${history.length} recorded ${history.length === 1 ? 'item' : 'items'}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefreshHistory}
            className="w-8 h-8 rounded-xl flex items-center justify-center text-[#9aa0a6] hover:text-white hover:bg-[#1a1d25] border border-[#2a2e3b] transition-colors cursor-pointer"
            title="Refresh history"
            aria-label="Refresh history"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>

          {history.length > 0 && !confirmClear && (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="text-xs text-[#9aa0a6] hover:text-red-300 px-3 py-1.5 rounded-xl bg-[#181a20] hover:bg-[#24181c] border border-[#2a2e3b] hover:border-[#4b2730] transition-colors cursor-pointer"
            >
              Clear all
            </button>
          )}

          {confirmClear && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onClearHistory();
                  setConfirmClear(false);
                }}
                className="text-xs font-medium text-red-200 bg-red-600/30 hover:bg-red-600/45 border border-red-500/40 px-3 py-1.5 rounded-xl transition-colors cursor-pointer"
              >
                Confirm clear
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="text-xs text-[#9aa0a6] hover:text-white px-2.5 py-1.5 rounded-xl bg-[#181a20] border border-[#2a2e3b] transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Outlined Search Bar */}
      <div className="relative mb-3">
        <Search className="w-4 h-4 text-[#9aa0a6] absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          placeholder="Search by title, uploader, or URL..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full bg-[#181a20] border border-[#2e3240] rounded-xl pl-10 pr-9 py-2.5 text-sm text-[#f0f0f3] placeholder-[#6b7280] focus:outline-none focus:border-[#8ab4f8]/70 transition-colors"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="p-1 rounded-lg text-[#9aa0a6] hover:text-white hover:bg-[#252833] absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
            aria-label="Clear search"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Filter Chips */}
      <div className="flex flex-wrap items-center gap-2 mb-4 text-xs">
        <button
          type="button"
          onClick={() => setFilterStatus('all')}
          className={`px-3 py-1.5 rounded-xl border transition-colors cursor-pointer ${
            filterStatus === 'all'
              ? 'bg-[#344F87] text-white border-transparent'
              : 'bg-[#181a20] text-[#9aa0a6] hover:text-white border-[#2a2e3b]'
          }`}
        >
          All ({history.length})
        </button>
        <button
          type="button"
          onClick={() => setFilterStatus('completed')}
          className={`px-3 py-1.5 rounded-xl border transition-colors cursor-pointer ${
            filterStatus === 'completed'
              ? 'bg-[#344F87] text-white border-transparent'
              : 'bg-[#181a20] text-[#9aa0a6] hover:text-white border-[#2a2e3b]'
          }`}
        >
          Completed ({completedCount})
        </button>
        <button
          type="button"
          onClick={() => setFilterStatus('failed')}
          className={`px-3 py-1.5 rounded-xl border transition-colors cursor-pointer ${
            filterStatus === 'failed'
              ? 'bg-[#344F87] text-white border-transparent'
              : 'bg-[#181a20] text-[#9aa0a6] hover:text-white border-[#2a2e3b]'
          }`}
        >
          Failed / Cancelled ({failedCount})
        </button>
      </div>

      {/* History List */}
      {filtered.length === 0 ? (
        <div className="py-16 px-4 rounded-2xl bg-[#181a20] border border-[#242733] text-center">
          <Film className="w-8 h-8 text-[#5c6373] mx-auto mb-2.5" />
          <p className="text-sm text-[#c7ccd4]">
            {history.length === 0 ? 'No download history yet' : 'No matching downloads found'}
          </p>
          <p className="text-xs text-[#7c8392] mt-1">
            {history.length === 0
              ? 'Analyzed and downloaded videos will appear here automatically.'
              : 'Try adjusting your search query or status filter.'}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {filtered.map((item) => {
            const isCompleted = item.status === 'completed';
            const isFailed = item.status === 'failed' || item.status === 'cancelled';
            const showThumb = Boolean(item.thumbnail && !failedThumbs[item.id]);

            return (
              <div
                key={item.id}
                className="bg-[#181a20] border border-[#2a2e3b] hover:border-[#373c4d] rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm transition-colors"
              >
                {/* Media thumbnail & details */}
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-16 h-11 rounded-xl overflow-hidden bg-[#111216] border border-[#2a2e3b] shrink-0">
                    {showThumb ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.thumbnail}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedThumbs((prev) => ({ ...prev, [item.id]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[#7c8392]">
                        <Film className="w-4 h-4" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {isCompleted && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      )}
                      {isFailed && (
                        <XCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                      )}
                      <p className="font-medium text-white truncate max-w-md">
                        {item.title}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#9aa0a6] mt-0.5">
                      {item.quality && <span>{item.quality}</span>}
                      {item.format && (
                        <>
                          <span>·</span>
                          <span className="uppercase font-mono">{item.format}</span>
                        </>
                      )}
                      {item.filesize ? (
                        <>
                          <span>·</span>
                          <span className="font-mono">{formatSize(item.filesize)}</span>
                        </>
                      ) : null}
                      <span>·</span>
                      <span>{formatDate(item.created_at)}</span>
                    </div>
                    {isFailed && item.error_message && (
                      <p className="text-[11px] text-red-300/85 truncate max-w-md mt-0.5">
                        {item.error_message}
                      </p>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center justify-end gap-1.5 shrink-0">
                  {isCompleted && item.fileExists && (
                    <button
                      type="button"
                      onClick={() => onSaveFile(item.job_id)}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#344F87] hover:bg-[#3f5fa0] text-white text-xs font-medium transition-colors cursor-pointer"
                      title="Save cached file"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Save</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleCopyUrl(item.id, item.url)}
                    className="p-2 rounded-xl text-[#9aa0a6] hover:text-white hover:bg-[#252833] transition-colors cursor-pointer"
                    title="Copy source URL"
                    aria-label="Copy source URL"
                  >
                    {copiedId === item.id ? (
                      <Check className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onAnalyzeUrl(item.url)}
                    className="p-2 rounded-xl text-[#9aa0a6] hover:text-white hover:bg-[#252833] transition-colors cursor-pointer"
                    title="Re-analyze URL"
                    aria-label="Re-analyze URL"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteHistoryItem(item.id)}
                    className="p-2 rounded-xl text-[#9aa0a6] hover:text-red-400 hover:bg-[#252833] transition-colors cursor-pointer"
                    title="Delete record"
                    aria-label="Delete record"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
