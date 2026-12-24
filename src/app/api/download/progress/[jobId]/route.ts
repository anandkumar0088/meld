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

        const passthrough = new ReadableStream({
          async pull(controller) {
            try {
              const { done, value } = await reader.read();
              if (done) {
                controller.close();
                return;
              }
              controller.enqueue(value);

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
              controller.error(err);
            }
          },
          cancel() {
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

  const stream = new ReadableStream({
    start(controller) {
      const sendEvent = (job: DownloadJob) => {
        try {
          const data = `data: ${JSON.stringify(job)}\n\n`;
          controller.enqueue(encoder.encode(data));

          if (
            job.status === 'completed' ||
            job.status === 'failed' ||
            job.status === 'cancelled'
          ) {
            setTimeout(() => {
              try {
                controller.close();
              } catch {
                // Ignore
              }
            }, 500);
          }
        } catch {
          // Controller might already be closed
        }
      };

      const unsubscribe = jobManager.subscribe(jobId, sendEvent);

      // Heartbeat ping every 15s to keep connection open
      const interval = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': heartbeat\n\n'));
        } catch {
          clearInterval(interval);
        }
      }, 15000);

      req.signal.addEventListener('abort', () => {
        clearInterval(interval);
        unsubscribe();
      });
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
