'use client';

import React, { useState } from 'react';
import {
  Download,
  Clock,
  User,
  Check,
  CheckCircle2,
  Film,
  Smartphone,
  Music,
  Eye,
  ShieldCheck,
  Loader2,
  Gauge,
} from 'lucide-react';
import { VideoMetadata, VideoFormatOption } from '@/lib/types';

export function getFormatOptionKey(fmt: VideoFormatOption): string {
  return `${fmt.qualityLabel}:${fmt.ext}:${fmt.isUpscaled ? 'upscale' : 'native'}:${fmt.formatId}`;
}

interface MediaPreviewCardProps {
  metadata: VideoMetadata;
  onStartDownload: (format: VideoFormatOption) => void;
  isStarting: boolean;
  selectedOptionKey?: string;
  onSelectOptionKey?: (key: string) => void;
}

function formatViewCount(views?: number): string | null {
  if (!views || views <= 0) return null;
  if (views >= 1_000_000) return `${(views / 1_000_000).toFixed(1)}M views`;
  if (views >= 1_000) return `${(views / 1_000).toFixed(1)}K views`;
  return `${views.toLocaleString()} views`;
}

function formatCodecLabel(vcodec?: string): string | null {
  if (!vcodec || vcodec === 'none') return null;
  const c = vcodec.toLowerCase();
  if (c.startsWith('av01') || c.includes('av1')) return 'AV1';
  if (c.startsWith('vp9') || c.startsWith('vp09')) return 'VP9';
  if (c.startsWith('avc1') || c.includes('h264')) return 'H.264';
  if (c.startsWith('hev1') || c.startsWith('hvc1') || c.includes('hevc')) return 'HEVC';
  return c.split('.')[0].toUpperCase();
}

export const MediaPreviewCard: React.FC<MediaPreviewCardProps> = ({
  metadata,
  onStartDownload,
  isStarting,
  selectedOptionKey: controlledOptionKey,
  onSelectOptionKey,
}) => {
  const defaultFmt =
    metadata.formats.find((f) => !f.isUpscaled) || metadata.formats[0];
  const [internalOptionKey, setInternalOptionKey] = useState<string>(
    defaultFmt ? getFormatOptionKey(defaultFmt) : ''
  );
  const [failedThumbUrl, setFailedThumbUrl] = useState<string | null>(null);

  const selectedOptionKey = controlledOptionKey ?? internalOptionKey;
  const handleSelectOption = (fmt: VideoFormatOption) => {
    const key = getFormatOptionKey(fmt);
    if (onSelectOptionKey) {
      onSelectOptionKey(key);
    } else {
      setInternalOptionKey(key);
    }
  };

  const selectedFormat =
    metadata.formats.find((f) => getFormatOptionKey(f) === selectedOptionKey) ||
    defaultFmt;

  const videoFormats = metadata.formats.filter((f) => f.qualityLabel !== 'Audio Only');
  const audioFormats = metadata.formats.filter((f) => f.qualityLabel === 'Audio Only');
  const viewsLabel = formatViewCount(metadata.viewCount);
  const showThumbnail = Boolean(metadata.thumbnail && failedThumbUrl !== metadata.thumbnail);

  const maxFps = Math.max(0, ...videoFormats.map((f) => f.fps || 0));
  const hasNative4k = videoFormats.some(
    (f) => !f.isUpscaled && (f.qualityLabel === '8K' || f.qualityLabel === '4K')
  );
  const topNativeQuality = videoFormats.find((f) => !f.isUpscaled)?.qualityLabel;

  const getQualityBadge = (fmt: VideoFormatOption) => {
    if (fmt.qualityLabel === '8K') return '4320p 8K';
    if (fmt.qualityLabel === '4K') return fmt.isUpscaled ? '2160p 4K' : '2160p 4K';
    if (fmt.qualityLabel === '2K') return '1440p 2K';
    if (fmt.qualityLabel === 'Audio Only') {
      return fmt.ext === 'm4a' ? 'M4A Native Audio' : 'MP3 320k Audio';
    }
    return fmt.qualityLabel;
  };

  const streamDescription = selectedFormat
    ? selectedFormat.qualityLabel === 'Audio Only'
      ? selectedFormat.ext === 'm4a'
        ? 'Original native AAC M4A stream (no lossy transcoding)'
        : '320 kbps high-bitrate MP3 audio extraction (via FFmpeg)'
      : selectedFormat.isUpscaled
      ? `4K UHD detail-enhanced mastering (${selectedFormat.width}×${selectedFormat.height} · deblock + CAS sharpen + CRF 15)`
      : selectedFormat.requiresMerge
      ? `Video + ${selectedFormat.abr ? `${selectedFormat.abr}k ` : ''}best audio losslessly muxed via FFmpeg`
      : 'Direct progressive stream with audio included'
    : '';

  return (
    <div className="w-full bg-[#181a20] border border-[#2a2e3b] rounded-2xl p-4 sm:p-5 text-[#f0f0f3] shadow-lg shadow-black/20">
      {/* Media Header */}
      <div className="flex flex-col sm:flex-row gap-4 items-start">
        {/* Thumbnail */}
        <div className="relative w-full sm:w-52 aspect-video rounded-xl overflow-hidden bg-[#111216] border border-[#2a2e3b] shrink-0">
          {showThumbnail ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={metadata.thumbnail}
              alt={metadata.title}
              referrerPolicy="no-referrer"
              onError={() => setFailedThumbUrl(metadata.thumbnail || '')}
              className={`w-full h-full ${metadata.isVertical ? 'object-contain bg-black/60' : 'object-cover'}`}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[#7c8392]">
              <Film className="w-8 h-8" />
            </div>
          )}

          {metadata.durationFormatted && (
            <div className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-md bg-black/80 backdrop-blur-xs text-[11px] font-mono font-medium text-[#f0f0f3]">
              {metadata.durationFormatted}
            </div>
          )}

          {metadata.isVertical && (
            <div className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-[#344F87]/95 text-[10px] font-medium text-white flex items-center gap-1 shadow-xs">
              <Smartphone className="w-3 h-3" />
              <span>9:16 Vertical</span>
            </div>
          )}
        </div>

        {/* Metadata Info */}
        <div className="flex-1 min-w-0 flex flex-col justify-between self-stretch">
          <div>
            <h2 className="text-base sm:text-[17px] font-medium text-white line-clamp-2 leading-snug">
              {metadata.title}
            </h2>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#9aa0a6] mt-2">
              {metadata.uploader && (
                <div className="flex items-center gap-1 truncate max-w-[200px]">
                  <User className="w-3.5 h-3.5 shrink-0 text-[#8ab4f8]" />
                  <span className="truncate">{metadata.uploader}</span>
                </div>
              )}
              {metadata.durationFormatted && (
                <div className="flex items-center gap-1 shrink-0">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{metadata.durationFormatted}</span>
                </div>
              )}
              {viewsLabel && (
                <div className="flex items-center gap-1 shrink-0">
                  <Eye className="w-3.5 h-3.5" />
                  <span>{viewsLabel}</span>
                </div>
              )}
            </div>

            {/* Capability Badges */}
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {hasNative4k && topNativeQuality ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#344F87]/30 border border-[#8ab4f8]/30 text-[11px] font-medium text-[#b8d2ff]">
                  {topNativeQuality === '8K' ? 'Native 8K UHD' : 'Native 4K UHD'}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#344F87]/25 border border-[#8ab4f8]/25 text-[11px] font-medium text-[#b8d2ff]">
                  4K Detail Enhance
                </span>
              )}
              {maxFps >= 50 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-[11px] font-medium text-emerald-300">
                  <Gauge className="w-3 h-3" />
                  {Math.round(maxFps)}fps
                </span>
              )}
              {metadata.license && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-300">
                  <ShieldCheck className="w-3 h-3" />
                  <span className="truncate max-w-[200px]">{metadata.license}</span>
                </span>
              )}
            </div>
          </div>

          {streamDescription && (
            <div className="mt-3 flex items-center gap-1.5 text-xs text-[#9aa0a6]">
              <Check className="w-3.5 h-3.5 text-[#8ab4f8] shrink-0" />
              <span>{streamDescription}</span>
            </div>
          )}
        </div>
      </div>

      {/* Format Selection */}
      <div className="mt-5 pt-4 border-t border-[#2a2e3b]">
        {videoFormats.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-medium text-[#9aa0a6]">Video quality</span>
              {selectedFormat?.qualityLabel !== 'Audio Only' && selectedFormat?.filesizeFormatted && (
                <span className="text-xs text-[#9aa0a6] font-mono">
                  {selectedFormat.width && selectedFormat.height
                    ? `${selectedFormat.width}×${selectedFormat.height} · `
                    : ''}
                  {selectedFormat.isUpscaled ? 'FFmpeg 4K' : `Est. ${selectedFormat.filesizeFormatted}`}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {videoFormats.map((fmt) => {
                const optionKey = getFormatOptionKey(fmt);
                const isSelected = optionKey === (selectedFormat ? getFormatOptionKey(selectedFormat) : '');
                const isHighFps = Boolean(fmt.fps && fmt.fps >= 50);
                const codecLabel = fmt.isUpscaled ? '4K ENHANCE' : formatCodecLabel(fmt.vcodec);
                return (
                  <button
                    key={optionKey}
                    type="button"
                    onClick={() => handleSelectOption(fmt)}
                    title={
                      fmt.width && fmt.height
                        ? `${fmt.width}×${fmt.height}${fmt.fps ? ` @ ${Math.round(fmt.fps)}fps` : ''}${codecLabel ? ` (${codecLabel})` : ''}`
                        : fmt.resolution
                    }
                    className={`px-3 py-2.5 rounded-xl text-left transition-all cursor-pointer border flex flex-col gap-1 ${
                      isSelected
                        ? 'bg-[#344F87]/35 text-white border-[#8ab4f8]/70 ring-1 ring-[#8ab4f8]/30'
                        : 'bg-[#20232c] text-[#c7ccd4] hover:text-white hover:bg-[#262a35] border-[#2e3240]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-medium flex items-center gap-1.5 flex-wrap">
                        <span>{getQualityBadge(fmt)}</span>
                        {fmt.fps ? (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-mono ${
                              isHighFps
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                : 'bg-white/10 text-[#b4bac4]'
                            }`}
                          >
                            {Math.round(fmt.fps)}fps
                          </span>
                        ) : null}
                      </span>
                      {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-[#8ab4f8] shrink-0" />}
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[#9aa0a6] font-mono gap-1">
                      <span className="uppercase truncate">
                        {fmt.ext}
                        {codecLabel ? ` · ${codecLabel}` : ''}
                      </span>
                      <span className="truncate shrink-0">
                        {fmt.isUpscaled ? '4K Encode' : fmt.filesizeFormatted || 'Auto'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Audio Only Options */}
        {audioFormats.length > 0 && (
          <div className={videoFormats.length > 0 ? 'mt-4' : ''}>
            <span className="text-xs font-medium text-[#9aa0a6] block mb-2">Audio extraction</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {audioFormats.map((fmt) => {
                const optionKey = getFormatOptionKey(fmt);
                const isSelected = optionKey === (selectedFormat ? getFormatOptionKey(selectedFormat) : '');
                const isM4a = fmt.ext === 'm4a';
                return (
                  <button
                    key={optionKey}
                    type="button"
                    onClick={() => handleSelectOption(fmt)}
                    className={`px-3.5 py-2.5 rounded-xl text-left transition-all cursor-pointer border flex items-center justify-between gap-3 ${
                      isSelected
                        ? 'bg-[#344F87]/35 text-white border-[#8ab4f8]/70 ring-1 ring-[#8ab4f8]/30'
                        : 'bg-[#20232c] text-[#c7ccd4] hover:text-white hover:bg-[#262a35] border-[#2e3240]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-[#344F87]/25 flex items-center justify-center text-[#8ab4f8] shrink-0">
                        <Music className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-medium flex items-center gap-1.5">
                          <span>{isM4a ? 'Original Audio (M4A)' : 'Best MP3 (320 kbps)'}</span>
                        </div>
                        <div className="text-[11px] text-[#9aa0a6] truncate">{fmt.resolution}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-mono text-[#9aa0a6]">
                        {fmt.filesizeFormatted || 'Auto'}
                      </span>
                      {isSelected && <CheckCircle2 className="w-4 h-4 text-[#8ab4f8]" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Download CTA Footer */}
        <div className="mt-5 pt-4 border-t border-[#242733] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-[#9aa0a6]">
            {selectedFormat ? (
              <span>
                Selected:{' '}
                <strong className="text-[#f0f0f3] font-medium">
                  {getQualityBadge(selectedFormat)}
                  {selectedFormat.isUpscaled ? ' (Upscaled)' : ''}
                </strong>
                {selectedFormat.fps ? ` · ${Math.round(selectedFormat.fps)}fps` : ''} ·{' '}
                <span className="uppercase font-mono">{selectedFormat.ext}</span>
                {!selectedFormat.isUpscaled && selectedFormat.filesizeFormatted
                  ? ` · ${selectedFormat.filesizeFormatted}`
                  : ''}
              </span>
            ) : (
              <span>No compatible formats detected for this media URL.</span>
            )}
          </div>

          <button
            type="button"
            onClick={() => selectedFormat && onStartDownload(selectedFormat)}
            disabled={isStarting || !selectedFormat}
            className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-[#344F87] hover:bg-[#3f5fa0] active:bg-[#2a4170] text-white text-sm font-medium transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
          >
            {isStarting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Starting...</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>
                  Download {selectedFormat ? getQualityBadge(selectedFormat) : ''}
                  {selectedFormat?.isUpscaled ? ' (Enhanced)' : ''}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
