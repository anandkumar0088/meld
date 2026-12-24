'use client';

import React, { useEffect } from 'react';
import { X, Download, RotateCcw, Trash2, Layers } from 'lucide-react';
import { DownloadJob } from '@/lib/types';

interface QueueModalProps {
  isOpen: boolean;
  onClose: () => void;
  jobs: DownloadJob[];
  onCancel: (jobId: string) => void;
  onRetry: (job: DownloadJob) => void;
  onSaveFile: (jobId: string) => void;
  onDismissJob: (jobId: string) => void;
  onClearFinished: () => void;
}

export const QueueModal: React.FC<QueueModalProps> = ({
  isOpen,
  onClose,
  jobs,
  onCancel,
  onRetry,
  onSaveFile,
  onDismissJob,
  onClearFinished,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const hasFinished = jobs.some(
    (j) => j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled'
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Download queue"
    >
      <div
        className="relative w-full max-w-lg max-h-[85vh] flex flex-col bg-[#181a20] border border-[#2e3240] rounded-2xl p-5 sm:p-6 text-[#f0f0f3] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-[#2a2e3b]">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#8ab4f8]" />
            <h3 className="text-base font-medium text-white">Download queue</h3>
            {jobs.length > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[#252833] text-[11px] font-mono text-[#9aa0a6]">
                {jobs.length}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {hasFinished && (
              <button
                type="button"
                onClick={onClearFinished}
                className="text-xs text-[#9aa0a6] hover:text-white px-2.5 py-1 rounded-lg hover:bg-[#252833] transition-colors cursor-pointer"
              >
                Clear finished
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#9aa0a6] hover:text-white hover:bg-[#252833] transition-colors cursor-pointer"
              aria-label="Close queue"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="mt-4 overflow-y-auto pr-0.5 flex-1">
          {jobs.length > 0 ? (
            <div className="flex flex-col gap-3">
              {jobs.map((job) => {
                const isActive =
                  job.status === 'queued' ||
                  job.status === 'downloading' ||
                  job.status === 'merging';
                const isCompleted = job.status === 'completed';
                const isFailed = job.status === 'failed' || job.status === 'cancelled';

                return (
                  <div
                    key={job.jobId}
                    className="p-3.5 rounded-xl bg-[#20232c] border border-[#2e3240] flex flex-col gap-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-white truncate">{job.title}</p>
                        <p className="text-[11px] text-[#9aa0a6] mt-0.5">
                          {job.quality} · {job.ext.toUpperCase()} ·{' '}
                          <span
                            className={
                              isCompleted
                                ? 'text-emerald-300'
                                : isFailed
                                ? 'text-red-300'
                                : 'text-[#8ab4f8]'
                            }
                          >
                            {job.status}
                          </span>
                        </p>
                      </div>
                      <span className="text-xs font-mono text-white shrink-0">
                        {isCompleted ? '100%' : `${job.percent.toFixed(1)}%`}
                      </span>
                    </div>

                    {/* Progress bar */}
                    <div className="w-full h-1.5 bg-[#111216] rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-200 ${
                          isCompleted
                            ? 'bg-emerald-500'
                            : isFailed
                            ? 'bg-red-500'
                            : 'bg-[#4266ad]'
                        }`}
                        style={{ width: `${isCompleted ? 100 : Math.max(2, job.percent)}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[#9aa0a6] gap-2">
                      <span className="truncate">
                        {isFailed
                          ? job.errorMessage || 'Stopped'
                          : isCompleted
                          ? 'Ready to save'
                          : `${job.speed || '0 KB/s'} · ETA ${job.eta || '--:--'}`}
                      </span>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isActive && (
                          <button
                            type="button"
                            onClick={() => onCancel(job.jobId)}
                            className="px-2.5 py-1 rounded-lg text-xs text-[#d1d5db] hover:text-white bg-[#181a20] hover:bg-[#2a2e3b] transition-colors cursor-pointer"
                          >
                            Cancel
                          </button>
                        )}
                        {isFailed && (
                          <button
                            type="button"
                            onClick={() => onRetry(job)}
                            className="px-2.5 py-1 rounded-lg text-xs text-white bg-[#181a20] hover:bg-[#2a2e3b] flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Retry
                          </button>
                        )}
                        {isCompleted && (
                          <button
                            type="button"
                            onClick={() => onSaveFile(job.jobId)}
                            className="px-3 py-1 rounded-lg bg-[#344F87] hover:bg-[#3f5fa0] text-white text-xs flex items-center gap-1 cursor-pointer"
                          >
                            <Download className="w-3 h-3" />
                            Save
                          </button>
                        )}
                        {!isActive && (
                          <button
                            type="button"
                            onClick={() => onDismissJob(job.jobId)}
                            className="p-1 rounded-lg text-[#9aa0a6] hover:text-red-300 hover:bg-[#181a20] transition-colors cursor-pointer"
                            title="Remove from queue"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-[#9aa0a6]">
              No downloads in this session yet
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="mt-4 pt-3 border-t border-[#2a2e3b] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[#252833] hover:bg-[#2f3342] text-white text-xs font-medium transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
