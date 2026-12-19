import fs from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import cors from 'cors';
import type { AppConfig } from './config.js';
import { CameraStore } from './store/cameraStore.js';
import { RecorderManager } from './services/recorderManager.js';
import { LiveStreamManager } from './services/liveStreamManager.js';
import { RecordingsService } from './services/recordingsService.js';
import { checkFfmpeg } from './services/ffmpegUtils.js';
import { createCamerasRouter } from './routes/cameras.js';
import { createLiveRouter } from './routes/live.js';
import { createRecordingsRouter } from './routes/recordings.js';
import { createSettingsRouter } from './routes/settings.js';

export interface AppContext {
  app: Express;
  config: AppConfig;
  store: CameraStore;
  recorder: RecorderManager;
  live: LiveStreamManager;
  recordings: RecordingsService;
}

export function createApp(config: AppConfig): AppContext {
  const app = express();
  app.use(cors());
  app.use(express.json());

  const store = new CameraStore(config.dataDir);
  const recorder = new RecorderManager(
    config.ffmpegPath,
    config.recordingsDir,
    () => store.getSettings()
  );
  const live = new LiveStreamManager(config.ffmpegPath, config.hlsDir);
  const recordings = new RecordingsService(config.recordingsDir);

  app.get('/api/health', async (_req, res) => {
    const ffmpeg = await checkFfmpeg(config.ffmpegPath);
    res.json({
      ok: true,
      ffmpegAvailable: ffmpeg.available,
      ffmpegVersion: ffmpeg.version,
      storage: recordings.getStorageStats(),
    });
  });

  app.use('/api/cameras', createCamerasRouter(store, recorder, live, config.ffmpegPath));
  app.use('/api/live', createLiveRouter(store, live));
  app.use('/api/recordings', createRecordingsRouter(store, recordings));
  app.use('/api/settings', createSettingsRouter(store, recordings, recorder));

  if (fs.existsSync(config.clientDistDir)) {
    app.use(express.static(config.clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(config.clientDistDir, 'index.html'));
    });
  }

  return { app, config, store, recorder, live, recordings };
}
