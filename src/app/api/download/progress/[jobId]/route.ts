import { NextRequest, connection } from 'next/server';
import { jobManager } from '@/lib/job-manager';
import { DownloadJob } from '@/lib/types';
import { isValidJobId } from '@/lib/security';
import { updateDownloadStatus } from '@/lib/db';
import { normalizeBackendUrl } from '@/lib/engine';

export const maxDuration = 60;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ jobId: string }> }
) {
  await connection();
  const { jobId } = await params;

  if (!isValidJobId(jobId)) {
    return new Response(JSON.stringify({ error: 'Invalid Job ID' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // 1. Proxy SSE from external dedicated backend if configured and keep DB synced
  const backendUrl = normalizeBackendUrl(process.env.MEDIAVAULT_BACKEND_URL);
  if (backendUrl) {
    try {
      const targetUrl = `${backendUrl}/api/download/progress/${jobId}`;
      const backendRes = await fetch(targetUrl, {
        headers: { Accept: 'text/event-stream' },
        signal: req.signal,
      });

      if (backendRes.ok && backendRes.body) {
        const reader = backendRes.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let streamClosed = false;

        const passthrough = new ReadableStream({
          async pull(controller) {
            if (streamClosed) return;
            try {
              const { done, value } = await reader.read();
              if (done) {
                streamClosed = true;
                try {
                  controller.close();
                } catch {
                  // Stream already closed
                }
                return;
              }
              if (!streamClosed) {
                controller.enqueue(value);
              }

              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split(/\r?\n/);
              buffer = lines.pop() ?? '';
              for (const line of lines) {
                if (line.startsWith('data:')) {
                  try {
                    const parsed = JSON.parse(line.slice(5).trim()) as DownloadJob;
                    if (
                      parsed.status === 'completed' ||
                      parsed.status === 'failed' ||
                      parsed.status === 'cancelled'
                    ) {
                      updateDownloadStatus(jobId, parsed.status, {
                        errorMessage: parsed.errorMessage,
                        fileSize: parsed.fileSize,
                      });
                    }
                  } catch {
                    // Ignore partial JSON
                  }
                }
              }
            } catch (err) {
              if (!streamClosed) {
                streamClosed = true;
                try {
                  controller.error(err);
                } catch {
                  // Ignore closed stream error
                }
              }
            }
          },
          cancel() {
            streamClosed = true;
            reader.cancel().catch(() => {});
          },
        });

        return new Response(passthrough, {
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
          },
        });
      }
    } catch {
      // Fallback to local job lookup
    }
  }

  const initialJob = jobManager.getJob(jobId);

  if (!initialJob) {
    return new Response(JSON.stringify({ error: 'Job not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const encoder = new TextEncoder();
  let cleanupFn: (() => void) | null = null;

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      let interval: ReturnType<typeof setInterval> | null = null;
      let unsubscribe: (() => void) | null = null;

      const closeStream = () => {
        if (closed) return;
        closed = true;
        if (interval) {
          clearInterval(interval);
          interval = null;
        }
        if (unsubscribe) {
          unsubscribe();
          unsubscribe = null;
        }
        try {
          controller.close();
        } catch {
          // Ignore
        }
      };

      cleanupFn = () => {
        if (interval) {
          clearInterval(interval);
          interval = null;
        }
        if (unsubscribe) {
          unsubscribe();
          unsubscribe = null;
        }
        closed = true;
      };

      const sendEvent = (job: DownloadJob) => {
        if (closed) return;
        try {
          const data = `data: ${JSON.stringify(job)}\n\n`;
          controller.enqueue(encoder.encode(data));

          if (
            job.status === 'completed' ||
            job.status === 'failed' ||
            job.status === 'cancelled'
          ) {
            setTimeout(closeStream, 400);
          }
        } catch {
          closeStream();
        }
      };

      unsubscribe = jobManager.subscribe(jobId, sendEvent);

      // Heartbeat ping every 15s to keep connection open
      interval = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(': heartbeat\n\n'));
        } catch {
          closeStream();
        }
      }, 15000);

      req.signal.addEventListener('abort', closeStream);
    },
    cancel() {
      cleanupFn?.();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
