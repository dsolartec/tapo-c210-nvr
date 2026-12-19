import fs from 'node:fs';
import path from 'node:path';
import type {
  Camera,
  CleanupResult,
  RecordingClip,
  StorageSettings,
  StorageStats,
} from '../types.js';

const SAFE_ID_RE = /^[a-zA-Z0-9_-]+$/;
const SAFE_FILENAME_RE = /^[a-zA-Z0-9_.-]+\.mp4$/;
const CLIP_TIME_RE = /^(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})\.mp4$/;

export function isValidPathPart(value: string, type: 'cameraId' | 'filename'): boolean {
  if (!value || value.includes('..') || value.includes('/') || value.includes('\\')) {
    return false;
  }
  return type === 'cameraId' ? SAFE_ID_RE.test(value) : SAFE_FILENAME_RE.test(value);
}

export function parseClipTimestamp(filename: string, mtime: Date): { date: string; timestamp: string } {
  const match = filename.match(CLIP_TIME_RE);
  if (match) {
    const [, date, hh, mm, ss] = match;
    const isoCandidate = new Date(`${date}T${hh}:${mm}:${ss}`);
    if (!Number.isNaN(isoCandidate.getTime())) {
      return { date, timestamp: isoCandidate.toISOString() };
    }
    return { date, timestamp: mtime.toISOString() };
  }
  return {
    date: mtime.toISOString().slice(0, 10),
    timestamp: mtime.toISOString(),
  };
}

export class RecordingsService {
  constructor(private readonly recordingsDir: string) {
    fs.mkdirSync(this.recordingsDir, { recursive: true });
  }

  resolveClipPath(cameraId: string, filename: string): string | null {
    if (!isValidPathPart(cameraId, 'cameraId') || !isValidPathPart(filename, 'filename')) {
      return null;
    }
    const resolved = path.resolve(this.recordingsDir, cameraId, filename);
    const base = path.resolve(this.recordingsDir, cameraId) + path.sep;
    if (!resolved.startsWith(base)) {
      return null;
    }
    return resolved;
  }

  listClips(
    cameras: Camera[],
    filterCameraId?: string,
    filterDate?: string
  ): RecordingClip[] {
    if (!fs.existsSync(this.recordingsDir)) return [];

    const cameraMap = new Map(cameras.map((c) => [c.id, c.name]));
    const dirEntries = fs.readdirSync(this.recordingsDir, { withFileTypes: true });
    const clips: RecordingClip[] = [];

    for (const entry of dirEntries) {
      if (!entry.isDirectory()) continue;
      const cameraId = entry.name;
      if (!isValidPathPart(cameraId, 'cameraId')) continue;
      if (filterCameraId && cameraId !== filterCameraId) continue;

      const camDir = path.join(this.recordingsDir, cameraId);
      const files = fs.readdirSync(camDir, { withFileTypes: true });

      for (const file of files) {
        if (!file.isFile() || !isValidPathPart(file.name, 'filename')) continue;
        const fullPath = path.join(camDir, file.name);
        const stat = fs.statSync(fullPath);
        const { date, timestamp } = parseClipTimestamp(file.name, stat.mtime);
        if (filterDate && date !== filterDate) continue;

        clips.push({
          cameraId,
          cameraName: cameraMap.get(cameraId) ?? cameraId,
          filename: file.name,
          date,
          timestamp,
          sizeBytes: stat.size,
          url: `/api/recordings/${encodeURIComponent(cameraId)}/${encodeURIComponent(file.name)}`,
          downloadUrl: `/api/recordings/${encodeURIComponent(cameraId)}/${encodeURIComponent(file.name)}?download=1`,
        });
      }
    }

    clips.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    return clips;
  }

  deleteClip(cameraId: string, filename: string): boolean {
    const filePath = this.resolveClipPath(cameraId, filename);
    if (!filePath || !fs.existsSync(filePath)) return false;
    fs.unlinkSync(filePath);
    return true;
  }

  getStorageStats(): StorageStats {
    const stats: StorageStats = { totalBytes: 0, totalFiles: 0, byCamera: {} };
    if (!fs.existsSync(this.recordingsDir)) return stats;

    for (const entry of fs.readdirSync(this.recordingsDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !isValidPathPart(entry.name, 'cameraId')) continue;
      const camDir = path.join(this.recordingsDir, entry.name);
      let camBytes = 0;
      let camFiles = 0;

      for (const file of fs.readdirSync(camDir, { withFileTypes: true })) {
        if (!file.isFile() || !isValidPathPart(file.name, 'filename')) continue;
        const st = fs.statSync(path.join(camDir, file.name));
        camBytes += st.size;
        camFiles += 1;
      }

      stats.byCamera[entry.name] = { bytes: camBytes, files: camFiles };
      stats.totalBytes += camBytes;
      stats.totalFiles += camFiles;
    }

    return stats;
  }

  runCleanup(settings: StorageSettings, activeCameraIds: Set<string>): CleanupResult {
    const result: CleanupResult = { deletedFiles: 0, freedBytes: 0, errors: [] };
    if (!fs.existsSync(this.recordingsDir)) return result;

    const nowMs = Date.now();
    const activeGraceMs = (settings.segmentDurationSeconds + 15) * 1000;
    const retentionCutoffMs =
      settings.retentionDays > 0 ? nowMs - settings.retentionDays * 24 * 60 * 60 * 1000 : null;

    interface FileEntry {
      fullPath: string;
      sizeBytes: number;
      mtimeMs: number;
      protectedActive: boolean;
    }

    const allFiles: FileEntry[] = [];

    for (const entry of fs.readdirSync(this.recordingsDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !isValidPathPart(entry.name, 'cameraId')) continue;
      const cameraId = entry.name;
      const camDir = path.join(this.recordingsDir, cameraId);
      const camFiles: FileEntry[] = [];

      for (const file of fs.readdirSync(camDir, { withFileTypes: true })) {
        if (!file.isFile() || !isValidPathPart(file.name, 'filename')) continue;
        const fullPath = path.join(camDir, file.name);
        const st = fs.statSync(fullPath);
        camFiles.push({
          fullPath,
          sizeBytes: st.size,
          mtimeMs: st.mtimeMs,
          protectedActive: nowMs - st.mtimeMs < activeGraceMs,
        });
      }

      // Also protect the newest file of any actively recording camera
      if (activeCameraIds.has(cameraId) && camFiles.length > 0) {
        camFiles.sort((a, b) => b.mtimeMs - a.mtimeMs);
        camFiles[0].protectedActive = true;
      }

      allFiles.push(...camFiles);
    }

    const remaining: FileEntry[] = [];
    let totalBytes = 0;

    // Step 1: Delete files older than retentionDays
    for (const f of allFiles) {
      if (!f.protectedActive && retentionCutoffMs !== null && f.mtimeMs < retentionCutoffMs) {
        try {
          fs.unlinkSync(f.fullPath);
          result.deletedFiles += 1;
          result.freedBytes += f.sizeBytes;
        } catch (err) {
          result.errors.push(err instanceof Error ? err.message : String(err));
          remaining.push(f);
          totalBytes += f.sizeBytes;
        }
      } else {
        remaining.push(f);
        totalBytes += f.sizeBytes;
      }
    }

    // Step 2: Enforce maxStorageGb cap by deleting oldest non-protected files first
    if (settings.maxStorageGb > 0) {
      const maxBytes = settings.maxStorageGb * 1024 * 1024 * 1024;
      if (totalBytes > maxBytes) {
        remaining.sort((a, b) => a.mtimeMs - b.mtimeMs);
        for (const f of remaining) {
          if (totalBytes <= maxBytes) break;
          if (f.protectedActive) continue;
          try {
            fs.unlinkSync(f.fullPath);
            result.deletedFiles += 1;
            result.freedBytes += f.sizeBytes;
            totalBytes -= f.sizeBytes;
          } catch (err) {
            result.errors.push(err instanceof Error ? err.message : String(err));
          }
        }
      }
    }

    return result;
  }
}
