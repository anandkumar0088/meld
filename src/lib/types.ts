export type QualityLabel =
  | '8K'
  | '4K'
  | '2K'
  | '1080p'
  | '720p'
  | '480p'
  | '360p'
  | '240p'
  | 'Best'
  | 'Audio Only';

export interface VideoFormatOption {
  formatId: string;
  qualityLabel: QualityLabel;
  resolution: string;
  ext: 'mp4' | 'webm' | 'mkv' | 'mp3' | 'm4a';
  fps?: number;
  filesizeApprox?: number;
  filesizeFormatted?: string;
  hasAudio: boolean;
  requiresMerge: boolean;
  vcodec?: string;
  acodec?: string;
  abr?: number;
  width?: number;
  height?: number;
  audioVariant?: 'mp3' | 'm4a';
  isUpscaled?: boolean;
}

export interface VideoMetadata {
  id: string;
  title: string;
  description?: string;
  thumbnail?: string;
  duration: number; // in seconds
  durationFormatted: string;
  uploader?: string;
  uploaderUrl?: string;
  viewCount?: number;
  originalUrl: string;
  isVertical: boolean;
  aspectRatio?: number;
  license?: string;
  formats: VideoFormatOption[];
}

export type JobStatus =
  | 'queued'
  | 'downloading'
  | 'merging'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface DownloadJob {
  jobId: string;
  url: string;
  title: string;
  thumbnail?: string;
  formatId: string;
  ext: string;
  quality: string;
  status: JobStatus;
  percent: number;
  speed: string;
  eta: string;
  downloadedBytes: number;
  totalBytes: number;
  filePath?: string;
  fileName?: string;
  fileSize?: number;
  errorMessage?: string;
  createdAt: string;
  completedAt?: string;
  upscale4k?: boolean;
  isVertical?: boolean;
}

export interface DownloadHistoryItem {
  id: string;
  job_id: string;
  url: string;
  title: string;
  uploader?: string;
  duration?: string;
  thumbnail?: string;
  quality?: string;
  format?: string;
  filesize?: number;
  status: string;
  error_message?: string;
  file_path?: string;
  created_at: string;
  fileExists?: boolean;
}

export interface AnalyzeResponse {
  success: boolean;
  data?: VideoMetadata;
  error?: string;
}

export interface StartDownloadResponse {
  success: boolean;
  mode?: 'job' | 'direct';
  jobId?: string;
  directUrl?: string;
  filename?: string;
  error?: string;
}
