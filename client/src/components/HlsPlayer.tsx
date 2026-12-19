import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Loader2, RefreshCw, VideoOff } from 'lucide-react';
import { api, type StreamType } from '../api';

interface HlsPlayerProps {
  cameraId: string;
  initialStream: StreamType;
  ffmpegAvailable: boolean;
}

function readBoxHeader(buf: Uint8Array, offset: number): { size: number; type: string } | null {
  if (offset + 8 > buf.length) return null;
  const view = new DataView(buf.buffer, buf.byteOffset + offset, 8);
  const size = view.getUint32(0, false);
  const type = String.fromCharCode(
    buf[offset + 4],
    buf[offset + 5],
    buf[offset + 6],
    buf[offset + 7]
  );
  return { size, type };
}

function hasInitSegment(buf: Uint8Array): boolean {
  let offset = 0;
  let sawMoov = false;
  while (offset + 8 <= buf.length) {
    const hdr = readBoxHeader(buf, offset);
    if (!hdr || hdr.size < 8 || offset + hdr.size > buf.length) break;
    if (hdr.type === 'moov') {
      sawMoov = true;
      break;
    }
    offset += hdr.size;
  }
  return sawMoov;
}

function detectMimeType(initBuf: Uint8Array): string {
  let avcCodec = 'avc1.42E01E';
  let hasAudio = false;

  for (let i = 0; i <= initBuf.length - 8; i++) {
    // 'avcC' = 0x61 0x76 0x63 0x43
    if (
      initBuf[i] === 0x61 &&
      initBuf[i + 1] === 0x76 &&
      initBuf[i + 2] === 0x63 &&
      initBuf[i + 3] === 0x43 &&
      initBuf[i + 4] === 0x01 &&
      i + 7 < initBuf.length
    ) {
      const p = initBuf[i + 5].toString(16).padStart(2, '0');
      const c = initBuf[i + 6].toString(16).padStart(2, '0');
      const l = initBuf[i + 7].toString(16).padStart(2, '0');
      avcCodec = `avc1.${p}${c}${l}`;
    }
    // 'mp4a' = 0x6d 0x70 0x34 0x61
    if (
      initBuf[i] === 0x6d &&
      initBuf[i + 1] === 0x70 &&
      initBuf[i + 2] === 0x34 &&
      initBuf[i + 3] === 0x61
    ) {
      hasAudio = true;
    }
  }

  return hasAudio
    ? `video/mp4; codecs="${avcCodec}, mp4a.40.2"`
    : `video/mp4; codecs="${avcCodec}"`;
}

export function HlsPlayer({ cameraId, initialStream, ffmpegAvailable }: HlsPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [stream, setStream] = useState<StreamType>(initialStream);
  const [status, setStatus] = useState<'loading' | 'playing' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (!ffmpegAvailable) {
      setStatus('error');
      setErrorMsg('FFmpeg is not installed on the server.');
      return;
    }

    let cancelled = false;
    let hls: Hls | null = null;
    let pollTimer: number | null = null;
    const abortController = new AbortController();
    let objectUrl: string | null = null;

    setStatus('loading');
    setErrorMsg(null);

    async function startMseStream(video: HTMLVideoElement) {
      const res = await fetch(`/api/live/${cameraId}/stream?stream=${stream}`, {
        signal: abortController.signal,
        cache: 'no-store',
      });
      if (!res.ok || !res.body) {
        throw new Error(`Failed to open live stream (${res.status})`);
      }

      const reader = res.body.getReader();
      let initBuf: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(0));

      while (!hasInitSegment(initBuf)) {
        if (cancelled) return;
        const { done, value } = await reader.read();
        if (done) {
          throw new Error('Camera stream ended before initialization');
        }
        if (value && value.length > 0) {
          const next = new Uint8Array(new ArrayBuffer(initBuf.length + value.length));
          next.set(initBuf, 0);
          next.set(value, initBuf.length);
          initBuf = next;
        }
      }

      if (cancelled) return;

      const mimeType = detectMimeType(initBuf);
      if (!MediaSource.isTypeSupported(mimeType)) {
        throw new Error(`Unsupported stream codec: ${mimeType}`);
      }

      const mediaSource = new MediaSource();
      objectUrl = URL.createObjectURL(mediaSource);
      video.src = objectUrl;

      await new Promise<void>((resolve, reject) => {
        mediaSource.addEventListener('sourceopen', () => resolve(), { once: true });
        mediaSource.addEventListener(
          'error',
          () => reject(new Error('MediaSource failed to open')),
          { once: true }
        );
      });

      if (cancelled) return;

      const sourceBuffer = mediaSource.addSourceBuffer(mimeType);
      const queue: Uint8Array<ArrayBuffer>[] = [initBuf];
      let streamEnded = false;

      const flushQueue = () => {
        if (cancelled || sourceBuffer.updating || mediaSource.readyState !== 'open') return;
        if (queue.length > 0) {
          const next = queue.shift()!;
          try {
            sourceBuffer.appendBuffer(next);
          } catch {
            // Buffer full or invalid state; trim on next pass
          }
        } else if (streamEnded) {
          try {
            mediaSource.endOfStream();
          } catch {
            // Ignore
          }
        }
      };

      sourceBuffer.addEventListener('updateend', () => {
        if (cancelled) return;

        if (video.buffered.length > 0) {
          const bufferedStart = video.buffered.start(0);
          const bufferedEnd = video.buffered.end(video.buffered.length - 1);

          if (status !== 'playing') {
            setStatus('playing');
            void video.play().catch(() => {});
          }

          // Catch up to live edge if latency drifts above 1.2s
          if (!video.paused && bufferedEnd - video.currentTime > 1.2) {
            video.currentTime = Math.max(bufferedStart, bufferedEnd - 0.15);
          }

          // Trim old buffer when > 20s buffered
          if (!sourceBuffer.updating && video.currentTime - bufferedStart > 20) {
            try {
              sourceBuffer.remove(bufferedStart, video.currentTime - 10);
              return;
            } catch {
              // Ignore trim error
            }
          }
        }

        flushQueue();
      });

      flushQueue();

      while (!cancelled) {
        const { done, value } = await reader.read();
        if (done) {
          streamEnded = true;
          flushQueue();
          if (!cancelled) {
            setStatus('error');
            setErrorMsg('Live stream disconnected');
          }
          break;
        }
        if (value && value.length > 0) {
          const copy = new Uint8Array(new ArrayBuffer(value.length));
          copy.set(value);
          queue.push(copy);
          flushQueue();
        }
      }
    }

    async function startHlsFallback(video: HTMLVideoElement) {
      const { playlistUrl } = await api.startLive(cameraId, stream);
      if (cancelled) return;

      let ready = false;
      for (let attempt = 0; attempt < 30; attempt++) {
        if (cancelled) return;
        const probe = await fetch(playlistUrl, { cache: 'no-store' });
        if (probe.ok) {
          const text = await probe.text();
          const segmentCount = (text.match(/#EXTINF:/g) ?? []).length;
          if (segmentCount >= 2) {
            ready = true;
            break;
          }
        }
        await new Promise((r) => {
          pollTimer = window.setTimeout(r, 500);
        });
      }

      if (cancelled) return;
      if (!ready) {
        throw new Error('Timed out waiting for camera stream');
      }

      if (Hls.isSupported()) {
        hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          liveSyncDurationCount: 3,
          liveMaxLatencyDurationCount: 8,
          maxBufferLength: 15,
          backBufferLength: 10,
        });
        hls.loadSource(playlistUrl);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (!cancelled) {
            setStatus('playing');
            void video.play().catch(() => {});
          }
        });
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (data.fatal && !cancelled) {
            setStatus('error');
            setErrorMsg(`Stream error (${data.type})`);
          }
        });
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = playlistUrl;
        video.addEventListener(
          'loadedmetadata',
          () => {
            if (!cancelled) {
              setStatus('playing');
              void video.play().catch(() => {});
            }
          },
          { once: true }
        );
      } else {
        throw new Error('Live video playback is not supported in this browser.');
      }
    }

    async function init() {
      const video = videoRef.current;
      if (!video) return;

      try {
        if (typeof MediaSource !== 'undefined') {
          await startMseStream(video);
        } else {
          await startHlsFallback(video);
        }
      } catch (err) {
        if (!cancelled && !abortController.signal.aborted) {
          setStatus('error');
          setErrorMsg(err instanceof Error ? err.message : 'Failed to start live stream');
        }
      }
    }

    void init();

    return () => {
      cancelled = true;
      abortController.abort();
      if (pollTimer !== null) clearTimeout(pollTimer);
      if (hls) hls.destroy();
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
      if (videoRef.current) {
        videoRef.current.removeAttribute('src');
        videoRef.current.load();
      }
    };
  }, [cameraId, stream, ffmpegAvailable, retryTick]);

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-slate-950">
      <video
        ref={videoRef}
        className="h-full w-full object-contain"
        controls
        muted
        playsInline
      />

      {status === 'playing' && (
        <div className="absolute left-2 top-2 z-10 flex items-center gap-1.5 rounded-md bg-slate-900/80 px-2 py-1 text-[11px] font-semibold text-white backdrop-blur">
          <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />
          LIVE
        </div>
      )}

      <div className="absolute right-2 top-2 z-10 flex items-center gap-1 rounded-md bg-slate-900/80 p-1 backdrop-blur">
        <button
          type="button"
          onClick={() => setStream('stream2')}
          className={`rounded px-2 py-0.5 text-xs font-medium transition ${
            stream === 'stream2'
              ? 'bg-sky-600 text-white'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
          title="Sub-stream (faster startup)"
        >
          SD
        </button>
        <button
          type="button"
          onClick={() => setStream('stream1')}
          className={`rounded px-2 py-0.5 text-xs font-medium transition ${
            stream === 'stream1'
              ? 'bg-sky-600 text-white'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
          title="Main HD stream"
        >
          HD
        </button>
      </div>

      {status === 'loading' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/80 text-slate-300">
          <Loader2 className="h-7 w-7 animate-spin text-sky-400" />
          <span className="text-xs">Connecting to camera stream…</span>
        </div>
      )}

      {status === 'error' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/90 p-4 text-center">
          <VideoOff className="h-8 w-8 text-rose-400" />
          <p className="max-w-xs text-xs text-slate-300">{errorMsg ?? 'Stream unavailable'}</p>
          <button
            type="button"
            onClick={() => setRetryTick((t) => t + 1)}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      )}
    </div>
  );
}
