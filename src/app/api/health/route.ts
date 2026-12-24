import fs from 'fs';
import path from 'path';
import { NextRequest, NextResponse, connection } from 'next/server';
import {
  findPythonBinary,
  getFfmpegPath,
  getLocalYtDlpVersion,
  isDownloadEngineAvailable,
} from '@/lib/engine';
import { getStorageMode } from '@/lib/db';
import { jobManager } from '@/lib/job-manager';

export const maxDuration = 15;

export async function GET(req: NextRequest) {
  await connection();

  const pythonCmd = findPythonBinary();
  const ffmpegPath = getFfmpegPath();
  const ytDlpVersion = getLocalYtDlpVersion();
  const downloadAvailable = isDownloadEngineAvailable();
  const backendUrl = process.env.MEDIAVAULT_BACKEND_URL || null;
  const storageMode = getStorageMode();
  const tempStats = jobManager.getTempStats();
  const activeJobs = jobManager.getActiveJobsCount();

  // Test dedicated backend worker availability if configured
  let backendWorkerDetails: Record<string, unknown> | null = null;
  let backendWorkerStatus = backendUrl ? 'untested' : 'not_configured';

  if (backendUrl) {
    try {
      const targetUrl = `${backendUrl.replace(/\/+$/, '')}/health`;
      const res = await fetch(targetUrl, { signal: AbortSignal.timeout(4000) });
      if (res.ok) {
        backendWorkerDetails = await res.json();
        backendWorkerStatus = 'healthy';
      } else {
        backendWorkerStatus = `error_status_${res.status}`;
      }
    } catch (err: unknown) {
      backendWorkerStatus = `unreachable: ${(err as Error).message}`;
    }
  }

  // Only probe HTTP /api/extract on Vercel where python serverless rewrites exist
  let pythonFunctionStatus = 'local_script';
  let pythonFunctionDetails: unknown = null;
  const extractScriptExists = fs.existsSync(path.resolve(process.cwd(), 'api', 'extract.py'));

  if (process.env.VERCEL) {
    try {
      const originUrl = req.nextUrl.origin;
      const testEndpoint = `${originUrl}/api/extract`;
      const res = await fetch(testEndpoint, {
        method: 'GET',
        headers: {
          'x-vercel-protection-bypass':
            req.headers.get('x-vercel-protection-bypass') ||
            process.env.VERCEL_AUTOMATION_BYPASS_SECRET ||
            '',
        },
        signal: AbortSignal.timeout(5000),
      });

      if (res.ok) {
        const data = await res.json();
        pythonFunctionStatus = 'reachable';
        pythonFunctionDetails = data;
      } else {
        pythonFunctionStatus = `error_status_${res.status}`;
      }
    } catch (err: unknown) {
      pythonFunctionStatus = `unreachable: ${(err as Error).message}`;
    }
  } else {
    pythonFunctionStatus = extractScriptExists && pythonCmd ? 'ready' : 'unavailable';
    pythonFunctionDetails = {
      scriptPresent: extractScriptExists,
      ytDlpVersion,
    };
  }

  return NextResponse.json({
    success: true,
    status: 'operational',
    timestamp: new Date().toISOString(),
    environment: {
      nodeVersion: process.version,
      platform: process.platform,
      isVercel: Boolean(process.env.VERCEL),
    },
    storage: {
      mode: storageMode,
      tempFilesCount: tempStats.fileCount,
      tempBytes: tempStats.totalBytes,
    },
    engines: {
      localPython: {
        available: pythonCmd !== null,
        binary: pythonCmd,
        ytDlpVersion,
      },
      ffmpeg: {
        available: ffmpegPath !== null,
        path: ffmpegPath,
      },
      vercelPythonExtractor: {
        status: pythonFunctionStatus,
        details: pythonFunctionDetails,
      },
      downloadWorker: {
        mode: backendUrl
          ? 'external_worker'
          : downloadAvailable
          ? 'local_process'
          : 'serverless_restricted',
        available: Boolean(backendUrl || downloadAvailable),
        backendUrlConfigured: Boolean(backendUrl),
        status: backendWorkerStatus,
        activeJobs,
        details: backendWorkerDetails,
        description: backendUrl
          ? 'Routing download jobs to dedicated external worker service.'
          : downloadAvailable
          ? 'Executing downloads with local host Python and FFmpeg engine.'
          : 'Serverless deployment mode: direct DASH multiplexing requires a dedicated background worker.',
      },
    },
  });
}
