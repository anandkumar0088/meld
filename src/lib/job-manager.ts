import { spawn, ChildProcess, execFileSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import { randomUUID } from 'crypto';
import { DownloadJob } from './types';
import { getFfmpegPath, findPythonBinary } from './engine';
import { sanitizeFilename, sanitizeOutputExtension } from './security';
import { saveDownloadRecord, updateDownloadStatus } from './db';

// On Vercel serverless functions, only /tmp is writable (cwd /var/task is read-only)
export const TEMP_DIR = process.env.VERCEL
  ? path.join('/tmp', 'mediavault_temp')
  : path.resolve(process.cwd(), 'temp_downloads');

function ensureTempDir(): void {
  try {
    if (!fs.existsSync(TEMP_DIR)) {
      fs.mkdirSync(TEMP_DIR, { recursive: true });
    }
  } catch (err) {
    console.warn('[MediaVault JobManager] Unable to create temp directory:', (err as Error).message);
  }
}

// Strip ANSI color escape sequences if yt-dlp emits any
function stripAnsi(input: string): string {
  return input.replace(/\x1b\[[0-9;]*m/g, '');
}

class JobManager {
  private jobs: Map<string, DownloadJob> = new Map();
  private processes: Map<string, ChildProcess> = new Map();
  private subscribers: Map<string, Set<(job: DownloadJob) => void>> = new Map();
  private cleanupStarted = false;

  constructor() {
    if (!this.cleanupStarted) {
      this.cleanupStarted = true;
      const timer = setInterval(() => this.cleanupOldFiles(), 30 * 60 * 1000);
      if (typeof timer.unref === 'function') {
        timer.unref();
      }
    }
  }

  public createJob(params: {
    url: string;
    title: string;
    thumbnail?: string;
    formatId: string;
    ext: string;
    quality: string;
    uploader?: string;
    duration?: string;
    upscale4k?: boolean;
    isVertical?: boolean;
  }): DownloadJob {
    const jobId = randomUUID();
    const cleanTitle = sanitizeFilename(params.title);
    const safeExt = sanitizeOutputExtension(params.ext);

    const job: DownloadJob = {
      jobId,
      url: params.url,
      title: params.title,
      thumbnail: params.thumbnail,
      formatId: params.formatId,
      ext: safeExt,
      quality: params.quality,
      status: 'queued',
      percent: 0,
      speed: '0 KB/s',
      eta: '--:--',
      downloadedBytes: 0,
      totalBytes: 0,
      createdAt: new Date().toISOString(),
      upscale4k: Boolean(params.upscale4k),
      isVertical: Boolean(params.isVertical),
    };

    this.jobs.set(jobId, job);

    // Persist initial record in SQLite
    saveDownloadRecord({
      id: randomUUID(),
      jobId,
      url: params.url,
      title: params.title,
      uploader: params.uploader,
      duration: params.duration,
      thumbnail: params.thumbnail,
      quality: params.quality,
      format: safeExt,
      status: 'queued',
    });

    ensureTempDir();

    // Start processing in background
    this.startDownload(jobId, cleanTitle);

    return job;
  }

  public getJob(jobId: string): DownloadJob | undefined {
    return this.jobs.get(jobId);
  }

  public getActiveJobsCount(): number {
    let count = 0;
    for (const job of this.jobs.values()) {
      if (job.status === 'queued' || job.status === 'downloading' || job.status === 'merging') {
        count++;
      }
    }
    return count;
  }

  public getTempStats(): { fileCount: number; totalBytes: number } {
    try {
      if (!fs.existsSync(TEMP_DIR)) return { fileCount: 0, totalBytes: 0 };
      const files = fs.readdirSync(TEMP_DIR);
      let totalBytes = 0;
      let fileCount = 0;
      for (const file of files) {
        try {
          const stats = fs.statSync(path.join(TEMP_DIR, file));
          if (stats.isFile()) {
            fileCount++;
            totalBytes += stats.size;
          }
        } catch {
          // Ignore individual stat error
        }
      }
      return { fileCount, totalBytes };
    } catch {
      return { fileCount: 0, totalBytes: 0 };
    }
  }

  public subscribe(jobId: string, listener: (job: DownloadJob) => void): () => void {
    if (!this.subscribers.has(jobId)) {
      this.subscribers.set(jobId, new Set());
    }
    this.subscribers.get(jobId)!.add(listener);

    const current = this.jobs.get(jobId);
    if (current) {
      listener({ ...current });
    }

    return () => {
      const set = this.subscribers.get(jobId);
      if (set) {
        set.delete(listener);
        if (set.size === 0) {
          this.subscribers.delete(jobId);
        }
      }
    };
  }

  private notify(jobId: string): void {
    const job = this.jobs.get(jobId);
    if (!job) return;

    const set = this.subscribers.get(jobId);
    if (set) {
      for (const listener of set) {
        try {
          listener({ ...job });
        } catch {
          // Ignore listener failures
        }
      }
    }
  }

  private startDownload(jobId: string, cleanTitle: string): void {
    const job = this.jobs.get(jobId);
    if (!job) return;

    const pythonCmd = findPythonBinary();
    if (!pythonCmd) {
      job.status = 'failed';
      job.errorMessage =
        'Download engine is unavailable: Python was not found in this environment. Video analysis is available via Vercel Python runtime, but local downloading requires Python on the host.';
      console.error(`[MediaVault Download] Job ${jobId} failed: Python binary not found in environment.`);
      updateDownloadStatus(jobId, 'failed', { errorMessage: job.errorMessage });
      this.notify(jobId);
      return;
    }

    const ffmpeg = getFfmpegPath();
    if ((job.ext === 'mp3' || job.upscale4k) && !ffmpeg) {
      job.status = 'failed';
      job.errorMessage = job.upscale4k
        ? 'FFmpeg is required to upscale videos to 4K. Install imageio-ffmpeg or add FFmpeg to PATH.'
        : 'FFmpeg is required to extract MP3 audio. Install imageio-ffmpeg or add FFmpeg to PATH.';
      updateDownloadStatus(jobId, 'failed', { errorMessage: job.errorMessage });
      this.notify(jobId);
      return;
    }

    const outputTemplate = path.join(TEMP_DIR, `${jobId}_${cleanTitle.substring(0, 50)}.%(ext)s`);

    const args = [
      '-m',
      'yt_dlp',
      '--js-runtimes',
      'node',
      '--remote-components',
      'ejs:github',
      '--no-playlist',
      '--no-warnings',
      '--no-color',
      '--newline',
      '--progress-template',
      'PROGRESS:%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s|%(progress.downloaded_bytes)s|%(progress.total_bytes,progress.total_bytes_estimate)s|%(progress.status)s',
      '-o',
      outputTemplate,
    ];

    if (ffmpeg) {
      args.splice(2, 0, '--ffmpeg-location', ffmpeg);
    }

    if (job.ext === 'mp3') {
      const audioFormat =
        job.formatId && job.formatId !== 'ba/b'
          ? `${job.formatId}/ba/b`
          : 'ba/b';
      args.push('-f', audioFormat, '-x', '--audio-format', 'mp3', '--audio-quality', '320K');
    } else if (job.ext === 'm4a') {
      const audioFormat = job.formatId || 'ba[ext=m4a]/ba/b';
      if (ffmpeg) {
        args.push('-f', audioFormat, '-x', '--audio-format', 'm4a', '--audio-quality', '0');
      } else {
        args.push('-f', audioFormat);
      }
    } else {
      const videoFormat = job.formatId
        ? `${job.formatId}/bestvideo+bestaudio/best`
        : 'bestvideo+bestaudio/best';
      args.push('-f', videoFormat);
      if (ffmpeg) {
        args.push('--merge-output-format', job.ext || 'mp4');
      }
    }

    args.push(job.url);

    job.status = 'downloading';
    this.notify(jobId);
    updateDownloadStatus(jobId, 'downloading');

    const child = spawn(/*turbopackIgnore: true*/ pythonCmd, args, {
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    this.processes.set(jobId, child);

    child.stdout.on('data', (chunk: Buffer) => {
      const text = stripAnsi(chunk.toString('utf-8'));
      const lines = text.split(/\r?\n/);

      for (const line of lines) {
        if (line.startsWith('PROGRESS:')) {
          const parts = line.replace('PROGRESS:', '').split('|');
          if (parts.length >= 6) {
            const percentStr = parts[0].replace('%', '').trim();
            const percent = parseFloat(percentStr);
            const speed = parts[1].trim();
            const eta = parts[2].trim();
            const downloaded = parseInt(parts[3], 10);
            const total = parseInt(parts[4], 10);

            if (!isNaN(percent)) job.percent = Math.min(100, Math.max(0, percent));
            if (speed && speed !== 'NA' && speed !== 'Unknown') job.speed = speed;
            if (eta && eta !== 'NA' && eta !== 'Unknown') job.eta = eta;
            if (!isNaN(downloaded) && downloaded > 0) job.downloadedBytes = downloaded;
            if (!isNaN(total) && total > 0) job.totalBytes = total;

            this.notify(jobId);
          }
        } else if (
          line.includes('[Merger]') ||
          line.includes('[ExtractAudio]') ||
          line.includes('[VideoRemuxer]')
        ) {
          job.status = 'merging';
          job.speed = 'Processing streams';
          job.eta = 'Finalizing';
          this.notify(jobId);
        }
      }
    });

    let stderrOutput = '';
    child.stderr.on('data', (chunk: Buffer) => {
      stderrOutput += chunk.toString('utf-8');
    });

    child.on('close', (code: number) => {
      this.processes.delete(jobId);

      if (job.status === 'cancelled') {
        this.cleanupJobFiles(jobId);
        return;
      }

      if (code === 0) {
        const candidateFiles = fs
          .readdirSync(TEMP_DIR)
          .filter(
            (f) =>
              f.startsWith(`${jobId}_`) &&
              !f.endsWith('.part') &&
              !f.endsWith('.ytdl') &&
              !f.endsWith('.tmp') &&
              !f.endsWith('.temp')
          )
          .map((f) => {
            const fullPath = path.join(TEMP_DIR, f);
            const stats = fs.statSync(fullPath);
            return { name: f, fullPath, stats };
          })
          .filter((entry) => entry.stats.isFile() && entry.stats.size > 0)
          .sort((a, b) => b.stats.mtimeMs - a.stats.mtimeMs);

        const finalEntry = candidateFiles[0];

        if (finalEntry) {
          if (job.upscale4k && ffmpeg) {
            this.run4kUpscale(jobId, cleanTitle, finalEntry.fullPath, ffmpeg);
            return;
          }

          job.status = 'completed';
          job.percent = 100;
          job.filePath = finalEntry.fullPath;
          job.fileName = finalEntry.name.replace(`${jobId}_`, '');
          job.fileSize = finalEntry.stats.size;
          job.ext = path.extname(finalEntry.name).replace('.', '').toLowerCase() || job.ext;
          job.completedAt = new Date().toISOString();

          updateDownloadStatus(jobId, 'completed', {
            filePath: finalEntry.fullPath,
            fileSize: finalEntry.stats.size,
          });

          this.notify(jobId);
          return;
        }
      }

      // Download failed
      job.status = 'failed';
      let errorMsg = 'Download failed or stream was interrupted.';
      if (stderrOutput.includes('HTTP Error 403')) {
        errorMsg = 'Media server rejected request (HTTP 403 Forbidden).';
      } else if (stderrOutput.includes('Video unavailable')) {
        errorMsg = 'Video is unavailable or has been removed.';
      } else if (stderrOutput.includes('ffmpeg') || stderrOutput.includes('ffprobe')) {
        errorMsg = 'FFmpeg stream processing failed. Verify FFmpeg is properly installed.';
      } else if (stderrOutput.trim()) {
        const lines = stderrOutput.trim().split(/\r?\n/);
        errorMsg = lines[lines.length - 1].replace(/^ERROR:\s*/i, '');
      }

      job.errorMessage = errorMsg;
      updateDownloadStatus(jobId, 'failed', { errorMessage: errorMsg });
      this.notify(jobId);
      this.cleanupJobFiles(jobId);
    });

    child.on('error', (err: Error) => {
      this.processes.delete(jobId);
      job.status = 'failed';
      job.errorMessage = `System process error: ${err.message}`;
      updateDownloadStatus(jobId, 'failed', { errorMessage: job.errorMessage });
      this.notify(jobId);
      this.cleanupJobFiles(jobId);
    });
  }

  private run4kUpscale(
    jobId: string,
    cleanTitle: string,
    sourcePath: string,
    ffmpegPath: string
  ): void {
    const job = this.jobs.get(jobId);
    if (!job || job.status === 'cancelled') {
      this.cleanupJobFiles(jobId);
      return;
    }

    job.status = 'merging';
    job.percent = 100;
    job.speed = 'Upscaling to 4K UHD (FFmpeg)...';
    job.eta = 'Encoding';
    this.notify(jobId);
    updateDownloadStatus(jobId, 'merging');

    const upscaledPath = path.join(TEMP_DIR, `${jobId}_${cleanTitle.substring(0, 44)}_4K.mp4`);
    const scalePart = job.isVertical
      ? 'scale=2160:-2:flags=lanczos+accurate_rnd+full_chroma_int'
      : 'scale=-2:2160:flags=lanczos+accurate_rnd+full_chroma_int';
    const vfChain = [
      'deblock=filter=weak:block=4',
      'hqdn3d=1.0:1.0:2.5:2.5',
      scalePart,
      'format=yuv420p',
      'cas=strength=0.5',
      'unsharp=3:3:0.35:3:3:0.0',
    ].join(',');

    const ffArgs = [
      '-y',
      '-i',
      sourcePath,
      '-vf',
      vfChain,
      '-c:v',
      'libx264',
      '-profile:v',
      'high',
      '-level:v',
      '5.2',
      '-preset',
      'fast',
      '-crf',
      '15',
      '-tune',
      'film',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '256k',
      '-ar',
      '48000',
      '-movflags',
      '+faststart',
      '-progress',
      'pipe:1',
      '-nostats',
      upscaledPath,
    ];

    const ffChild = spawn(/*turbopackIgnore: true*/ ffmpegPath, ffArgs, {
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.processes.set(jobId, ffChild);

    let lastSpeed = '';
    ffChild.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      for (const line of text.split(/\r?\n/)) {
        if (line.startsWith('speed=')) {
          const sp = line.slice(6).trim();
          if (sp && sp !== 'N/A') lastSpeed = sp;
        } else if (line.startsWith('out_time=')) {
          const tm = line.slice(9).trim().split('.')[0];
          if (tm && !tm.startsWith('-')) {
            job.speed = `4K Upscale${lastSpeed ? ` (${lastSpeed})` : ''}`;
            job.eta = tm;
            this.notify(jobId);
          }
        }
      }
    });

    let ffStderr = '';
    ffChild.stderr.on('data', (chunk: Buffer) => {
      ffStderr += chunk.toString('utf-8');
    });

    ffChild.on('close', (code: number) => {
      this.processes.delete(jobId);

      if (job.status === 'cancelled') {
        this.cleanupJobFiles(jobId);
        return;
      }

      if (code === 0 && fs.existsSync(upscaledPath)) {
        try {
          if (fs.existsSync(sourcePath)) fs.unlinkSync(sourcePath);
        } catch {
          // Ignore source cleanup error
        }
        const stats = fs.statSync(upscaledPath);
        if (stats.size > 0) {
          job.status = 'completed';
          job.percent = 100;
          job.filePath = upscaledPath;
          job.fileName = path.basename(upscaledPath).replace(`${jobId}_`, '');
          job.fileSize = stats.size;
          job.ext = 'mp4';
          job.completedAt = new Date().toISOString();
          updateDownloadStatus(jobId, 'completed', {
            filePath: upscaledPath,
            fileSize: stats.size,
          });
          this.notify(jobId);
          return;
        }
      }

      job.status = 'failed';
      const lines = ffStderr.trim().split(/\r?\n/);
      job.errorMessage = lines[lines.length - 1] || 'FFmpeg 4K upscaling failed.';
      updateDownloadStatus(jobId, 'failed', { errorMessage: job.errorMessage });
      this.notify(jobId);
      this.cleanupJobFiles(jobId);
    });

    ffChild.on('error', (err: Error) => {
      this.processes.delete(jobId);
      job.status = 'failed';
      job.errorMessage = `FFmpeg process error: ${err.message}`;
      updateDownloadStatus(jobId, 'failed', { errorMessage: job.errorMessage });
      this.notify(jobId);
      this.cleanupJobFiles(jobId);
    });
  }

  public cancelJob(jobId: string): boolean {
    const job = this.jobs.get(jobId);
    const child = this.processes.get(jobId);

    if (job) {
      job.status = 'cancelled';
      job.errorMessage = 'Download was cancelled by user.';
      this.notify(jobId);
      updateDownloadStatus(jobId, 'cancelled', { errorMessage: 'Cancelled by user' });
    }

    if (child) {
      try {
        if (process.platform === 'win32' && child.pid) {
          execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
            stdio: 'ignore',
          });
        } else {
          child.kill('SIGKILL');
        }
      } catch {
        try {
          child.kill();
        } catch {
          // Ignore
        }
      }
      this.processes.delete(jobId);
    }

    this.cleanupJobFiles(jobId);
    return true;
  }

  private cleanupJobFiles(jobId: string): void {
    try {
      if (!fs.existsSync(TEMP_DIR)) return;
      const files = fs.readdirSync(TEMP_DIR).filter((f) => f.startsWith(`${jobId}_`));
      for (const file of files) {
        try {
          fs.unlinkSync(path.join(TEMP_DIR, file));
        } catch {
          // Ignore
        }
      }
    } catch {
      // Ignore
    }
  }

  private cleanupOldFiles(): void {
    try {
      if (!fs.existsSync(TEMP_DIR)) return;
      const files = fs.readdirSync(TEMP_DIR);
      const now = Date.now();
      const twoHoursMs = 2 * 60 * 60 * 1000;

      for (const file of files) {
        const fullPath = path.join(TEMP_DIR, file);
        try {
          const stats = fs.statSync(fullPath);
          if (now - stats.mtimeMs > twoHoursMs) {
            fs.unlinkSync(fullPath);
          }
        } catch {
          // Ignore
        }
      }
    } catch {
      // Ignore
    }
  }
}

// Always share a single JobManager instance across all Next.js route chunks (dev and prod)
const globalForJobManager = globalThis as unknown as { __mediavaultJobManager?: JobManager };
export const jobManager = globalForJobManager.__mediavaultJobManager ?? new JobManager();
globalForJobManager.__mediavaultJobManager = jobManager;
