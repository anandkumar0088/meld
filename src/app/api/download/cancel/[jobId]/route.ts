import { NextRequest, NextResponse } from 'next/server';
import { jobManager } from '@/lib/job-manager';
import { isValidJobId } from '@/lib/security';
import { updateDownloadStatus } from '@/lib/db';
import { normalizeBackendUrl } from '@/lib/engine';

export const maxDuration = 60;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ jobId: string }> }
) {
  const { jobId } = await params;

  if (!isValidJobId(jobId)) {
    return NextResponse.json({ success: false, error: 'Invalid Job ID' }, { status: 400 });
  }

  const backendUrl = normalizeBackendUrl(process.env.MEDIAVAULT_BACKEND_URL);
  if (backendUrl) {
    try {
      const targetUrl = `${backendUrl}/api/download/cancel/${jobId}`;
      const res = await fetch(targetUrl, { method: 'POST', signal: AbortSignal.timeout(15000) });
      const data = await res.json();
      updateDownloadStatus(jobId, 'cancelled', { errorMessage: 'Cancelled by user' });
      return NextResponse.json(data, { status: res.status });
    } catch {
      // Fallback to local
    }
  }

  const success = jobManager.cancelJob(jobId);
  return NextResponse.json({ success });
}
