import { execFile } from 'node:child_process';
import type { Camera, StreamType } from '../types.js';

export function buildRtspUrl(camera: Camera, stream?: StreamType): string {
  const user = encodeURIComponent(camera.username);
  const pass = encodeURIComponent(camera.password);
  const targetStream = stream ?? camera.recordStream;
  return `rtsp://${user}:${pass}@${camera.ip}:${camera.port}/${targetStream}`;
}

export function redactRtspCredentials(text: string): string {
  return text.replace(/rtsp:\/\/([^:@\s]+):([^@\s]+)@/gi, 'rtsp://***:***@');
}

export async function checkFfmpeg(
  ffmpegPath: string
): Promise<{ available: boolean; version: string | null }> {
  return new Promise((resolve) => {
    execFile(ffmpegPath, ['-version'], { timeout: 5000 }, (err, stdout) => {
      if (err) {
        resolve({ available: false, version: null });
        return;
      }
      const firstLine = stdout.split(/\r?\n/)[0] ?? '';
      const match = firstLine.match(/ffmpeg version\s+([^\s]+)/i);
      resolve({
        available: true,
        version: match ? match[1] : firstLine.trim() || 'unknown',
      });
    });
  });
}

export async function testRtspConnection(
  ffmpegPath: string,
  camera: Camera,
  stream?: StreamType
): Promise<{ ok: boolean; error?: string }> {
  const rtspUrl = buildRtspUrl(camera, stream);
  return new Promise((resolve) => {
    execFile(
      ffmpegPath,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-rtsp_transport',
        'tcp',
        '-i',
        rtspUrl,
        '-t',
        '2',
        '-f',
        'null',
        '-',
      ],
      { timeout: 10_000 },
      (err, _stdout, stderr) => {
        if (!err) {
          resolve({ ok: true });
          return;
        }
        const rawMsg = (stderr || err.message || 'Connection failed').trim();
        resolve({
          ok: false,
          error: redactRtspCredentials(rawMsg),
        });
      }
    );
  });
}
