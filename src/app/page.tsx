'use client';

import React, { useState, useEffect, useRef, useCallback, useSyncExternalStore } from 'react';
import { Header } from '@/components/Header';
import { UrlInputSection } from '@/components/UrlInputSection';
import { MediaPreviewCard, getFormatOptionKey } from '@/components/MediaPreviewCard';
import { DownloadProgressCard } from '@/components/DownloadProgressCard';
import { HistorySection } from '@/components/HistorySection';
import { SettingsModal } from '@/components/SettingsModal';
import { QueueModal } from '@/components/QueueModal';
import { PlatformGuideModal } from '@/components/PlatformGuideModal';
import {
  VideoMetadata,
  VideoFormatOption,
  DownloadJob,
  DownloadHistoryItem,
} from '@/lib/types';
import {
  X,
  Loader2,
  AlertCircle,
  Film,
  Music,
  Shield,
} from 'lucide-react';

const AUTO_SAVE_STORAGE_KEY = 'mediavault_auto_save';

function subscribeAutoSave(callback: () => void) {
  window.addEventListener('storage', callback);
  window.addEventListener('mediavault:autosave', callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener('mediavault:autosave', callback);
  };
}

function getAutoSaveSnapshot(): boolean {
  try {
    return window.localStorage.getItem(AUTO_SAVE_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

function getAutoSaveServerSnapshot(): boolean {
  return true;
}

export default function Home() {
  const [currentView, setCurrentView] = useState<'main' | 'history'>('main');
  const [url, setUrl] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [metadata, setMetadata] = useState<VideoMetadata | null>(null);
  const [selectedOptionKey, setSelectedOptionKey] = useState<string>('');

  const [jobs, setJobs] = useState<DownloadJob[]>([]);
  const [isStartingDownload, setIsStartingDownload] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [history, setHistory] = useState<DownloadHistoryItem[]>([]);
  const [engineReady, setEngineReady] = useState<boolean | null>(null);

  // Modals
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isQueueOpen, setIsQueueOpen] = useState(false);
  const [isGuideOpen, setIsGuideOpen] = useState(false);

  // Preferences (hydration-safe via useSyncExternalStore)
  const autoSaveEnabled = useSyncExternalStore(
    subscribeAutoSave,
    getAutoSaveSnapshot,
    getAutoSaveServerSnapshot
  );

  const eventSourcesRef = useRef<Map<string, EventSource>>(new Map());
  const pollingTimersRef = useRef<Map<string, ReturnType<typeof setInterval>>>(new Map());
  const analyzeAbortRef = useRef<AbortController | null>(null);

  const cleanupJobConnections = useCallback((jobId: string) => {
    const sse = eventSourcesRef.current.get(jobId);
    if (sse) {
      sse.close();
      eventSourcesRef.current.delete(jobId);
    }
    const timer = pollingTimersRef.current.get(jobId);
    if (timer) {
      clearInterval(timer);
      pollingTimersRef.current.delete(jobId);
    }
  }, []);

  const cleanupAllConnections = useCallback(() => {
    for (const sse of eventSourcesRef.current.values()) {
      sse.close();
    }
    eventSourcesRef.current.clear();

    for (const timer of pollingTimersRef.current.values()) {
      clearInterval(timer);
    }
    pollingTimersRef.current.clear();
  }, []);

  const fetchHistory = useCallback(async () => {
    try {
      const res = await fetch('/api/history');
      const data = await res.json();
      if (data.success && Array.isArray(data.history)) {
        setHistory(data.history);
      }
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    let ignore = false;

    async function loadInitialData() {
      try {
        const [historyRes, healthRes] = await Promise.all([
          fetch('/api/history'),
          fetch('/api/health'),
        ]);
        const historyData = await historyRes.json();
        const healthData = await healthRes.json();
        if (!ignore) {
          if (historyData.success && Array.isArray(historyData.history)) {
            setHistory(historyData.history);
          }
          if (healthData.success) {
            setEngineReady(Boolean(healthData.engines?.downloadWorker?.available));
          }
        }
      } catch {
        // Ignore
      }
    }

    void loadInitialData();

    return () => {
      ignore = true;
      analyzeAbortRef.current?.abort();
      cleanupAllConnections();
    };
  }, [cleanupAllConnections]);

  const handleToggleAutoSave = (enabled: boolean) => {
    try {
      window.localStorage.setItem(AUTO_SAVE_STORAGE_KEY, String(enabled));
      window.dispatchEvent(new Event('mediavault:autosave'));
    } catch {
      // Ignore
    }
  };

  const upsertJob = useCallback((updatedJob: DownloadJob) => {
    setJobs((prev) => {
      const idx = prev.findIndex((j) => j.jobId === updatedJob.jobId);
      if (idx === -1) return [updatedJob, ...prev];
      const next = [...prev];
      next[idx] = updatedJob;
      return next;
    });
  }, []);

  const startPollingStatus = useCallback(
    (jobId: string) => {
      if (pollingTimersRef.current.has(jobId)) return;

      const timer = setInterval(async () => {
        try {
          const res = await fetch(`/api/download/status/${jobId}`);
          const data = await res.json();
          if (data.success && data.job) {
            const jobData = data.job as DownloadJob;
            upsertJob(jobData);
            if (
              jobData.status === 'completed' ||
              jobData.status === 'failed' ||
              jobData.status === 'cancelled'
            ) {
              cleanupJobConnections(jobId);
              void fetchHistory();
            }
          }
        } catch {
          // Ignore transient polling error
        }
      }, 1500);

      pollingTimersRef.current.set(jobId, timer);
    },
    [cleanupJobConnections, fetchHistory, upsertJob]
  );

  const connectProgressStream = useCallback(
    (jobId: string) => {
      cleanupJobConnections(jobId);

      try {
        const sse = new EventSource(`/api/download/progress/${jobId}`);
        eventSourcesRef.current.set(jobId, sse);

        sse.onmessage = (event) => {
          try {
            const updatedJob = JSON.parse(event.data) as DownloadJob;
            upsertJob(updatedJob);

            if (
              updatedJob.status === 'completed' ||
              updatedJob.status === 'failed' ||
              updatedJob.status === 'cancelled'
            ) {
              cleanupJobConnections(jobId);
              void fetchHistory();
            }
          } catch {
            // Ignore malformed SSE payload
          }
        };

        sse.onerror = () => {
          cleanupJobConnections(jobId);
          startPollingStatus(jobId);
        };
      } catch {
        startPollingStatus(jobId);
      }
    },
    [cleanupJobConnections, fetchHistory, startPollingStatus, upsertJob]
  );

  // Analyze media URL with AbortController to prevent stale race conditions
  const handleAnalyze = async (targetUrl?: string) => {
    const queryUrl = (targetUrl ?? url).trim();
    if (!queryUrl) return;

    analyzeAbortRef.current?.abort();
    const controller = new AbortController();
    analyzeAbortRef.current = controller;

    setIsAnalyzing(true);
    setAnalyzeError(null);
    setDownloadError(null);
    setNoticeMessage(null);
    setMetadata(null);

    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: queryUrl }),
        signal: controller.signal,
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to analyze video URL.');
      }

      setMetadata(data.data);
      const fmts = (data.data?.formats || []) as VideoFormatOption[];
      const defaultOpt = fmts.find((f) => !f.isUpscaled) || fmts[0];
      setSelectedOptionKey(defaultOpt ? getFormatOptionKey(defaultOpt) : '');
    } catch (err: unknown) {
      if ((err as Error)?.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Failed to analyze URL.';
      setAnalyzeError(msg);
    } finally {
      if (analyzeAbortRef.current === controller) {
        setIsAnalyzing(false);
      }
    }
  };

  // Start a new download job
  const launchDownloadRequest = async (params: {
    url: string;
    title: string;
    thumbnail?: string;
    formatId: string;
    ext: string;
    quality: string;
    uploader?: string;
    duration?: string;
    upscale4k?: boolean;
    isVertical?: boolean;
    requiresMerge?: boolean;
  }) => {
    setIsStartingDownload(true);
    setDownloadError(null);
    setNoticeMessage(null);

    try {
      const res = await fetch('/api/download/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });

      const data = await res.json();
      if (!res.ok || !data.success || (!data.jobId && data.mode !== 'direct')) {
        throw new Error(data.error || 'Failed to start download job.');
      }

      if (data.mode === 'direct' && typeof data.directUrl === 'string') {
        const a = document.createElement('a');
        a.href = data.directUrl;
        a.download = typeof data.filename === 'string' ? data.filename : '';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);

        setNoticeMessage(
          `Direct stream started — saving "${data.filename || params.title}" directly via browser downloads.`
        );
        void fetchHistory();
        return;
      }

      const jobId = data.jobId as string;
      const newJob: DownloadJob = {
        jobId,
        url: params.url,
        title: params.title,
        thumbnail: params.thumbnail,
        formatId: params.formatId,
        ext: params.ext,
        quality: params.quality,
        status: 'downloading',
        percent: 0,
        speed: 'Connecting...',
        eta: '--:--',
        downloadedBytes: 0,
        totalBytes: 0,
        createdAt: new Date().toISOString(),
        upscale4k: params.upscale4k,
        isVertical: params.isVertical,
      };

      upsertJob(newJob);
      connectProgressStream(jobId);
      void fetchHistory();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to launch download.';
      setDownloadError(msg);
    } finally {
      setIsStartingDownload(false);
    }
  };

  const handleStartDownload = (format: VideoFormatOption) => {
    if (!metadata) return;
    void launchDownloadRequest({
      url: metadata.originalUrl,
      title: metadata.title,
      thumbnail: metadata.thumbnail,
      formatId: format.formatId,
      ext: format.ext,
      quality: format.isUpscaled ? '4K (Upscaled)' : format.qualityLabel,
      uploader: metadata.uploader,
      duration: metadata.durationFormatted,
      upscale4k: Boolean(format.isUpscaled),
      isVertical: metadata.isVertical,
      requiresMerge: format.requiresMerge,
    });
  };

  // Retry using the exact failed/cancelled job parameters (not metadata.formats[0])
  const handleRetryJob = (failedJob: DownloadJob) => {
    void launchDownloadRequest({
      url: failedJob.url,
      title: failedJob.title,
      thumbnail: failedJob.thumbnail,
      formatId: failedJob.formatId,
      ext: failedJob.ext,
      quality: failedJob.quality,
      upscale4k: failedJob.upscale4k,
      isVertical: failedJob.isVertical,
    });
  };

  const handleCancelDownload = async (jobId: string) => {
    try {
      await fetch(`/api/download/cancel/${jobId}`, { method: 'POST' });
      setJobs((prev) =>
        prev.map((j) =>
          j.jobId === jobId ? { ...j, status: 'cancelled', errorMessage: 'Cancelled by user.' } : j
        )
      );
      cleanupJobConnections(jobId);
      void fetchHistory();
    } catch {
      // Ignore
    }
  };

  // Verify file existence with HEAD before triggering download so expired files never download JSON errors
  const handleSaveFileToBrowser = useCallback(
    async (jobId: string) => {
      const downloadUrl = `/api/download/file/${jobId}`;
      try {
        const check = await fetch(downloadUrl, { method: 'HEAD' });
        if (!check.ok) {
          setNoticeMessage(
            'This temporary media file has expired or been cleaned up. Click Re-analyze to download it again.'
          );
          void fetchHistory();
          return;
        }
      } catch {
        // Proceed with browser download fallback if HEAD fails unexpectedly
      }

      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = '';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    },
    [fetchHistory]
  );

  const handleDismissJob = (jobId: string) => {
    cleanupJobConnections(jobId);
    setJobs((prev) => prev.filter((j) => j.jobId !== jobId));
  };

  const handleClearFinishedJobs = () => {
    setJobs((prev) =>
      prev.filter(
        (j) => j.status === 'queued' || j.status === 'downloading' || j.status === 'merging'
      )
    );
  };

  const handleDeleteHistory = async (id: string) => {
    try {
      await fetch(`/api/history/${id}`, { method: 'DELETE' });
      void fetchHistory();
    } catch {
      // Ignore
    }
  };

  const handleClearAllHistory = async () => {
    try {
      await fetch('/api/history', { method: 'DELETE' });
      void fetchHistory();
    } catch {
      // Ignore
    }
  };

  const activeDownloadsCount = jobs.filter(
    (j) => j.status === 'queued' || j.status === 'downloading' || j.status === 'merging'
  ).length;

  const isBotRestrictionError =
    analyzeError &&
    (analyzeError.toLowerCase().includes('youtube has restricted') ||
      analyzeError.toLowerCase().includes('automated access') ||
      analyzeError.toLowerCase().includes('yt_cookies') ||
      analyzeError.toLowerCase().includes('bot'));

  return (
    <div className="min-h-screen bg-[#111216] text-[#f0f0f3] flex flex-col relative font-sans">
      {/* Subtle Ambient Top Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_65%_50%_at_50%_0%,rgba(52,79,135,0.22),transparent)]"
      />

      <Header
        currentView={currentView}
        onNavigateMain={() => setCurrentView('main')}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenHistory={() => {
          setCurrentView('history');
          void fetchHistory();
        }}
        onOpenQueue={() => setIsQueueOpen(true)}
        onOpenGuide={() => setIsGuideOpen(true)}
        activeDownloadsCount={activeDownloadsCount}
        totalQueueCount={jobs.length}
        historyCount={history.length}
        engineReady={engineReady}
      />

      <main className="relative z-10 flex-1 w-full max-w-2xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-16 flex flex-col justify-start">
        {currentView === 'main' ? (
          <>
            {/* Hero Title */}
            <div className="mb-6 sm:mb-7">
              <h1 className="text-3xl sm:text-4xl font-medium text-white tracking-tight">
                MediaVault
              </h1>
              <p className="text-sm text-[#9aa0a6] mt-1.5">
                Analyze links, pick 4K–360p MP4 or MP3 audio, and download losslessly muxed media.
              </p>
            </div>

            {/* URL Input Section */}
            <div className="mb-6">
              <UrlInputSection
                url={url}
                setUrl={setUrl}
                onAnalyze={handleAnalyze}
                onClear={() => {
                  analyzeAbortRef.current?.abort();
                  setIsAnalyzing(false);
                  setUrl('');
                  setMetadata(null);
                  setAnalyzeError(null);
                }}
                isAnalyzing={isAnalyzing}
                onPasteNotice={(msg) => setNoticeMessage(msg)}
              />
            </div>

            {/* Inline Informational Notice */}
            {noticeMessage && (
              <div className="w-full p-3.5 mb-5 rounded-2xl bg-[#1a1d26] border border-[#2f3649] text-[#d1d5db] text-xs flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 text-[#8ab4f8]" />
                  <span>{noticeMessage}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setNoticeMessage(null)}
                  className="text-[#9aa0a6] hover:text-white cursor-pointer p-1"
                  aria-label="Dismiss notice"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Analyzing Spinner */}
            {isAnalyzing && (
              <div className="py-8 mb-5 rounded-2xl bg-[#181a20] border border-[#2a2e3b] flex flex-col items-center justify-center gap-2.5 text-sm text-[#9aa0a6]">
                <Loader2 className="w-5 h-5 animate-spin text-[#8ab4f8]" />
                <span>Inspecting available video & audio streams...</span>
              </div>
            )}

            {/* Analyze Error */}
            {analyzeError &&
              (isBotRestrictionError ? (
                <div className="w-full p-4 mb-5 rounded-2xl bg-[#20181b] border border-[#5a2830] text-[#f0f0f3] text-xs">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2 text-red-400 font-medium">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>YouTube Cloud IP Restriction</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAnalyzeError(null)}
                      className="text-[#9aa0a6] hover:text-white cursor-pointer"
                      title="Dismiss"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-[#d1d5db] text-xs leading-relaxed mb-3">
                    YouTube restricted automated access from this server IP. Configure{' '}
                    <code className="text-white">YT_COOKIES</code> on your backend or test an open-access platform below.
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-[#402228]">
                    <span className="text-[#9ca3af] text-[11px]">Try open media:</span>
                    <button
                      type="button"
                      onClick={() => {
                        const sampleUrl = 'https://archive.org/details/BigBuckBunny_124';
                        setUrl(sampleUrl);
                        void handleAnalyze(sampleUrl);
                      }}
                      className="px-2.5 py-1 rounded-xl bg-[#2e1d24] hover:bg-[#3d242f] text-emerald-300 border border-[#5c2b37] text-xs font-medium transition-colors cursor-pointer"
                    >
                      Test Archive.org MP4
                    </button>
                  </div>
                </div>
              ) : (
                <div className="w-full p-3.5 mb-5 rounded-2xl bg-[#20181b] border border-[#4b2730] text-red-200 text-xs flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
                    <span>{analyzeError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAnalyzeError(null)}
                    className="text-[#9aa0a6] hover:text-white text-xs cursor-pointer"
                    aria-label="Dismiss error"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}

            {/* Download Launch Error */}
            {downloadError && (
              <div className="w-full p-3.5 mb-5 rounded-2xl bg-[#20181b] border border-[#52252c] text-red-300 text-xs flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
                  <div>
                    <p className="font-medium text-red-300">Download Failed</p>
                    <p className="text-[#d1d5db] text-[11px] mt-0.5">{downloadError}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDownloadError(null)}
                  className="text-[#9aa0a6] hover:text-white text-xs cursor-pointer"
                  aria-label="Dismiss download error"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Active & Recent Session Downloads */}
            {jobs.length > 0 && (
              <div className="flex flex-col gap-3 mb-6">
                {jobs.slice(0, 3).map((job) => (
                  <DownloadProgressCard
                    key={job.jobId}
                    job={job}
                    autoSaveEnabled={autoSaveEnabled}
                    onCancel={handleCancelDownload}
                    onRetry={handleRetryJob}
                    onSaveFile={handleSaveFileToBrowser}
                    onDismiss={handleDismissJob}
                  />
                ))}
                {jobs.length > 3 && (
                  <button
                    type="button"
                    onClick={() => setIsQueueOpen(true)}
                    className="text-xs text-[#8ab4f8] hover:underline self-center py-1 cursor-pointer"
                  >
                    View all {jobs.length} downloads in Queue →
                  </button>
                )}
              </div>
            )}

            {/* Analyzed Media Preview & Format Selector */}
            {metadata && (
              <div className="mb-6">
                <MediaPreviewCard
                  metadata={metadata}
                  onStartDownload={handleStartDownload}
                  isStarting={isStartingDownload}
                  selectedOptionKey={selectedOptionKey}
                  onSelectOptionKey={setSelectedOptionKey}
                />
              </div>
            )}

            {/* Idle Capability Cards when no preview or active jobs are shown */}
            {!metadata && !isAnalyzing && jobs.length === 0 && !analyzeError && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-2">
                <div className="p-4 rounded-2xl bg-[#181a20] border border-[#242733]">
                  <div className="w-8 h-8 rounded-xl bg-[#344F87]/25 flex items-center justify-center text-[#8ab4f8] mb-2.5">
                    <Film className="w-4 h-4" />
                  </div>
                  <h3 className="text-xs font-medium text-white">4K & 9:16 Shorts</h3>
                  <p className="text-[11px] text-[#8f96a3] mt-1 leading-relaxed">
                    Automatic DASH video + audio muxing via FFmpeg up to 2160p, plus vertical 9:16 detection.
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-[#181a20] border border-[#242733]">
                  <div className="w-8 h-8 rounded-xl bg-[#344F87]/25 flex items-center justify-center text-[#8ab4f8] mb-2.5">
                    <Music className="w-4 h-4" />
                  </div>
                  <h3 className="text-xs font-medium text-white">MP3 Audio Mode</h3>
                  <p className="text-[11px] text-[#8f96a3] mt-1 leading-relaxed">
                    Extract clean high-bitrate MP3 tracks directly from supported video and audio streams.
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-[#181a20] border border-[#242733]">
                  <div className="w-8 h-8 rounded-xl bg-[#344F87]/25 flex items-center justify-center text-[#8ab4f8] mb-2.5">
                    <Shield className="w-4 h-4" />
                  </div>
                  <h3 className="text-xs font-medium text-white">Local & Guarded</h3>
                  <p className="text-[11px] text-[#8f96a3] mt-1 leading-relaxed">
                    SSRF-hardened URL validation, live SSE telemetry, and local SQLite download history.
                  </p>
                </div>
              </div>
            )}
          </>
        ) : (
          <HistorySection
            history={history}
            onRefreshHistory={fetchHistory}
            onDeleteHistoryItem={handleDeleteHistory}
            onClearHistory={handleClearAllHistory}
            onAnalyzeUrl={(historyUrl) => {
              setUrl(historyUrl);
              setCurrentView('main');
              void handleAnalyze(historyUrl);
            }}
            onSaveFile={handleSaveFileToBrowser}
            onBack={() => setCurrentView('main')}
          />
        )}
      </main>

      {/* Modals */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        autoSaveEnabled={autoSaveEnabled}
        onToggleAutoSave={handleToggleAutoSave}
      />

      <QueueModal
        isOpen={isQueueOpen}
        onClose={() => setIsQueueOpen(false)}
        jobs={jobs}
        onCancel={handleCancelDownload}
        onRetry={handleRetryJob}
        onSaveFile={handleSaveFileToBrowser}
        onDismissJob={handleDismissJob}
        onClearFinished={handleClearFinishedJobs}
      />

      <PlatformGuideModal
        isOpen={isGuideOpen}
        onClose={() => setIsGuideOpen(false)}
      />
    </div>
  );
}
