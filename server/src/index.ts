import { loadConfig } from './config.js';
import { createApp } from './app.js';

const config = loadConfig();
const { app, store, recorder, live, recordings } = createApp(config);

const server = app.listen(config.port, () => {
  console.log(`Tapo Local NVR server listening on http://localhost:${config.port}`);
  console.log(`Recordings directory: ${config.recordingsDir}`);

  for (const camera of store.listCameras()) {
    if (camera.enabled) {
      recorder.startCamera(camera);
    }
  }
});

// Run retention cleanup every 10 minutes
const cleanupInterval = setInterval(() => {
  const result = recordings.runCleanup(store.getSettings(), recorder.getActiveCameraIds());
  if (result.deletedFiles > 0) {
    console.log(
      `[cleanup] Deleted ${result.deletedFiles} old recording(s), freed ${(
        result.freedBytes /
        (1024 * 1024)
      ).toFixed(1)} MB`
    );
  }
}, 10 * 60 * 1000);
cleanupInterval.unref();

async function shutdown(signal: string): Promise<void> {
  console.log(`Received ${signal}, shutting down gracefully...`);
  clearInterval(cleanupInterval);
  live.stopAll();
  await recorder.stopAll();
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
