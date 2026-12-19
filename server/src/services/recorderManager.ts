import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Camera, CameraRuntimeStatus, StorageSettings } from '../types.js';
import { buildRtspUrl, redactRtspCredentials } from './ffmpegUtils.js';

const RECONNECT_BACKOFF_MS = [2000, 5000, 10000, 30000];

interface ActiveRecorder {
  camera: Camera;
  process: ChildProcess | null;
  status: CameraRuntimeStatus;
  stopRequested: boolean;
  reconnectTimer: NodeJS.Timeout | null;
  lastStderr: string;
}

export class RecorderManager {
  private readonly recorders = new Map<string, ActiveRecorder>();

  constructor(
    private readonly ffmpegPath: string,
    private readonly recordingsDir: string,
    private readonly getSettings: () => StorageSettings
  ) {
    fs.mkdirSync(this.recordingsDir, { recursive: true });
  }

  getStatus(cameraId: string): CameraRuntimeStatus {
    const rec = this.recorders.get(cameraId);
    if (!rec) {
      return {
        cameraId,
        state: 'stopped',
        pid: null,
        startedAt: null,
        lastError: null,
        reconnectAttempts: 0,
      };
    }
    return { ...rec.status };
  }

  getActiveCameraIds(): Set<string> {
    const active = new Set<string>();
    for (const [id, rec] of this.recorders.entries()) {
      if (rec.status.state === 'recording' || rec.status.state === 'starting') {
        active.add(id);
      }
    }
    return active;
  }

  startCamera(camera: Camera): CameraRuntimeStatus {
    const existing = this.recorders.get(camera.id);
    if (existing && (existing.process || existing.reconnectTimer)) {
      existing.camera = { ...camera };
      return { ...existing.status };
    }

    const entry: ActiveRecorder = {
      camera: { ...camera },
      process: null,
      stopRequested: false,
      reconnectTimer: null,
      lastStderr: '',
      status: {
        cameraId: camera.id,
        state: 'starting',
        pid: null,
        startedAt: null,
        lastError: null,
        reconnectAttempts: 0,
      },
    };
    this.recorders.set(camera.id, entry);
    this.spawnFfmpeg(entry);
    return { ...entry.status };
  }

  private spawnFfmpeg(entry: ActiveRecorder): void {
    if (entry.stopRequested) return;

    const camDir = path.join(this.recordingsDir, entry.camera.id);
    fs.mkdirSync(camDir, { recursive: true });

    const settings = this.getSettings();
    const rtspUrl = buildRtspUrl(entry.camera, entry.camera.recordStream);
    // Store flat per cameraId (YYYY-MM-DD_HH-MM-SS.mp4) so FFmpeg never fails creating midnight subdirectories
    const outputPattern = path.join(camDir, '%Y-%m-%d_%H-%M-%S.mp4');

    const args = [
      '-hide_banner',
      '-loglevel',
      'warning',
      '-rtsp_transport',
      'tcp',
      '-i',
      rtspUrl,
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-ar',
      '16000',
      '-b:a',
      '64k',
      '-f',
      'segment',
      '-segment_time',
      String(settings.segmentDurationSeconds),
      '-segment_format',
      'mp4',
      '-segment_format_options',
      'movflags=+faststart',
      '-reset_timestamps',
      '1',
      '-strftime',
      '1',
      outputPattern,
    ];

    entry.lastStderr = '';
    entry.status.state = entry.status.reconnectAttempts > 0 ? 'reconnecting' : 'starting';

    let child: ChildProcess;
    try {
      child = spawn(this.ffmpegPath, args, { stdio: ['pipe', 'ignore', 'pipe'] });
    } catch (err) {
      entry.status.state = 'error';
      entry.status.lastError = redactRtspCredentials(
        err instanceof Error ? err.message : String(err)
      );
      return;
    }

    entry.process = child;
    entry.status.pid = child.pid ?? null;

    // Mark as recording once process spawns cleanly and stays alive briefly
    const aliveTimer = setTimeout(() => {
      if (entry.process === child && !entry.stopRequested) {
        entry.status.state = 'recording';
        entry.status.startedAt = entry.status.startedAt ?? new Date().toISOString();
        entry.status.reconnectAttempts = 0;
        entry.status.lastError = null;
      }
    }, 1500);

    child.stderr?.on('data', (chunk: Buffer) => {
      const text = redactRtspCredentials(chunk.toString('utf-8'));
      entry.lastStderr = (entry.lastStderr + text).slice(-2000);
    });

    child.on('error', (err) => {
      clearTimeout(aliveTimer);
      entry.process = null;
      entry.status.pid = null;
      entry.status.state = 'error';
      entry.status.lastError = redactRtspCredentials(err.message);
    });

    child.on('exit', (code, signal) => {
      clearTimeout(aliveTimer);
      entry.process = null;
      entry.status.pid = null;

      if (entry.stopRequested) {
        entry.status.state = 'stopped';
        entry.status.startedAt = null;
        return;
      }

      const reason =
        entry.lastStderr.trim() ||
        `FFmpeg exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})`;
      entry.status.lastError = reason;
      entry.status.state = 'reconnecting';

      const delay =
        RECONNECT_BACKOFF_MS[
          Math.min(entry.status.reconnectAttempts, RECONNECT_BACKOFF_MS.length - 1)
        ];
      entry.status.reconnectAttempts += 1;

      entry.reconnectTimer = setTimeout(() => {
        entry.reconnectTimer = null;
        if (!entry.stopRequested) {
          this.spawnFfmpeg(entry);
        }
      }, delay);
    });
  }

  async stopCamera(cameraId: string): Promise<CameraRuntimeStatus> {
    const entry = this.recorders.get(cameraId);
    if (!entry) {
      return this.getStatus(cameraId);
    }

    entry.stopRequested = true;
    if (entry.reconnectTimer) {
      clearTimeout(entry.reconnectTimer);
      entry.reconnectTimer = null;
    }

    const child = entry.process;
    if (child && child.exitCode === null && !child.killed) {
      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (!settled) {
            settled = true;
            resolve();
          }
        };

        child.once('exit', finish);

        try {
          child.stdin?.write('q\n');
        } catch {
          // ignore broken pipe
        }

        setTimeout(() => {
          if (!settled && child.exitCode === null) {
            child.kill('SIGTERM');
          }
        }, 3000);

        setTimeout(() => {
          if (!settled && child.exitCode === null) {
            child.kill('SIGKILL');
          }
          finish();
        }, 5000);
      });
    }

    entry.process = null;
    entry.status.pid = null;
    entry.status.state = 'stopped';
    entry.status.startedAt = null;
    return { ...entry.status };
  }

  async stopAll(): Promise<void> {
    const ids = Array.from(this.recorders.keys());
    await Promise.all(ids.map((id) => this.stopCamera(id)));
  }
}
