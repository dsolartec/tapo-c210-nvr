import { Router } from 'express';
import type { CameraInput, CameraWithStatus, StreamType } from '../types.js';
import { CameraStore, toPublicCamera } from '../store/cameraStore.js';
import { RecorderManager } from '../services/recorderManager.js';
import { LiveStreamManager } from '../services/liveStreamManager.js';
import { testRtspConnection } from '../services/ffmpegUtils.js';

function validateStreamType(val: unknown): StreamType | undefined {
  if (val === 'stream1' || val === 'stream2') return val;
  return undefined;
}

export function createCamerasRouter(
  store: CameraStore,
  recorder: RecorderManager,
  live: LiveStreamManager,
  ffmpegPath: string
): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    const cameras: CameraWithStatus[] = store.listPublicCameras().map((cam) => ({
      ...cam,
      status: recorder.getStatus(cam.id),
    }));
    res.json({ cameras });
  });

  router.post('/', (req, res) => {
    const body = req.body as Partial<CameraInput>;
    if (!body?.name?.trim() || !body?.ip?.trim() || !body?.username?.trim()) {
      res.status(400).json({ error: 'name, ip, and username are required' });
      return;
    }

    const created = store.createCamera({
      name: body.name,
      ip: body.ip,
      port: body.port ?? 554,
      username: body.username,
      password: body.password ?? '',
      recordStream: validateStreamType(body.recordStream) ?? 'stream1',
      liveStream: validateStreamType(body.liveStream) ?? 'stream2',
      enabled: body.enabled ?? true,
    });

    if (created.enabled) {
      recorder.startCamera(created);
    }

    res.status(201).json({
      camera: {
        ...toPublicCamera(created),
        status: recorder.getStatus(created.id),
      },
    });
  });

  router.put('/:id', async (req, res) => {
    const { id } = req.params;
    const body = req.body as Partial<CameraInput>;
    const updated = store.updateCamera(id, {
      name: body.name,
      ip: body.ip,
      port: body.port,
      username: body.username,
      password: body.password,
      recordStream: validateStreamType(body.recordStream),
      liveStream: validateStreamType(body.liveStream),
      enabled: body.enabled,
    });

    if (!updated) {
      res.status(404).json({ error: 'Camera not found' });
      return;
    }

    await recorder.stopCamera(id);
    live.stopStream(id);
    if (updated.enabled) {
      recorder.startCamera(updated);
    }

    res.json({
      camera: {
        ...toPublicCamera(updated),
        status: recorder.getStatus(updated.id),
      },
    });
  });

  router.delete('/:id', async (req, res) => {
    const { id } = req.params;
    await recorder.stopCamera(id);
    live.stopStream(id);
    const deleted = store.deleteCamera(id);
    if (!deleted) {
      res.status(404).json({ error: 'Camera not found' });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/:id/start', (req, res) => {
    const camera = store.getCamera(req.params.id);
    if (!camera) {
      res.status(404).json({ error: 'Camera not found' });
      return;
    }
    const status = recorder.startCamera(camera);
    res.json({ status });
  });

  router.post('/:id/stop', async (req, res) => {
    const camera = store.getCamera(req.params.id);
    if (!camera) {
      res.status(404).json({ error: 'Camera not found' });
      return;
    }
    const status = await recorder.stopCamera(camera.id);
    res.json({ status });
  });

  router.post('/:id/test', async (req, res) => {
    const camera = store.getCamera(req.params.id);
    if (!camera) {
      res.status(404).json({ error: 'Camera not found' });
      return;
    }
    const stream = validateStreamType((req.body as { stream?: unknown })?.stream);
    const result = await testRtspConnection(ffmpegPath, camera, stream ?? camera.recordStream);
    res.json(result);
  });

  return router;
}
