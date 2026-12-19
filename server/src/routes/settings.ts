import { Router } from 'express';
import { CameraStore } from '../store/cameraStore.js';
import { RecordingsService } from '../services/recordingsService.js';
import { RecorderManager } from '../services/recorderManager.js';
import type { StorageSettings } from '../types.js';

export function createSettingsRouter(
  store: CameraStore,
  recordings: RecordingsService,
  recorder: RecorderManager
): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json({
      settings: store.getSettings(),
      storage: recordings.getStorageStats(),
    });
  });

  router.put('/', (req, res) => {
    const body = req.body as Partial<StorageSettings>;
    const updated = store.updateSettings(body);
    res.json({ settings: updated });
  });

  router.post('/cleanup', (_req, res) => {
    const result = recordings.runCleanup(store.getSettings(), recorder.getActiveCameraIds());
    res.json({
      result,
      storage: recordings.getStorageStats(),
    });
  });

  return router;
}
