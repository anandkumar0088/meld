import { NextRequest, NextResponse, connection } from 'next/server';
import { jobManager } from '@/lib/job-manager';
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
    return NextResponse.json({ success: false, error: 'Invalid Job ID' }, { status: 400 });
  }

  const backendUrl = normalizeBackendUrl(process.env.MEDIAVAULT_BACKEND_URL);
  if (backendUrl) {
    try {
      const targetUrl = `${backendUrl}/api/download/status/${jobId}`;
      const res = await fetch(targetUrl, { signal: AbortSignal.timeout(15000) });
      const data = await res.json();
      if (res.ok && data?.job) {
        const st = data.job.status;
        if (st === 'completed' || st === 'failed' || st === 'cancelled') {
          updateDownloadStatus(jobId, st, {
            errorMessage: data.job.errorMessage,
            fileSize: data.job.fileSize,
          });
        }
      }
      return NextResponse.json(data, { status: res.status });
    } catch {
      // Fallback to local
    }
  }

  const job = jobManager.getJob(jobId);

  if (!job) {
    return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
  }

  return NextResponse.json({ success: true, job });
}
