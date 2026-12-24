'use client';

import React, { useState, useRef } from 'react';
import { Link2, Clipboard, X, ArrowRight, Loader2, Check, Sparkles } from 'lucide-react';

interface UrlInputSectionProps {
  url: string;
  setUrl: (url: string) => void;
  onAnalyze: (urlToAnalyze?: string) => void;
  onClear: () => void;
  isAnalyzing: boolean;
  onPasteNotice?: (message: string) => void;
}

const SAMPLE_VIDEOS = [
  {
    label: 'Archive.org (Open MP4)',
    badge: 'Open',
    url: 'https://archive.org/details/BigBuckBunny_124',
  },
  {
    label: 'Big Buck Bunny (4K 60fps)',
    badge: '4K',
    url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
  },
  {
    label: 'Shorts Guide (Vertical)',
    badge: '9:16',
    url: 'https://www.youtube.com/watch?v=TvsvNdj2rxM',
  },
  {
    label: 'Blender Teaser (1080p)',
    badge: 'HD',
    url: 'https://www.youtube.com/watch?v=gWw23EYM9VM',
  },
];

export const UrlInputSection: React.FC<UrlInputSectionProps> = ({
  url,
  setUrl,
  onAnalyze,
  onClear,
  isAnalyzing,
  onPasteNotice,
}) => {
  const [pasteSuccess, setPasteSuccess] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handlePaste = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        onPasteNotice?.(
          'Clipboard paste requires HTTPS or localhost. Tap the link box and paste manually (Ctrl+V / long-press Paste).'
        );
        inputRef.current?.focus();
        return;
      }
      const text = await navigator.clipboard.readText();
      const trimmed = text.trim();
      if (!trimmed) {
        onPasteNotice?.('Clipboard is empty. Copy a video link first.');
        inputRef.current?.focus();
        return;
      }
      setUrl(trimmed);
      setPasteSuccess(true);
      setTimeout(() => setPasteSuccess(false), 1800);
      if (/^https?:\/\//i.test(trimmed) || /^[a-z0-9.-]+\.[a-z]{2,}\//i.test(trimmed)) {
        onAnalyze(trimmed);
      }
    } catch {
      onPasteNotice?.('Clipboard access was blocked by the browser. Press Ctrl+V inside the link box.');
      inputRef.current?.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !isAnalyzing && url.trim()) {
      e.preventDefault();
      onAnalyze();
    }
  };

  return (
    <div className="w-full">
      {/* Main Outlined Input Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center bg-[#181a20] border border-[#2e3240] focus-within:border-[#8ab4f8]/70 focus-within:ring-2 focus-within:ring-[#344F87]/35 rounded-2xl p-1.5 gap-2 shadow-lg shadow-black/25 transition-all">
        <div className="flex items-center flex-1 min-w-0 px-3 gap-2.5">
          <Link2 className="w-4 h-4 text-[#8ab4f8] shrink-0" />
          <input
            ref={inputRef}
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="Paste video or audio link (YouTube, Archive.org, Vimeo, Shorts...)"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isAnalyzing}
            aria-label="Video URL"
            className="w-full py-2.5 bg-transparent text-sm sm:text-[15px] text-[#f0f0f3] placeholder-[#6b7280] focus:outline-none disabled:opacity-50"
          />

          {url && !isAnalyzing && (
            <button
              type="button"
              onClick={onClear}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[#9aa0a6] hover:text-white hover:bg-[#252833] transition-colors shrink-0 cursor-pointer"
              title="Clear link"
              aria-label="Clear link"
            >
              <X className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={handlePaste}
            disabled={isAnalyzing}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-[#d1d5db] hover:text-white bg-[#22252f] hover:bg-[#2b2f3c] border border-[#2e3240] transition-colors shrink-0 cursor-pointer disabled:opacity-50"
            title="Paste link from clipboard"
          >
            {pasteSuccess ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-300">Pasted</span>
              </>
            ) : (
              <>
                <Clipboard className="w-3.5 h-3.5 text-[#8ab4f8]" />
                <span>Paste</span>
              </>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => onAnalyze()}
          disabled={isAnalyzing || !url.trim()}
          className="flex items-center justify-center gap-2 px-5 py-2.5 sm:py-3 rounded-xl bg-[#344F87] hover:bg-[#3f5fa0] active:bg-[#2a4170] text-white font-medium text-sm transition-all shadow-sm disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer shrink-0"
        >
          {isAnalyzing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Analyzing...</span>
            </>
          ) : (
            <>
              <span>Analyze</span>
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>
      </div>

      {/* Quick Test Sample Chips */}
      <div className="mt-3.5 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-[11px] text-[#7c8392] flex items-center gap-1 mr-0.5">
          <Sparkles className="w-3 h-3 text-[#8ab4f8]" />
          Quick test:
        </span>
        {SAMPLE_VIDEOS.map((sample) => (
          <button
            key={sample.url}
            type="button"
            onClick={() => {
              setUrl(sample.url);
              onAnalyze(sample.url);
            }}
            disabled={isAnalyzing}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#181a20] hover:bg-[#22252f] border border-[#2a2e3b] hover:border-[#3b4254] text-[#b4bac4] hover:text-white transition-colors text-[11px] cursor-pointer disabled:opacity-50"
          >
            <span className="px-1.5 py-0.5 rounded-md bg-[#344F87]/30 text-[#8ab4f8] font-mono text-[10px]">
              {sample.badge}
            </span>
            <span>{sample.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
};
