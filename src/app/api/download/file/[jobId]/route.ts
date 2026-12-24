import { NextRequest, NextResponse, connection } from 'next/server';
import path from 'path';
import fs from 'fs';
import { isPathSafe, isValidJobId } from '@/lib/security';
import { jobManager, TEMP_DIR } from '@/lib/job-manager';
import { normalizeBackendUrl } from '@/lib/engine';

export const maxDuration = 60;

function resolveLocalTarget(jobId: string): string | null {
  const job = jobManager.getJob(jobId);
  let targetPath = job?.filePath;

  if ((!targetPath || !fs.existsSync(/*turbopackIgnore: true*/ targetPath)) && fs.existsSync(/*turbopackIgnore: true*/ TEMP_DIR)) {
    try {
      const candidates = fs
        .readdirSync(TEMP_DIR)
        .filter(
          (f) =>
            f.startsWith(`${jobId}_`) &&
            !f.endsWith('.part') &&
            !f.endsWith('.ytdl') &&
            !f.endsWith('.tmp') &&
            !f.endsWith('.temp')
        )
        .map((f) => ({
          fullPath: path.join(TEMP_DIR, f),
          mtimeMs: fs.statSync(path.join(TEMP_DIR, f)).mtimeMs,
        }))
        .sort((a, b) => b.mtimeMs - a.mtimeMs);

      if (candidates[0]) {
        targetPath = candidates[0].fullPath;
      }
    } catch {
      // Ignore read error
    }
  }

  if (!targetPath || !fs.existsSync(/*turbopackIgnore: true*/ targetPath)) {
    return null;
  }

  return targetPath;
}

function buildFileHeaders(targetPath: string, jobId: string, size: number): Record<string, string> {
  const ext = path.extname(targetPath).toLowerCase();

  let contentType = 'application/octet-stream';
  if (ext === '.mp4') contentType = 'video/mp4';
  else if (ext === '.webm') contentType = 'video/webm';
  else if (ext === '.mkv') contentType = 'video/x-matroska';
  else if (ext === '.avi') contentType = 'video/x-msvideo';
  else if (ext === '.mov') contentType = 'video/quicktime';
  else if (ext === '.mp3') contentType = 'audio/mpeg';
  else if (ext === '.m4a') contentType = 'audio/mp4';

  const rawFilename = path.basename(targetPath).replace(`${jobId}_`, '') || `video${ext}`;
  // RFC 6266: ASCII-safe plain filename in `filename="..."`, UTF-8 percent-encoded in `filename*=UTF-8''...`
  const asciiFallback = rawFilename.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  const encodedFilename = encodeURIComponent(rawFilename);

  return {
    'Content-Type': contentType,
    'Content-Length': size.toString(),
    'Content-Disposition': `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedFilename}`,
    'Cache-Control': 'no-cache',
  };
}

export async function HEAD(
  req: NextRequest,
  { params }: { params: Promise<{ jobId: string }> }
) {
  await connection();
  const { jobId } = await params;

  if (!isValidJobId(jobId)) {
    return new Response(null, { status: 400 });
  }

  const targetPath = resolveLocalTarget(jobId);
  if (!targetPath) {
    const backendUrl = normalizeBackendUrl(process.env.MEDIAVAULT_BACKEND_URL);
    if (backendUrl) {
      try {
        const res = await fetch(`${backendUrl}/api/download/file/${jobId}`, {
          method: 'HEAD',
          signal: AbortSignal.timeout(15000),
        });
        return new Response(null, { status: res.status });
      } catch {
        return new Response(null, { status: 502 });
      }
    }
    return new Response(null, { status: 404 });
  }

  if (!isPathSafe(TEMP_DIR, path.basename(targetPath))) {
    return new Response(null, { status: 403 });
  }

  const stat = fs.statSync(/*turbopackIgnore: true*/ targetPath);
  return new Response(null, {
    status: 200,
    headers: buildFileHeaders(targetPath, jobId, stat.size),
  });
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ jobId: string }> }
) {
  await connection();
  const { jobId } = await params;

  if (!isValidJobId(jobId)) {
    return NextResponse.json({ error: 'Invalid Job ID' }, { status: 400 });
  }

  const backendUrl = normalizeBackendUrl(process.env.MEDIAVAULT_BACKEND_URL);
  const targetPath = resolveLocalTarget(jobId);

  if (!targetPath) {
    if (backendUrl) {
      return NextResponse.redirect(`${backendUrl}/api/download/file/${jobId}`, 307);
    }
    return NextResponse.json({ error: 'Requested media file not found or expired.' }, { status: 404 });
  }

  if (!isPathSafe(TEMP_DIR, path.basename(targetPath))) {
    return NextResponse.json({ error: 'Access denied.' }, { status: 403 });
  }

  const stat = fs.statSync(/*turbopackIgnore: true*/ targetPath);

  const nodeStream = fs.createReadStream(/*turbopackIgnore: true*/ targetPath);
  const webStream = new ReadableStream({
    start(controller) {
      nodeStream.on('data', (chunk) => controller.enqueue(chunk));
      nodeStream.on('end', () => controller.close());
      nodeStream.on('error', (err) => controller.error(err));
    },
    cancel() {
      nodeStream.destroy();
    },
  });

  return new Response(webStream, {
    headers: buildFileHeaders(targetPath, jobId, stat.size),
  });
}
