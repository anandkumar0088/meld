import { NextRequest, NextResponse } from 'next/server';
import { connection } from 'next/server';
import { resolveDirectStream } from '@/lib/engine';
import {
  isValidFormatId,
  sanitizeFilename,
  sanitizeOutputExtension,
  validateAndNormalizeUrl,
} from '@/lib/security';

export const maxDuration = 60;

const MIME_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
};

function buildAttachmentDisposition(filename: string): string {
  const asciiFallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const encodedFilename = encodeURIComponent(filename).replace(
    /['()*!]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedFilename}`;
}

async function handleStreamRequest(req: NextRequest, isHead: boolean): Promise<Response> {
  await connection();

  try {
    const search = req.nextUrl.searchParams;
    const rawUrl = search.get('url') || '';
    const formatId = search.get('formatId') || '';
    const rawTitle = search.get('title') || 'video';
    const requestedExt = sanitizeOutputExtension(search.get('ext') || undefined);

    const validation = validateAndNormalizeUrl(rawUrl);
    if (!validation.valid || !validation.url) {
      return NextResponse.json(
        { success: false, error: validation.error || 'Invalid video URL.' },
        { status: 400 }
      );
    }

    if (!isValidFormatId(formatId)) {
      return NextResponse.json(
        { success: false, error: 'Invalid format selector specified.' },
        { status: 400 }
      );
    }

    if (formatId.includes('+')) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Merged DASH streams require FFmpeg on MEDIAVAULT_BACKEND_URL. Select Native MP4 or Original Audio (M4A).',
        },
        { status: 422 }
      );
    }

    const resolved = await resolveDirectStream(validation.url, formatId, req.headers);

    if (requestedExt === 'mp3' && resolved.ext !== 'mp3') {
      return NextResponse.json(
        {
          success: false,
          error:
            'MP3 320 kbps transcoding requires FFmpeg (MEDIAVAULT_BACKEND_URL). Use Original Audio (M4A) for direct download.',
        },
        { status: 422 }
      );
    }

    const cdnValidation = validateAndNormalizeUrl(resolved.streamUrl);
    if (!cdnValidation.valid || !cdnValidation.url) {
      return NextResponse.json(
        { success: false, error: 'Resolved media stream URL failed security validation.' },
        { status: 502 }
      );
    }

    const upstreamHeaders = new Headers();
    for (const [key, val] of Object.entries(resolved.httpHeaders || {})) {
      if (val) {
        upstreamHeaders.set(key, val);
      }
    }
    const rangeHeader = req.headers.get('range');
    if (rangeHeader) {
      upstreamHeaders.set('Range', rangeHeader);
    }

    const upstreamRes = await fetch(cdnValidation.url, {
      method: isHead ? 'HEAD' : 'GET',
      headers: upstreamHeaders,
      redirect: 'follow',
      signal: req.signal,
    });

    if (!upstreamRes.ok && upstreamRes.status !== 206) {
      return NextResponse.json(
        {
          success: false,
          error: `Upstream media CDN rejected stream request (${upstreamRes.status}).`,
        },
        { status: 502 }
      );
    }

    const finalExt = sanitizeOutputExtension(resolved.ext || requestedExt);
    const cleanTitle = sanitizeFilename(rawTitle || resolved.title || 'video', 'video');
    const finalFilename = `${cleanTitle}.${finalExt}`;
    const contentType = MIME_TYPES[finalExt] || 'application/octet-stream';

    const headers = new Headers({
      'Content-Type': contentType,
      'Content-Disposition': buildAttachmentDisposition(finalFilename),
      'Cache-Control': 'no-store',
    });

    const contentLength = upstreamRes.headers.get('content-length');
    if (contentLength) {
      headers.set('Content-Length', contentLength);
    } else if (
      upstreamRes.status === 200 &&
      typeof resolved.filesize === 'number' &&
      resolved.filesize > 0
    ) {
      headers.set('Content-Length', String(Math.round(resolved.filesize)));
    }

    const contentRange = upstreamRes.headers.get('content-range');
    if (contentRange) {
      headers.set('Content-Range', contentRange);
    }
    const acceptRanges = upstreamRes.headers.get('accept-ranges');
    if (acceptRanges) {
      headers.set('Accept-Ranges', acceptRanges);
    }

    if (isHead) {
      return new Response(null, { status: upstreamRes.status, headers });
    }

    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      headers,
    });
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      return new Response(null, { status: 499 });
    }
    const msg = err instanceof Error ? err.message : 'Direct stream download failed.';
    return NextResponse.json({ success: false, error: msg }, { status: 502 });
  }
}

export async function GET(req: NextRequest) {
  return handleStreamRequest(req, false);
}

export async function HEAD(req: NextRequest) {
  return handleStreamRequest(req, true);
}
