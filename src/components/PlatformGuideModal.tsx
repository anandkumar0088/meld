'use client';

import React, { useEffect } from 'react';
import { X, ShieldCheck, CheckCircle2, AlertTriangle, FileVideo, Cpu } from 'lucide-react';

interface PlatformGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PlatformGuideModal: React.FC<PlatformGuideModalProps> = ({ isOpen, onClose }) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="MediaVault User & Platform Guide"
    >
      <div
        className="relative w-full max-w-xl max-h-[88vh] bg-[#181a20] border border-[#2e3240] rounded-2xl p-5 sm:p-6 shadow-2xl overflow-y-auto text-[#f0f0f3]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-[#2a2e3b]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#344F87]/25 border border-[#344F87]/45 flex items-center justify-center text-[#8ab4f8]">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-medium text-white">Platform & Usage Guide</h2>
              <p className="text-xs text-[#9aa0a6]">Supported media formats, FFmpeg muxing, and compliance</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#9aa0a6] hover:text-white hover:bg-[#252833] transition-colors cursor-pointer"
            aria-label="Close guide"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sections */}
        <div className="mt-4 flex flex-col gap-3 text-xs text-[#c7ccd4] leading-relaxed">
          <div className="p-3.5 rounded-xl bg-[#20232c] border border-[#2e3240] flex flex-col gap-1.5">
            <h3 className="text-xs font-medium text-white flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              Authorized & Open-Access Media
            </h3>
            <p className="text-[#9aa0a6]">
              Use MediaVault only for videos where you hold the rights, have creator authorization, or the content is published under an open license (Creative Commons, Public Domain, Archive.org).
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-[#20232c] border border-[#2e3240] flex flex-col gap-1.5">
            <h3 className="text-xs font-medium text-white flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[#8ab4f8] shrink-0" />
              Lossless FFmpeg DASH Multiplexing
            </h3>
            <p className="text-[#9aa0a6]">
              1080p, 1440p (2K), and 2160p (4K) streams are typically served as separate video and audio tracks. MediaVault downloads both and muxes them with FFmpeg into a single MP4 file without quality loss, or extracts high-bitrate MP3 audio.
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-[#20232c] border border-[#2e3240] flex flex-col gap-1.5">
            <h3 className="text-xs font-medium text-white flex items-center gap-2">
              <FileVideo className="w-4 h-4 text-[#8ab4f8] shrink-0" />
              9:16 Vertical Shorts & Reels
            </h3>
            <p className="text-[#9aa0a6]">
              Vertical videos (Shorts, Reels, TikTok) are detected automatically via aspect ratio and short-edge resolution matching so 1080×1920 videos preserve full 1080p clarity.
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-[#20232c] border border-[#2e3240] flex flex-col gap-1.5">
            <h3 className="text-xs font-medium text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              Technical Limits
            </h3>
            <ul className="list-disc pl-4 space-y-1 text-[#9aa0a6]">
              <li>DRM-protected, paywalled, and private authenticated streams are blocked.</li>
              <li>Cloud datacenter IPs may encounter YouTube anti-bot gates unless cookies are configured on a dedicated worker.</li>
              <li>Temporary downloaded files expire automatically after 2 hours on disk.</li>
            </ul>
          </div>
        </div>

        {/* Footer */}
        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[#344F87] hover:bg-[#3f5fa0] text-white text-xs font-medium transition-colors cursor-pointer"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
