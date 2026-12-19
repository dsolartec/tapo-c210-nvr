import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Response } from 'express';
import type { Camera, StreamType } from '../types.js';
import { buildRtspUrl, redactRtspCredentials } from './ffmpegUtils.js';

export interface Mp4Box {
  type: string;
  data: Buffer;
}

export class Mp4BoxSplitter {
  private buffer: Buffer = Buffer.alloc(0);

  push(chunk: Buffer): Mp4Box[] {
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
    const boxes: Mp4Box[] = [];

    while (this.buffer.length >= 8) {
      let size = this.buffer.readUInt32BE(0);
      const type = this.buffer.toString('ascii', 4, 8);

      if (size === 1) {
        if (this.buffer.length < 16) break;
        const bigSize = Number(this.buffer.readBigUInt64BE(8));
        size = bigSize;
      }

      if (size < 8) {
        // Malformed box size; drop buffer to resync
        this.buffer = Buffer.alloc(0);
        break;
      }

      if (this.buffer.length < size) {
        break;
      }

      const data = this.buffer.subarray(0, size);
      this.buffer = this.buffer.subarray(size);
      boxes.push({ type, data: Buffer.from(data) });
    }

    return boxes;
  }
}

interface LiveSession {
  cameraId: string;
  stream: StreamType;
  process: ChildProcess;
  hlsDir: string;
  lastAccessedAt: number;
  lastError: string | null;
}

interface Fmp4Subscriber {
  res: Response;
  sentInit: boolean;
}

interface Fmp4Session {
  cameraId: string;
  stream: StreamType;
  process: ChildProcess;
  splitter: Mp4BoxSplitter;
  ftypBox: Buffer | null;
  initSegment: Buffer | null;
  subscribers: Set<Fmp4Subscriber>;
  idleTimer: NodeJS.Timeout | null;
  lastError: string | null;
}

const IDLE_TIMEOUT_MS = 25_000;
const FMP4_IDLE_TIMEOUT_MS = 10_000;

export class LiveStreamManager {
  private readonly sessions = new Map<string, LiveSession>();
  private readonly fmp4Sessions = new Map<string, Fmp4Session>();
  private readonly reaperInterval: NodeJS.Timeout;

  constructor(
    private readonly ffmpegPath: string,
    private readonly hlsRootDir: string
  ) {
    fs.mkdirSync(this.hlsRootDir, { recursive: true });
    this.reaperInterval = setInterval(() => {
      void this.reapIdleSessions();
    }, 10_000);
    this.reaperInterval.unref();
  }

  startStream(camera: Camera, requestedStream?: StreamType): { playlistUrl: string; stream: StreamType } {
    const stream = requestedStream ?? camera.liveStream;
    const existing = this.sessions.get(camera.id);

    if (existing && existing.stream === stream && existing.process.exitCode === null) {
      existing.lastAccessedAt = Date.now();
      return { playlistUrl: `/api/live/${camera.id}/index.m3u8`, stream };
    }

    if (existing) {
      this.killSessionSync(camera.id);
    }

    const camHlsDir = path.join(this.hlsRootDir, camera.id);
    fs.rmSync(camHlsDir, { recursive: true, force: true });
    fs.mkdirSync(camHlsDir, { recursive: true });

    const rtspUrl = buildRtspUrl(camera, stream);
    const playlistPath = path.join(camHlsDir, 'index.m3u8');

    const args = [
      '-hide_banner',
      '-loglevel',
      'warning',
      '-fflags',
      '+genpts+nobuffer',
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
      '-af',
      'aresample=async=1',
      '-avoid_negative_ts',
      'make_zero',
      '-f',
      'hls',
      '-hls_time',
      '2',
      '-hls_list_size',
      '8',
      '-hls_delete_threshold',
      '6',
      '-hls_flags',
      'delete_segments+temp_file+independent_segments+omit_endlist',
      playlistPath,
    ];

    const child = spawn(this.ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    const session: LiveSession = {
      cameraId: camera.id,
      stream,
      process: child,
      hlsDir: camHlsDir,
      lastAccessedAt: Date.now(),
      lastError: null,
    };

    child.stderr?.on('data', (chunk: Buffer) => {
      session.lastError = redactRtspCredentials(chunk.toString('utf-8')).slice(-500);
    });

    child.on('exit', () => {
      if (this.sessions.get(camera.id) === session) {
        this.sessions.delete(camera.id);
      }
    });

    this.sessions.set(camera.id, session);
    return { playlistUrl: `/api/live/${camera.id}/index.m3u8`, stream };
  }

  touch(cameraId: string): void {
    const session = this.sessions.get(cameraId);
    if (session) {
      session.lastAccessedAt = Date.now();
    }
  }

  getHlsFilePath(cameraId: string, filename: string): string | null {
    if (!/^[a-zA-Z0-9_-]+$/.test(cameraId)) return null;
    if (!/^[a-zA-Z0-9_.-]+\.(m3u8|ts|m4s|mp4)$/.test(filename)) return null;
    const fullPath = path.join(this.hlsRootDir, cameraId, filename);
    return fs.existsSync(fullPath) ? fullPath : null;
  }

  private killSessionSync(cameraId: string): void {
    const session = this.sessions.get(cameraId);
    if (!session) return;
    this.sessions.delete(cameraId);
    if (session.process.exitCode === null) {
      session.process.kill('SIGTERM');
    }
    try {
      if (fs.existsSync(session.hlsDir)) {
        fs.rmSync(session.hlsDir, { recursive: true, force: true });
      }
    } catch {
      // Ignore cleanup race if directory is already removed
    }
  }

  subscribeFmp4(camera: Camera, requestedStream: StreamType | undefined, res: Response): () => void {
    const stream = requestedStream ?? camera.liveStream;
    let session = this.fmp4Sessions.get(camera.id);

    if (session && (session.stream !== stream || session.process.exitCode !== null)) {
      this.killFmp4Session(camera.id);
      session = undefined;
    }

    if (!session) {
      session = this.createFmp4Session(camera, stream);
      this.fmp4Sessions.set(camera.id, session);
    }

    if (session.idleTimer) {
      clearTimeout(session.idleTimer);
      session.idleTimer = null;
    }

    const subscriber: Fmp4Subscriber = { res, sentInit: false };
    session.subscribers.add(subscriber);

    if (session.initSegment && !res.writableEnded) {
      res.write(session.initSegment);
      subscriber.sentInit = true;
    }

    return () => {
      const current = this.fmp4Sessions.get(camera.id);
      if (!current) return;
      current.subscribers.delete(subscriber);
      if (current.subscribers.size === 0 && !current.idleTimer) {
        current.idleTimer = setTimeout(() => {
          const latest = this.fmp4Sessions.get(camera.id);
          if (latest && latest.subscribers.size === 0) {
            this.killFmp4Session(camera.id);
          }
        }, FMP4_IDLE_TIMEOUT_MS);
        current.idleTimer.unref();
      }
    };
  }

  private createFmp4Session(camera: Camera, stream: StreamType): Fmp4Session {
    const rtspUrl = buildRtspUrl(camera, stream);
    const args = [
      '-hide_banner',
      '-loglevel',
      'warning',
      '-fflags',
      'nobuffer',
      '-flags',
      'low_delay',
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
      '-af',
      'aresample=async=1',
      '-f',
      'mp4',
      '-movflags',
      'empty_moov+default_base_moof+frag_every_frame',
      '-reset_timestamps',
      '1',
      'pipe:1',
    ];

    const child = spawn(this.ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const session: Fmp4Session = {
      cameraId: camera.id,
      stream,
      process: child,
      splitter: new Mp4BoxSplitter(),
      ftypBox: null,
      initSegment: null,
      subscribers: new Set(),
      idleTimer: null,
      lastError: null,
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      const boxes = session.splitter.push(chunk);
      for (const box of boxes) {
        if (!session.initSegment) {
          if (box.type === 'ftyp') {
            session.ftypBox = box.data;
            continue;
          }
          if (box.type === 'moov') {
            session.initSegment = session.ftypBox
              ? Buffer.concat([session.ftypBox, box.data])
              : box.data;
            for (const sub of session.subscribers) {
              if (!sub.sentInit && !sub.res.writableEnded) {
                sub.res.write(session.initSegment);
                sub.sentInit = true;
              }
            }
            continue;
          }
        }

        if (session.initSegment) {
          for (const sub of session.subscribers) {
            if (sub.sentInit && !sub.res.writableEnded) {
              sub.res.write(box.data);
            }
          }
        }
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      session.lastError = redactRtspCredentials(chunk.toString('utf-8')).slice(-500);
    });

    child.on('exit', () => {
      if (session.idleTimer) {
        clearTimeout(session.idleTimer);
        session.idleTimer = null;
      }
      for (const sub of session.subscribers) {
        if (!sub.res.writableEnded) {
          sub.res.end();
        }
      }
      session.subscribers.clear();
      if (this.fmp4Sessions.get(camera.id) === session) {
        this.fmp4Sessions.delete(camera.id);
      }
    });

    return session;
  }

  private killFmp4Session(cameraId: string): void {
    const session = this.fmp4Sessions.get(cameraId);
    if (!session) return;
    this.fmp4Sessions.delete(cameraId);
    if (session.idleTimer) {
      clearTimeout(session.idleTimer);
      session.idleTimer = null;
    }
    if (session.process.exitCode === null) {
      session.process.kill('SIGTERM');
    }
    for (const sub of session.subscribers) {
      if (!sub.res.writableEnded) {
        sub.res.end();
      }
    }
    session.subscribers.clear();
  }

  stopStream(cameraId: string): void {
    this.killSessionSync(cameraId);
    this.killFmp4Session(cameraId);
  }

  private async reapIdleSessions(): Promise<void> {
    const now = Date.now();
    for (const [cameraId, session] of this.sessions.entries()) {
      if (now - session.lastAccessedAt > IDLE_TIMEOUT_MS) {
        this.killSessionSync(cameraId);
      }
    }
  }

  stopAll(): void {
    clearInterval(this.reaperInterval);
    for (const cameraId of Array.from(this.sessions.keys())) {
      this.killSessionSync(cameraId);
    }
    for (const cameraId of Array.from(this.fmp4Sessions.keys())) {
      this.killFmp4Session(cameraId);
    }
  }
}
