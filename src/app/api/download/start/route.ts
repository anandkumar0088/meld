import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  isValidFormatId,
  sanitizeFilename,
  sanitizeOutputExtension,
  validateAndNormalizeUrl,
} from '@/lib/security';
import { jobManager } from '@/lib/job-manager';
import { isDownloadEngineAvailable, normalizeBackendUrl, resolveDirectStream } from '@/lib/engine';
import { saveDownloadRecord } from '@/lib/db';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      url,
      title,
      thumbnail,
      formatId,
      ext,
      quality,
      uploader,
      duration,
      upscale4k,
      isVertical,
      requiresMerge,
    } = body;

    const validation = validateAndNormalizeUrl(url);
    if (!validation.valid || !validation.url) {
      return NextResponse.json(
        { success: false, error: validation.error || 'Invalid video URL.' },
        { status: 400 }
      );
    }

    if (!formatId || !title || typeof title !== 'string') {
      return NextResponse.json(
        { success: false, error: 'Missing format selection or video title.' },
        { status: 400 }
      );
    }

    if (!isValidFormatId(formatId)) {
      return NextResponse.json(
        { success: false, error: 'Invalid format selector specified.' },
        { status: 400 }
      );
    }

    const safeExt = sanitizeOutputExtension(ext);
    const cleanTitle = title.trim().slice(0, 300) || 'Untitled Video';
    const cleanQuality = typeof quality === 'string' && quality.trim() ? quality.trim().slice(0, 40) : 'Best';

    // 1. Check if external dedicated download worker is configured
    const backendUrl = normalizeBackendUrl(process.env.MEDIAVAULT_BACKEND_URL);
    if (backendUrl) {
      const targetUrl = `${backendUrl}/api/download/start`;
      try {
        const res = await fetch(targetUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: validation.url,
            title: cleanTitle,
            thumbnail,
            formatId,
            ext: safeExt,
            quality: cleanQuality,
            uploader,
            duration,
            upscale4k: Boolean(upscale4k),
            isVertical: Boolean(isVertical),
          }),
          signal: AbortSignal.timeout(30000),
        });
        const data = await res.json();
        if (res.ok && data.success && data.jobId) {
          saveDownloadRecord({
            id: randomUUID(),
            jobId: data.jobId,
            url: validation.url,
            title: cleanTitle,
            uploader,
            duration,
            thumbnail,
            quality: cleanQuality,
            format: safeExt,
            status: 'queued',
          });
        }
        return NextResponse.json(data, { status: res.status });
      } catch (proxyErr: unknown) {
        return NextResponse.json(
          {
            success: false,
            error: `Failed to reach external download backend: ${(proxyErr as Error).message}`,
          },
          { status: 502 }
        );
      }
    }

    // 2. Serverless fallback when no local Python+FFmpeg and no dedicated backend are attached
    if (!isDownloadEngineAvailable()) {
      const needsFfmpeg =
        Boolean(upscale4k) || Boolean(requiresMerge) || String(formatId).includes('+');

      if (needsFfmpeg) {
        return NextResponse.json(
          {
            success: false,
            error:
              '4K Detail Enhance and merged DASH streams require FFmpeg on a dedicated worker (MEDIAVAULT_BACKEND_URL). For instant serverless downloads on Vercel, select a Native MP4 or Original Audio (M4A) option.',
            code: 'SERVERLESS_ENVIRONMENT_LIMITATION',
          },
          { status: 503 }
        );
      }

      try {
        const resolved = await resolveDirectStream(validation.url, formatId, req.headers);

        if (safeExt === 'mp3' && resolved.ext !== 'mp3') {
          return NextResponse.json(
            {
              success: false,
              error:
                'MP3 320 kbps transcoding requires FFmpeg (MEDIAVAULT_BACKEND_URL). Select "Original Audio (M4A)" for instant direct download on Vercel.',
              code: 'SERVERLESS_MP3_REQUIRES_FFMPEG',
            },
            { status: 422 }
          );
        }

        const cdnCheck = validateAndNormalizeUrl(resolved.streamUrl);
        if (!cdnCheck.valid || !cdnCheck.url) {
          return NextResponse.json(
            { success: false, error: 'Resolved CDN media stream failed security validation.' },
            { status: 502 }
          );
        }

        const actualExt = sanitizeOutputExtension(resolved.ext || safeExt);
        const safeBaseTitle = sanitizeFilename(cleanTitle, 'video');
        const directJobId = randomUUID();

        saveDownloadRecord({
          id: randomUUID(),
          jobId: directJobId,
          url: validation.url,
          title: cleanTitle,
          uploader,
          duration,
          thumbnail,
          quality: cleanQuality,
          format: actualExt,
          filesize:
            typeof resolved.filesize === 'number' && resolved.filesize > 0
              ? Math.round(resolved.filesize)
              : undefined,
          status: 'completed',
        });

        const streamParams = new URLSearchParams({
          url: validation.url,
          formatId,
          title: safeBaseTitle,
          ext: actualExt,
        });

        return NextResponse.json({
          success: true,
          mode: 'direct',
          jobId: directJobId,
          directUrl: `/api/download/stream?${streamParams.toString()}`,
          filename: `${safeBaseTitle}.${actualExt}`,
        });
      } catch (directErr: unknown) {
        const msg =
          directErr instanceof Error
            ? directErr.message
            : 'Direct stream resolution failed in serverless mode.';
        return NextResponse.json(
          {
            success: false,
            error: msg,
            code: 'SERVERLESS_DIRECT_STREAM_ERROR',
          },
          { status: 422 }
        );
      }
    }

    // 3. Launch local background download job
    const job = jobManager.createJob({
      url: validation.url,
      title: cleanTitle,
      thumbnail,
      formatId,
      ext: safeExt,
      quality: cleanQuality,
      uploader,
      duration,
      upscale4k: Boolean(upscale4k),
      isVertical: Boolean(isVertical),
    });

    return NextResponse.json({
      success: true,
      jobId: job.jobId,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to initialize download job.';
    return NextResponse.json(
      { success: false, error: msg },
      { status: 500 }
    );
  }
}
