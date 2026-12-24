'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  X,
  Film,
  Loader2,
} from 'lucide-react';
import { DownloadJob } from '@/lib/types';

interface DownloadProgressCardProps {
  job: DownloadJob;
  autoSaveEnabled?: boolean;
  onCancel: (jobId: string) => void;
  onRetry: (job: DownloadJob) => void;
  onSaveFile: (jobId: string) => void;
  onDismiss?: (jobId: string) => void;
}

export const DownloadProgressCard: React.FC<DownloadProgressCardProps> = ({
  job,
  autoSaveEnabled = true,
  onCancel,
  onRetry,
  onSaveFile,
  onDismiss,
}) => {
  const lastSavedJobIdRef = useRef<string | null>(null);
  const [failedThumbUrl, setFailedThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    if (
      autoSaveEnabled &&
      job.status === 'completed' &&
      lastSavedJobIdRef.current !== job.jobId
    ) {
      lastSavedJobIdRef.current = job.jobId;
      onSaveFile(job.jobId);
    }
  }, [autoSaveEnabled, job.status, job.jobId, onSaveFile]);

  const isQueued = job.status === 'queued';
  const isDownloading = job.status === 'downloading';
  const isMerging = job.status === 'merging';
  const isActive = isQueued || isDownloading || isMerging;
  const isCompleted = job.status === 'completed';
  const isFailed = job.status === 'failed';
  const isCancelled = job.status === 'cancelled';
  const showThumb = Boolean(job.thumbnail && failedThumbUrl !== job.thumbnail);

  const formatSize = (bytes: number) => {
    if (!bytes || bytes <= 0) return '0 MB';
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="w-full bg-[#181a20] border border-[#2a2e3b] rounded-2xl p-4 sm:p-5 text-[#f0f0f3] shadow-lg shadow-black/20">
      {/* Top Row: Thumbnail, Title, Status, Dismiss */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-12 h-9 rounded-lg overflow-hidden bg-[#111216] border border-[#2a2e3b] shrink-0">
            {showThumb ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={job.thumbnail}
                alt={job.title}
                referrerPolicy="no-referrer"
                onError={() => setFailedThumbUrl(job.thumbnail || '')}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-[#7c8392]">
                <Film className="w-4 h-4" />
              </div>
            )}
          </div>

          <div className="min-w-0">
            <h4 className="text-sm font-medium text-white truncate max-w-md">
              {job.title}
            </h4>
            <div className="flex items-center gap-2 text-xs text-[#9aa0a6] mt-0.5">
              <span>{job.quality}</span>
              <span>·</span>
              <span className="uppercase font-mono">{job.ext}</span>
              {job.fileSize ? (
                <>
                  <span>·</span>
                  <span className="font-mono">{formatSize(job.fileSize)}</span>
                </>
              ) : null}
            </div>
          </div>
        </div>

        {/* Status badge + dismiss */}
        <div className="flex items-center gap-2 shrink-0 text-xs">
          {isActive && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#344F87]/25 text-[#8ab4f8] font-medium">
              <Loader2 className="w-3 h-3 animate-spin" />
              {isMerging ? 'Muxing' : isQueued ? 'Queued' : 'Downloading'}
            </span>
          )}
          {isCompleted && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Completed
            </span>
          )}
          {isFailed && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-500/15 text-red-300 font-medium">
              <AlertCircle className="w-3.5 h-3.5" />
              Failed
            </span>
          )}
          {isCancelled && (
            <span className="px-2.5 py-1 rounded-full bg-[#252833] text-[#9aa0a6]">
              Cancelled
            </span>
          )}

          {!isActive && onDismiss && (
            <button
              type="button"
              onClick={() => onDismiss(job.jobId)}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[#9aa0a6] hover:text-white hover:bg-[#252833] transition-colors cursor-pointer"
              title="Dismiss card"
              aria-label="Dismiss progress card"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Stage Stepper */}
      <div className="mt-3.5 flex items-center gap-2 text-[11px]">
        <span
          className={`px-2 py-0.5 rounded-md ${
            isDownloading || isMerging || isCompleted
              ? 'bg-[#344F87]/30 text-[#8ab4f8]'
              : 'bg-[#22252f] text-[#7c8392]'
          }`}
        >
          1. Fetch streams
        </span>
        <span className="text-[#4a5060]">→</span>
        <span
          className={`px-2 py-0.5 rounded-md ${
            isMerging || isCompleted
              ? 'bg-[#344F87]/30 text-[#8ab4f8]'
              : 'bg-[#22252f] text-[#7c8392]'
          }`}
        >
          2. {job.ext === 'mp3' ? 'Encode MP3' : job.ext === 'm4a' ? 'Extract M4A' : 'Mux FFmpeg'}
        </span>
        <span className="text-[#4a5060]">→</span>
        <span
          className={`px-2 py-0.5 rounded-md ${
            isCompleted
              ? 'bg-emerald-500/15 text-emerald-300'
              : 'bg-[#22252f] text-[#7c8392]'
          }`}
        >
          3. Ready
        </span>
      </div>

      {/* Progress Bar */}
      <div className="mt-3">
        <div className="relative w-full h-2 bg-[#22252f] rounded-full overflow-hidden">
          <div
            className={`h-full transition-all duration-300 rounded-full ${
              isCompleted
                ? 'bg-emerald-500'
                : isFailed || isCancelled
                ? 'bg-red-500'
                : 'bg-[#4266ad]'
            }`}
            style={{ width: `${isCompleted ? 100 : Math.max(3, job.percent)}%` }}
          />
          {(isMerging || isQueued) && (
            <div className="absolute inset-0 w-1/3 bg-gradient-to-r from-transparent via-white/25 to-transparent animate-shimmer-slide" />
          )}
        </div>

        {/* Telemetry */}
        <div className="flex items-center justify-between gap-2 text-xs text-[#9aa0a6] mt-2">
          <span className="truncate">
            {isCompleted
              ? autoSaveEnabled
                ? 'Download started in your browser (or click Save file)'
                : 'Ready to save to your device'
              : isMerging
              ? 'Multiplexing audio & video streams with FFmpeg...'
              : isFailed
              ? job.errorMessage || 'Download failed'
              : isCancelled
              ? 'Cancelled by user'
              : `${job.speed || 'Connecting...'} · ETA ${job.eta || '--:--'}`}
          </span>
          <span className="font-mono text-white font-medium shrink-0">
            {isCompleted ? '100%' : `${job.percent.toFixed(1)}%`}
          </span>
        </div>
      </div>

      {/* Footer Actions */}
      <div className="mt-4 pt-3 border-t border-[#242733] flex items-center justify-between gap-3">
        <span className="text-xs text-[#9aa0a6] font-mono">
          {job.downloadedBytes > 0
            ? `${formatSize(job.downloadedBytes)}${
                job.totalBytes > 0 ? ` / ${formatSize(job.totalBytes)}` : ''
              }`
            : ''}
        </span>

        <div className="flex items-center gap-2">
          {isActive && (
            <button
              type="button"
              onClick={() => onCancel(job.jobId)}
              className="px-3 py-1.5 rounded-xl text-xs font-medium text-[#d1d5db] hover:text-white bg-[#22252f] hover:bg-[#2b2f3c] border border-[#2e3240] transition-colors cursor-pointer"
            >
              Cancel
            </button>
          )}

          {(isFailed || isCancelled) && (
            <button
              type="button"
              onClick={() => onRetry(job)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium bg-[#22252f] hover:bg-[#2b2f3c] border border-[#2e3240] text-white transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          )}

          {isCompleted && (
            <button
              type="button"
              onClick={() => onSaveFile(job.jobId)}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#344F87] hover:bg-[#3f5fa0] text-white text-xs font-medium transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Save file</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
