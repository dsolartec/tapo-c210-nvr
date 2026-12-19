import fs from 'node:fs';
import { Router } from 'express';
import { CameraStore } from '../store/cameraStore.js';
import { RecordingsService } from '../services/recordingsService.js';

export function createRecordingsRouter(
  store: CameraStore,
  recordings: RecordingsService
): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const cameraId = typeof req.query.cameraId === 'string' ? req.query.cameraId : undefined;
    const date = typeof req.query.date === 'string' ? req.query.date : undefined;
    const clips = recordings.listClips(store.listCameras(), cameraId, date);
    res.json({ clips });
  });

  router.get('/:cameraId/:filename', (req, res) => {
    const { cameraId, filename } = req.params;
    const filePath = recordings.resolveClipPath(cameraId, filename);
    if (!filePath) {
      res.status(400).json({ error: 'Invalid recording path' });
      return;
    }
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Recording not found' });
      return;
    }

    const stat = fs.statSync(filePath);
    const total = stat.size;
    const isDownload = req.query.download === '1';

    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    if (isDownload) {
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    }

    const range = req.headers.range;
    if (range) {
      const match = range.match(/^bytes=(\d*)-(\d*)$/);
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }

      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;

      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }

      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(total));
    fs.createReadStream(filePath).pipe(res);
  });

  router.delete('/:cameraId/:filename', (req, res) => {
    const { cameraId, filename } = req.params;
    if (!recordings.resolveClipPath(cameraId, filename)) {
      res.status(400).json({ error: 'Invalid recording path' });
      return;
    }
    const deleted = recordings.deleteClip(cameraId, filename);
    if (!deleted) {
      res.status(404).json({ error: 'Recording not found' });
      return;
    }
    res.json({ ok: true });
  });

  return router;
}
