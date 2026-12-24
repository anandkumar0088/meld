import { execFileSync, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { QualityLabel, VideoFormatOption, VideoMetadata } from './types';

let cachedPythonCmd: string | null = null;
let pythonChecked = false;

let cachedFfmpegPath: string | null = null;
let ffmpegChecked = false;

let cachedYtDlpVersion: string | null = null;
let ytDlpChecked = false;

/**
 * Normalizes MEDIAVAULT_BACKEND_URL so missing schemes or trailing slashes don't break fetch().
 */
export function normalizeBackendUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/**
 * Dynamically probes for a working Python binary with yt-dlp in the local environment.
 * On Vercel Node.js serverless functions, OS python3 lacks yt-dlp, so return null
 * to route analysis cleanly to /api/extract or MEDIAVAULT_BACKEND_URL.
 */
export function findPythonBinary(): string | null {
  if (process.env.VERCEL) {
    return null;
  }
  if (pythonChecked) {
    return cachedPythonCmd;
  }
  pythonChecked = true;

  const candidates = [
    process.env.PYTHON_PATH,
    process.env.PYTHON_BIN,
    'python3',
    'python',
    'py',
  ].filter(Boolean) as string[];

  for (const cmd of candidates) {
    try {
      const out = execFileSync(/*turbopackIgnore: true*/ cmd, ['--version'], {
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 2500,
        encoding: 'utf-8',
      }).trim();

      if (out.toLowerCase().includes('python')) {
        try {
          const ver = execFileSync(
            /*turbopackIgnore: true*/ cmd,
            ['-c', 'import yt_dlp; print(yt_dlp.version.__version__)'],
            { encoding: 'utf-8', timeout: 3500, stdio: ['ignore', 'pipe', 'ignore'] }
          ).trim();
          cachedPythonCmd = cmd;
          cachedYtDlpVersion = ver || null;
          ytDlpChecked = true;
          console.log(`[MediaVault Engine] Detected Python + yt-dlp: ${cmd} (${out}, yt-dlp ${ver})`);
          return cmd;
        } catch {
          // Python binary found without yt_dlp; continue probing
        }
      }
    } catch {
      // Continue checking next candidate
    }
  }

  console.warn('[MediaVault Engine] No local Python executable with yt-dlp found in environment.');
  cachedPythonCmd = null;
  return null;
}

/**
 * Automatically locates the FFmpeg binary on Windows or Linux without throwing.
 */
export function getFfmpegPath(): string | null {
  if (process.env.VERCEL) {
    return null;
  }
  if (ffmpegChecked) {
    return cachedFfmpegPath;
  }
  ffmpegChecked = true;

  // 1. Check environment variable
  if (process.env.FFMPEG_PATH && fs.existsSync(/*turbopackIgnore: true*/ process.env.FFMPEG_PATH)) {
    cachedFfmpegPath = process.env.FFMPEG_PATH;
    return cachedFfmpegPath;
  }

  // 2. Discover via imageio-ffmpeg python package if Python is available
  const pythonCmd = findPythonBinary();
  if (pythonCmd) {
    try {
      const pyOutput = execFileSync(
        /*turbopackIgnore: true*/ pythonCmd,
        ['-c', 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'],
        { encoding: 'utf-8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] }
      ).trim();

      if (pyOutput && fs.existsSync(pyOutput)) {
        cachedFfmpegPath = pyOutput;
        return cachedFfmpegPath;
      }
    } catch {
      // Continue to next fallback
    }
  }

  // 3. Fallback to system PATH using platform-appropriate lookup
  try {
    const isWin = process.platform === 'win32';
    const lookupBin = isWin ? 'where.exe' : 'which';
    const whereOutput = execFileSync(lookupBin, ['ffmpeg'], {
      encoding: 'utf-8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const firstLine = whereOutput.split(/\r?\n/)[0].trim();
    if (firstLine && fs.existsSync(firstLine)) {
      cachedFfmpegPath = firstLine;
      return cachedFfmpegPath;
    }
  } catch {
    // Continue to next check
  }

  // 4. Test if 'ffmpeg' command executes directly
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore', timeout: 2500 });
    cachedFfmpegPath = 'ffmpeg';
    return cachedFfmpegPath;
  } catch {
    // FFmpeg is not installed
  }

  cachedFfmpegPath = null;
  return null;
}

/**
 * Checks local yt-dlp version if available.
 */
export function getLocalYtDlpVersion(): string | null {
  if (process.env.VERCEL) return null;
  if (ytDlpChecked) return cachedYtDlpVersion;
  const pythonCmd = findPythonBinary();
  if (!pythonCmd) return null;
  if (ytDlpChecked) return cachedYtDlpVersion;
  ytDlpChecked = true;
  try {
    const version = execFileSync(
      /*turbopackIgnore: true*/ pythonCmd,
      ['-m', 'yt_dlp', '--version'],
      { encoding: 'utf-8', timeout: 3500, stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();
    cachedYtDlpVersion = version || null;
    return cachedYtDlpVersion;
  } catch {
    return null;
  }
}

/**
 * Checks if local server downloading and multiplexing is possible.
 */
export function isDownloadEngineAvailable(): boolean {
  return findPythonBinary() !== null;
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return 'Unknown size';
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = bytes;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex++;
  }
  return `${size.toFixed(1)} ${units[unitIndex]}`;
}

export function formatDuration(seconds?: number): string {
  if (!seconds || seconds <= 0) return '0:00';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);

  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

interface RawYtDlpFormat {
  format_id?: string;
  format_note?: string;
  ext?: string;
  width?: number;
  height?: number;
  resolution?: string;
  fps?: number;
  vcodec?: string;
  acodec?: string;
  filesize?: number;
  filesize_approx?: number;
  tbr?: number;
  vbr?: number;
  abr?: number;
  protocol?: string;
  url?: string;
}

interface RawYtDlpOutput {
  id: string;
  title: string;
  description?: string;
  duration?: number;
  thumbnail?: string;
  uploader?: string;
  uploader_url?: string;
  view_count?: number;
  webpage_url?: string;
  original_url?: string;
  width?: number;
  height?: number;
  aspect_ratio?: number;
  license?: string;
  url?: string;
  ext?: string;
  vcodec?: string;
  acodec?: string;
  fps?: number;
  filesize?: number;
  filesize_approx?: number;
  tbr?: number;
  formats?: RawYtDlpFormat[];
}

function parseYtDlpError(stderrData: string): string {
  if (stderrData.includes('DRM')) {
    return 'This content is protected by DRM and cannot be downloaded.';
  }
  if (stderrData.includes('Private video')) {
    return 'This video is private and cannot be downloaded.';
  }
  if (stderrData.includes('Video unavailable') || stderrData.includes('404')) {
    return 'The requested video was not found or is unavailable.';
  }
  if (stderrData.includes('Sign in') || stderrData.includes('bot')) {
    return 'YouTube has restricted automated access on this cloud server IP. Please configure YT_COOKIES on your backend server or try another video platform (e.g. Archive.org, Vimeo, SoundCloud).';
  }
  if (stderrData.trim()) {
    const lines = stderrData.trim().split(/\r?\n/);
    const lastLine = lines[lines.length - 1];
    return lastLine.replace(/^ERROR:\s*/i, '');
  }
  return 'Failed to extract video information.';
}

/**
 * Extracts and maps video metadata.
 * Prioritizes dedicated backend worker if MEDIAVAULT_BACKEND_URL is configured,
 * then local Python engine, and finally Vercel Python Function (/api/extract).
 */
export async function extractMetadata(
  videoUrl: string,
  incomingHeaders?: Headers | Record<string, string | null | undefined> | string
): Promise<VideoMetadata> {
  // Mode 0: Dedicated external worker service (FastAPI)
  const backendUrl = normalizeBackendUrl(process.env.MEDIAVAULT_BACKEND_URL);
  if (backendUrl) {
    try {
      const targetUrl = `${backendUrl}/api/analyze`;
      console.log(`[MediaVault Engine] Delegating extraction to dedicated backend: ${targetUrl}`);
      const res = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: videoUrl }),
        signal: AbortSignal.timeout(45000),
      });

      const data = await res.json();
      if (res.ok && data.success && data.data) {
        return data.data as VideoMetadata;
      }
      if (data && (data.detail || data.error)) {
        const errorDetail = data.detail || data.error;
        throw new Error(typeof errorDetail === 'string' ? errorDetail : JSON.stringify(errorDetail));
      }
    } catch (err: unknown) {
      const msg = (err as Error).message || '';
      if (
        msg.includes('restricted automated access') ||
        msg.includes('DRM') ||
        msg.includes('private') ||
        msg.includes('unavailable') ||
        msg.includes('YT_COOKIES')
      ) {
        throw err;
      }
      console.warn(`[MediaVault Engine] External backend extraction failed: ${msg}. Attempting fallback.`);
    }
  }

  const pythonCmd = findPythonBinary();

  // Mode 1: Local execution via detected Python executable
  if (pythonCmd) {
    const extractScript = path.resolve(process.cwd(), 'api', 'extract.py');
    const ffmpeg = getFfmpegPath();
    const args: string[] = [];

    if (fs.existsSync(/*turbopackIgnore: true*/ extractScript)) {
      args.push(extractScript, videoUrl);
    } else {
      args.push(
        '-m',
        'yt_dlp',
        '--dump-json',
        '--no-playlist',
        '--no-warnings',
        '--no-color',
        '--js-runtimes',
        'node',
        '--remote-components',
        'ejs:github'
      );
      if (ffmpeg) {
        args.push('--ffmpeg-location', ffmpeg);
      }
      args.push(videoUrl);
    }

    return new Promise((resolve, reject) => {
      const child = spawn(/*turbopackIgnore: true*/ pythonCmd, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdoutData = '';
      let stderrData = '';

      child.stdout.on('data', (chunk: Buffer) => {
        stdoutData += chunk.toString('utf-8');
      });

      child.stderr.on('data', (chunk: Buffer) => {
        stderrData += chunk.toString('utf-8');
      });

      child.on('close', (code: number) => {
        if (code !== 0) {
          const errMessage = parseYtDlpError(stderrData);
          console.error('[MediaVault Engine] Extraction failed:', errMessage);
          return reject(new Error(errMessage));
        }

        try {
          const parsed = JSON.parse(stdoutData.trim());
          if (parsed.formats && Array.isArray(parsed.formats)) {
            return resolve(parsed as VideoMetadata);
          }
          const metadata = processRawMetadata(parsed as RawYtDlpOutput, videoUrl);
          resolve(metadata);
        } catch (err: unknown) {
          reject(new Error(`Failed to parse media metadata: ${(err as Error).message}`));
        }
      });

      child.on('error', (err: Error) => {
        console.error('[MediaVault Engine] Process spawn error:', err.message);
        reject(new Error(`Failed to execute extraction engine: ${err.message}`));
      });
    });
  }

  // Mode 2: Vercel Serverless environment - delegate to Python Function (/api/extract.py or /api/extract)
  let baseUrl = '';

  const getHeader = (name: string): string | null => {
    if (!incomingHeaders || typeof incomingHeaders === 'string') return null;
    if (typeof (incomingHeaders as Headers).get === 'function') {
      return (incomingHeaders as Headers).get(name);
    }
    const record = incomingHeaders as Record<string, string | null | undefined>;
    return record[name] || record[name.toLowerCase()] || null;
  };

  const xForwardedHost = getHeader('x-forwarded-host')?.split(',')[0].trim() || null;
  const xForwardedProto = getHeader('x-forwarded-proto')?.split(',')[0].trim() || 'https';
  const reqHost = getHeader('host')?.split(',')[0].trim() || null;

  if (xForwardedHost) {
    baseUrl = `${xForwardedProto}://${xForwardedHost}`;
  } else if (reqHost) {
    baseUrl = `${xForwardedProto}://${reqHost}`;
  } else if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    baseUrl = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  } else if (process.env.VERCEL_URL) {
    baseUrl = `https://${process.env.VERCEL_URL}`;
  } else if (typeof incomingHeaders === 'string' && incomingHeaders.startsWith('http')) {
    baseUrl = incomingHeaders;
  } else {
    baseUrl = 'http://localhost:3000';
  }

  baseUrl = baseUrl.replace(/\/+$/, '');

  const fetchHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  const bypassHeader = getHeader('x-vercel-protection-bypass') || process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  if (bypassHeader) {
    fetchHeaders['x-vercel-protection-bypass'] = bypassHeader;
  }
  const cookieHeader = getHeader('cookie');
  if (cookieHeader) {
    fetchHeaders['cookie'] = cookieHeader;
  }
  const authHeader = getHeader('authorization');
  if (authHeader) {
    fetchHeaders['authorization'] = authHeader;
  }

  const candidateEndpoints = [
    `${baseUrl}/api/extract`,
    `${baseUrl}/api/extract.py`,
  ];

  let lastError: Error | null = null;

  for (const endpoint of candidateEndpoints) {
    console.log(`[MediaVault Engine] Delegating extraction to Vercel Python runtime: ${endpoint}`);

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: fetchHeaders,
        body: JSON.stringify({ url: videoUrl }),
        signal: AbortSignal.timeout(55000),
      });

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        const text = await res.text();
        const snippet = text.slice(0, 160).replace(/\s+/g, ' ');
        throw new Error(`Endpoint returned non-JSON response (status ${res.status}): ${snippet}`);
      }

      const data = await res.json();
      if (data && data.success === false) {
        throw new Error(data.error || 'Video extraction failed on the target platform.');
      }

      if (!res.ok) {
        throw new Error(`Python extraction function returned status ${res.status}`);
      }

      return data.data as VideoMetadata;
    } catch (err: unknown) {
      lastError = err instanceof Error ? err : new Error(String(err));
      const msg = lastError.message;
      if (
        msg.includes('restricted automated access') ||
        msg.includes('Platform requires login') ||
        msg.includes('DRM') ||
        msg.includes('private') ||
        msg.includes('unavailable') ||
        msg.includes('bot verification') ||
        msg.includes('Sign in') ||
        msg.includes('YT_COOKIES')
      ) {
        throw lastError;
      }
      console.warn(`[MediaVault Engine] Request to ${endpoint} failed: ${lastError.message}`);
    }
  }

  const errMsg = lastError ? lastError.message : 'No endpoint succeeded';
  console.error('[MediaVault Engine] All Python function endpoints failed:', errMsg);
  throw new Error(
    `Video extraction engine is unavailable. Neither local Python nor Vercel Python function was reachable (${errMsg}).`
  );
}

function isStoryboardFormat(f: RawYtDlpFormat): boolean {
  return f.ext === 'mhtml' || f.protocol === 'mhtml' || f.vcodec === 'images';
}

export function processRawMetadata(raw: RawYtDlpOutput, originalUrl: string): VideoMetadata {
  const duration = raw.duration || 0;
  const isVertical =
    Boolean(raw.height && raw.width && raw.height > raw.width) ||
    Boolean(raw.aspect_ratio && raw.aspect_ratio < 1) ||
    originalUrl.includes('/shorts/') ||
    originalUrl.includes('/reel/') ||
    originalUrl.includes('tiktok.com');

  let rawFormats: RawYtDlpFormat[] = (raw.formats || []).filter((f) => !isStoryboardFormat(f));

  // Handle single-format direct media URLs where yt-dlp omits `formats`
  if (rawFormats.length === 0 && raw.url) {
    rawFormats = [
      {
        format_id: 'best',
        ext: raw.ext || 'mp4',
        width: raw.width,
        height: raw.height,
        fps: raw.fps,
        vcodec: raw.vcodec,
        acodec: raw.acodec,
        filesize: raw.filesize,
        filesize_approx: raw.filesize_approx,
        tbr: raw.tbr,
        url: raw.url,
      },
    ];
  }

  const parsedOptions: VideoFormatOption[] = [];

  const qualityTargets: Array<{
    label: QualityLabel;
    dimCap: number;
    minHeight: number;
    maxHeight: number;
    name: string;
  }> = [
    { label: '4K', dimCap: 2160, minHeight: 2160, maxHeight: 99999, name: '2160p (4K UHD)' },
    { label: '2K', dimCap: 1440, minHeight: 1440, maxHeight: 2160, name: '1440p (2K QHD)' },
    { label: '1080p', dimCap: 1080, minHeight: 1080, maxHeight: 1440, name: '1080p (Full HD)' },
    { label: '720p', dimCap: 720, minHeight: 720, maxHeight: 1080, name: '720p (HD)' },
    { label: '480p', dimCap: 480, minHeight: 480, maxHeight: 720, name: '480p (SD)' },
    { label: '360p', dimCap: 360, minHeight: 360, maxHeight: 480, name: '360p (Data Saver)' },
    { label: '240p', dimCap: 240, minHeight: 144, maxHeight: 360, name: '240p (Low)' },
  ];

  const audioCandidates = rawFormats.filter(
    (f) => f.vcodec === 'none' && f.acodec && f.acodec !== 'none'
  );
  const bestAudio = [...audioCandidates].sort((a, b) => (b.abr || 0) - (a.abr || 0))[0];

  for (const target of qualityTargets) {
    const matchingStreams = rawFormats.filter((f) => {
      if (f.vcodec === 'none') return false;
      const h = f.height || 0;
      const w = f.width || 0;
      // For vertical video, short edge is width (e.g. 1080x1920 -> 1080p)
      const qualityEdge = isVertical && w > 0 && h > 0 ? Math.min(h, w) : h;
      const note = (f.format_note || '').toLowerCase();
      const res = (f.resolution || '').toLowerCase();

      if (target.label === '4K') {
        return qualityEdge >= 2160 || w >= 3840 || note.includes('2160p') || note.includes('4k') || res.includes('3840x');
      }
      if (target.label === '2K') {
        return (qualityEdge >= 1440 && qualityEdge < 2160) || (w >= 2560 && w < 3840 && !isVertical) || note.includes('1440p') || note.includes('2k');
      }
      if (target.label === '1080p') {
        return (qualityEdge >= 1080 && qualityEdge < 1440) || (w >= 1920 && w < 2560 && !isVertical) || note.includes('1080p') || note.includes('fhd');
      }
      if (target.label === '720p') {
        return (qualityEdge >= 720 && qualityEdge < 1080) || (w >= 1280 && w < 1920 && !isVertical) || note.includes('720p');
      }
      if (target.label === '480p') {
        return (qualityEdge >= 480 && qualityEdge < 720) || note.includes('480p');
      }
      if (target.label === '360p') {
        return (qualityEdge >= 360 && qualityEdge < 480) || note.includes('360p');
      }
      if (target.label === '240p') {
        return qualityEdge >= 144 && qualityEdge < 360;
      }
      return false;
    });

    if (matchingStreams.length > 0) {
      // Prefer mp4/H.264 compatibility when bitrates are close, otherwise highest bitrate
      matchingStreams.sort((a, b) => {
        const scoreA = (a.tbr || a.vbr || 0) + (a.ext === 'mp4' ? 50 : 0);
        const scoreB = (b.tbr || b.vbr || 0) + (b.ext === 'mp4' ? 50 : 0);
        return scoreB - scoreA;
      });
      const best = matchingStreams[0];

      const hasAudio = Boolean(best.acodec && best.acodec !== 'none');
      const requiresMerge = !hasAudio;
      const rawId = best.format_id || 'best';

      let formatId = rawId;
      if (requiresMerge) {
        const dimFilter = isVertical ? `width<=${target.dimCap}` : `height<=${target.dimCap}`;
        formatId = `${rawId}+140/${rawId}+ba/bestvideo[${dimFilter}]+bestaudio/best[${dimFilter}]/best`;
      }

      let approxBytes = best.filesize || best.filesize_approx;
      if (!approxBytes && duration > 0 && best.tbr) {
        approxBytes = Math.round((best.tbr * 1024 * duration) / 8);
      }
      if (requiresMerge && bestAudio) {
        const audioBytes =
          bestAudio.filesize ||
          bestAudio.filesize_approx ||
          (bestAudio.abr ? Math.round((bestAudio.abr * 1024 * duration) / 8) : 0);
        approxBytes = (approxBytes || 0) + audioBytes;
      }

      parsedOptions.push({
        formatId,
        qualityLabel: target.label,
        resolution: target.name,
        ext: 'mp4',
        fps: best.fps,
        filesizeApprox: approxBytes || undefined,
        filesizeFormatted: formatBytes(approxBytes),
        hasAudio: true,
        requiresMerge,
        vcodec: best.vcodec,
        acodec: hasAudio ? best.acodec : bestAudio?.acodec || 'aac',
        width: best.width,
        height: best.height,
      });
    }
  }

  // Fallback for video formats without height metadata
  const videoCandidates = rawFormats.filter((f) => f.vcodec !== 'none');
  if (parsedOptions.length === 0 && videoCandidates.length > 0) {
    const best = videoCandidates[videoCandidates.length - 1];
    const hasAudio = Boolean(best.acodec && best.acodec !== 'none');
    const approxBytes = best.filesize || best.filesize_approx;
    parsedOptions.push({
      formatId: best.format_id || 'b',
      qualityLabel: 'Best',
      resolution: best.width && best.height ? `${best.width}×${best.height}` : 'Best Available',
      ext: 'mp4',
      fps: best.fps,
      filesizeApprox: approxBytes || undefined,
      filesizeFormatted: formatBytes(approxBytes),
      hasAudio: true,
      requiresMerge: !hasAudio,
      vcodec: best.vcodec,
      acodec: hasAudio ? best.acodec : bestAudio?.acodec || 'aac',
      width: best.width,
      height: best.height,
    });
  }

  // Audio-Only option (MP3)
  if (audioCandidates.length > 0) {
    const topAudio = bestAudio;
    let audioBytes = topAudio.filesize || topAudio.filesize_approx;
    if (!audioBytes && duration > 0 && topAudio.abr) {
      audioBytes = Math.round((topAudio.abr * 1024 * duration) / 8);
    }

    parsedOptions.push({
      formatId: 'ba/b',
      qualityLabel: 'Audio Only',
      resolution: topAudio.abr ? `${Math.round(topAudio.abr)} kbps Audio` : 'High Quality Audio',
      ext: 'mp3',
      filesizeApprox: audioBytes || undefined,
      filesizeFormatted: formatBytes(audioBytes),
      hasAudio: true,
      requiresMerge: false,
      acodec: topAudio.acodec || 'mp3',
    });
  }

  return {
    id: raw.id,
    title: raw.title || 'Untitled Video',
    description: raw.description,
    thumbnail: raw.thumbnail,
    duration,
    durationFormatted: formatDuration(duration),
    uploader: raw.uploader || 'Unknown Author',
    uploaderUrl: raw.uploader_url,
    viewCount: raw.view_count,
    originalUrl,
    isVertical,
    aspectRatio: raw.aspect_ratio,
    license: raw.license,
    formats: parsedOptions,
  };
}
