import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  isValidFormatId,
  sanitizeOutputExtension,
  validateAndNormalizeUrl,
} from '@/lib/security';
import { jobManager } from '@/lib/job-manager';
import { isDownloadEngineAvailable, normalizeBackendUrl } from '@/lib/engine';
import { saveDownloadRecord } from '@/lib/db';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { url, title, thumbnail, formatId, ext, quality, uploader, duration, upscale4k, isVertical } = body;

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

    // 2. Check if local Python and FFmpeg are available
    if (!isDownloadEngineAvailable()) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Direct media downloading and stream multiplexing require a server environment with Python and FFmpeg installed. On Vercel serverless, video extraction and analysis are fully functional. To enable server-side video downloading on production, connect a dedicated backend worker via MEDIAVAULT_BACKEND_URL or run the application in a Docker/Node environment.',
          code: 'SERVERLESS_ENVIRONMENT_LIMITATION',
        },
        { status: 503 }
      );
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
