import fs from 'fs';
import path from 'path';
import { DownloadHistoryItem } from './types';
import { normalizeBackendUrl } from './engine';

// On Vercel serverless functions, only /tmp is writable
const DATA_DIR = process.env.VERCEL
  ? path.join('/tmp', 'mediavault_data')
  : path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'mediavault.db');

interface DbGlobalState {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  dbInstance: any | null;
  sqliteAvailable: boolean;
  inMemoryHistory: Map<string, DownloadHistoryItem>;
}

const globalForDb = globalThis as unknown as { __mediavaultDb?: DbGlobalState };
if (!globalForDb.__mediavaultDb) {
  globalForDb.__mediavaultDb = {
    dbInstance: null,
    sqliteAvailable: true,
    inMemoryHistory: new Map(),
  };
}

const dbState = globalForDb.__mediavaultDb;

function normalizeTimestamp(raw: string): string {
  if (!raw) return new Date().toISOString();
  // SQLite CURRENT_TIMESTAMP produces "YYYY-MM-DD HH:MM:SS" in UTC without Z
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)) {
    return raw.replace(' ', 'T') + 'Z';
  }
  return raw;
}

export function getDatabase() {
  if (dbState.dbInstance) {
    return dbState.dbInstance;
  }
  if (!dbState.sqliteAvailable) {
    return null;
  }

  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    // Load Node's built-in node:sqlite without Turbopack rejecting the `node:` URL external
    const getBuiltin = (process as unknown as {
      getBuiltinModule?: (id: string) => { DatabaseSync?: new (path: string) => unknown } | undefined;
    }).getBuiltinModule;
    const sqliteModule = typeof getBuiltin === 'function' ? getBuiltin('node:sqlite') : undefined;
    if (!sqliteModule?.DatabaseSync) {
      throw new Error('node:sqlite built-in module is unavailable in this runtime.');
    }
    const DatabaseSync = sqliteModule.DatabaseSync;
    dbState.dbInstance = new DatabaseSync(DB_PATH);

    // Initialize schema
    dbState.dbInstance.exec(`
      CREATE TABLE IF NOT EXISTS downloads (
        id TEXT PRIMARY KEY,
        job_id TEXT UNIQUE NOT NULL,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        uploader TEXT,
        duration TEXT,
        thumbnail TEXT,
        quality TEXT,
        format TEXT,
        filesize INTEGER,
        status TEXT NOT NULL,
        error_message TEXT,
        file_path TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_downloads_job_id ON downloads(job_id);
      CREATE INDEX IF NOT EXISTS idx_downloads_created_at ON downloads(created_at DESC);
    `);

    return dbState.dbInstance;
  } catch (err) {
    console.warn('[MediaVault DB] SQLite not available in this environment. Using in-memory store:', (err as Error).message);
    dbState.sqliteAvailable = false;
    dbState.dbInstance = null;
    return null;
  }
}

export function getStorageMode(): 'sqlite' | 'memory' {
  return getDatabase() ? 'sqlite' : 'memory';
}

export function saveDownloadRecord(record: {
  id: string;
  jobId: string;
  url: string;
  title: string;
  uploader?: string;
  duration?: string;
  thumbnail?: string;
  quality?: string;
  format?: string;
  filesize?: number;
  status: string;
  errorMessage?: string;
  filePath?: string;
}): void {
  const nowIso = new Date().toISOString();
  const db = getDatabase();
  if (db) {
    try {
      const stmt = db.prepare(`
        INSERT INTO downloads (
          id, job_id, url, title, uploader, duration, thumbnail, quality, format, filesize, status, error_message, file_path, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(job_id) DO UPDATE SET
          status = excluded.status,
          filesize = excluded.filesize,
          error_message = excluded.error_message,
          file_path = excluded.file_path
      `);

      stmt.run(
        record.id,
        record.jobId,
        record.url,
        record.title,
        record.uploader || null,
        record.duration || null,
        record.thumbnail || null,
        record.quality || null,
        record.format || null,
        record.filesize || 0,
        record.status,
        record.errorMessage || null,
        record.filePath || null,
        nowIso
      );
      return;
    } catch (dbErr) {
      console.warn('[MediaVault DB] saveDownloadRecord SQLite error, falling back to memory:', (dbErr as Error).message);
    }
  }

  dbState.inMemoryHistory.set(record.jobId, {
    id: record.id,
    job_id: record.jobId,
    url: record.url,
    title: record.title,
    uploader: record.uploader,
    duration: record.duration,
    thumbnail: record.thumbnail,
    quality: record.quality,
    format: record.format,
    filesize: record.filesize,
    status: record.status as DownloadHistoryItem['status'],
    error_message: record.errorMessage,
    file_path: record.filePath,
    created_at: nowIso,
    fileExists: Boolean(record.filePath && fs.existsSync(record.filePath)),
  });
}

export function updateDownloadStatus(
  jobId: string,
  status: string,
  options?: {
    errorMessage?: string;
    filePath?: string;
    fileSize?: number;
  }
): void {
  const db = getDatabase();
  if (db) {
    try {
      const stmt = db.prepare(`
        UPDATE downloads
        SET status = ?,
            error_message = COALESCE(?, error_message),
            file_path = COALESCE(?, file_path),
            filesize = COALESCE(?, filesize)
        WHERE job_id = ?
      `);

      stmt.run(
        status,
        options?.errorMessage || null,
        options?.filePath || null,
        options?.fileSize || null,
        jobId
      );
      return;
    } catch (dbErr) {
      console.warn('[MediaVault DB] updateDownloadStatus SQLite error:', (dbErr as Error).message);
    }
  }

  const existing = dbState.inMemoryHistory.get(jobId);
  if (existing) {
    existing.status = status as DownloadHistoryItem['status'];
    if (options?.errorMessage) existing.error_message = options.errorMessage;
    if (options?.filePath) {
      existing.file_path = options.filePath;
      existing.fileExists = fs.existsSync(options.filePath);
    }
    if (options?.fileSize) existing.filesize = options.fileSize;
  }
}

export function getAllHistory(): DownloadHistoryItem[] {
  const hasRemoteWorker = Boolean(normalizeBackendUrl(process.env.MEDIAVAULT_BACKEND_URL));
  const db = getDatabase();
  if (db) {
    try {
      const stmt = db.prepare(`
        SELECT * FROM downloads ORDER BY created_at DESC LIMIT 100
      `);
      const rows = stmt.all() as unknown as DownloadHistoryItem[];

      return rows.map((item) => {
        const createdIso = normalizeTimestamp(item.created_at);
        const isRecentRemote =
          hasRemoteWorker &&
          item.status === 'completed' &&
          Date.now() - new Date(createdIso).getTime() < 55 * 60 * 1000;

        return {
          ...item,
          created_at: createdIso,
          fileExists: item.file_path ? fs.existsSync(item.file_path) : isRecentRemote,
        };
      });
    } catch (dbErr) {
      console.warn('[MediaVault DB] getAllHistory SQLite error, returning in-memory:', (dbErr as Error).message);
    }
  }

  return Array.from(dbState.inMemoryHistory.values()).sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
}

export function deleteHistoryItem(id: string): boolean {
  const db = getDatabase();
  if (db) {
    try {
      const getStmt = db.prepare(`SELECT file_path FROM downloads WHERE id = ?`);
      const row = getStmt.get(id) as { file_path?: string } | undefined;

      if (row?.file_path && fs.existsSync(row.file_path)) {
        try {
          fs.unlinkSync(row.file_path);
        } catch {
          // Ignore cleanup error
        }
      }

      const stmt = db.prepare(`DELETE FROM downloads WHERE id = ?`);
      const info = stmt.run(id);
      return (info as { changes?: number }).changes ? (info as { changes?: number }).changes! > 0 : true;
    } catch (dbErr) {
      console.warn('[MediaVault DB] deleteHistoryItem SQLite error:', (dbErr as Error).message);
    }
  }

  for (const [jobId, item] of dbState.inMemoryHistory.entries()) {
    if (item.id === id) {
      if (item.file_path && fs.existsSync(item.file_path)) {
        try {
          fs.unlinkSync(item.file_path);
        } catch {
          // Ignore
        }
      }
      dbState.inMemoryHistory.delete(jobId);
      return true;
    }
  }
  return true;
}

export function clearAllHistory(): boolean {
  const db = getDatabase();
  if (db) {
    try {
      const stmt = db.prepare(`SELECT file_path FROM downloads`);
      const rows = stmt.all() as { file_path?: string }[];
      for (const row of rows) {
        if (row.file_path && fs.existsSync(row.file_path)) {
          try {
            fs.unlinkSync(row.file_path);
          } catch {
            // Ignore
          }
        }
      }

      db.exec(`DELETE FROM downloads`);
    } catch (dbErr) {
      console.warn('[MediaVault DB] clearAllHistory SQLite error:', (dbErr as Error).message);
    }
  }

  dbState.inMemoryHistory.clear();
  return true;
}
