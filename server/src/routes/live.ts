import path from 'node:path';
import { Router } from 'express';
import { CameraStore } from '../store/cameraStore.js';
import { LiveStreamManager } from '../services/liveStreamManager.js';
import type { StreamType } from '../types.js';

export function createLiveRouter(store: CameraStore, live: LiveStreamManager): Router {
  const router = Router();

  router.post('/:cameraId/start', (req, res) => {
    const camera = store.getCamera(req.params.cameraId);
    if (!camera) {
      res.status(404).json({ error: 'Camera not found' });
      return;
    }
    const bodyStream = (req.body as { stream?: unknown })?.stream;
    const requestedStream: StreamType | undefined =
      bodyStream === 'stream1' || bodyStream === 'stream2' ? bodyStream : undefined;

    const info = live.startStream(camera, requestedStream);
    res.json(info);
  });

  router.post('/:cameraId/stop', (req, res) => {
    live.stopStream(req.params.cameraId);
    res.json({ ok: true });
  });

  router.get('/:cameraId/stream', (req, res) => {
    const camera = store.getCamera(req.params.cameraId);
    if (!camera) {
      res.status(404).json({ error: 'Camera not found' });
      return;
    }
    const queryStream = req.query.stream;
    const requestedStream: StreamType | undefined =
      queryStream === 'stream1' || queryStream === 'stream2' ? queryStream : undefined;

    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    const unsubscribe = live.subscribeFmp4(camera, requestedStream, res);
    req.on('close', () => {
      unsubscribe();
    });
  });

  router.get('/:cameraId/:file', (req, res) => {
    const { cameraId, file } = req.params;
    live.touch(cameraId);

    const filePath = live.getHlsFilePath(cameraId, file);
    if (!filePath) {
      res.status(404).json({ error: 'Stream segment not ready' });
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.m3u8') {
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      res.setHeader('Cache-Control', 'no-store');
    } else if (ext === '.ts') {
      res.setHeader('Content-Type', 'video/mp2t');
    } else if (ext === '.mp4' || ext === '.m4s') {
      res.setHeader('Content-Type', 'video/mp4');
    }

    res.sendFile(filePath);
  });

  return router;
}
