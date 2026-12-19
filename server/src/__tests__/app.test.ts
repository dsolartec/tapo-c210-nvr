import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { CameraStore, toPublicCamera } from '../store/cameraStore.js';
import { RecordingsService } from '../services/recordingsService.js';
import { buildRtspUrl, redactRtspCredentials } from '../services/ffmpegUtils.js';
import { Mp4BoxSplitter } from '../services/liveStreamManager.js';
import { createApp } from '../app.js';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe('CameraStore & RTSP helpers', () => {
  const tmpDir = makeTempDir('tapo-store-');
  after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  it('persists cameras, masks passwords, and preserves password on partial update', () => {
    const store = new CameraStore(tmpDir);
    const created = store.createCamera({
      name: 'Front Door',
      ip: '192.168.1.40',
      username: 'camuser',
      password: 's3cr@t:password',
    });

    const pub = toPublicCamera(created);
    assert.equal(pub.hasPassword, true);
    assert.equal('password' in pub, false);

    // Update without password should keep existing password
    const updated = store.updateCamera(created.id, { name: 'Porch' });
    assert.ok(updated);
    assert.equal(updated.name, 'Porch');
    assert.equal(updated.password, 's3cr@t:password');

    // Reload from disk to verify persistence
    const reloaded = new CameraStore(tmpDir);
    assert.equal(reloaded.getCamera(created.id)?.password, 's3cr@t:password');
  });

  it('URI-encodes RTSP credentials and redacts them in logs', () => {
    const url = buildRtspUrl({
      id: 'cam-1',
      name: 'Test',
      ip: '192.168.1.50',
      port: 554,
      username: 'user@home',
      password: 'p@ss:word/1',
      recordStream: 'stream1',
      liveStream: 'stream2',
      enabled: true,
      createdAt: '',
      updatedAt: '',
    });

    assert.equal(url, 'rtsp://user%40home:p%40ss%3Aword%2F1@192.168.1.50:554/stream1');
    assert.equal(
      redactRtspCredentials(`Error opening ${url}`),
      'Error opening rtsp://***:***@192.168.1.50:554/stream1'
    );
  });

  it('Mp4BoxSplitter reassembles split MP4 boxes across chunks', () => {
    const makeBox = (type: string, payloadSize: number) => {
      const buf = Buffer.alloc(8 + payloadSize);
      buf.writeUInt32BE(buf.length, 0);
      buf.write(type, 4, 4, 'ascii');
      return buf;
    };

    const ftyp = makeBox('ftyp', 12);
    const moov = makeBox('moov', 20);
    const moof = makeBox('moof', 16);
    const combined = Buffer.concat([ftyp, moov, moof]);

    const splitter = new Mp4BoxSplitter();
    // Split mid-moov and mid-moof
    const b1 = splitter.push(combined.subarray(0, 25));
    assert.equal(b1.length, 1);
    assert.equal(b1[0].type, 'ftyp');
    assert.equal(b1[0].data.length, ftyp.length);

    const b2 = splitter.push(combined.subarray(25, 55));
    assert.equal(b2.length, 1);
    assert.equal(b2[0].type, 'moov');
    assert.equal(b2[0].data.length, moov.length);

    const b3 = splitter.push(combined.subarray(55));
    assert.equal(b3.length, 1);
    assert.equal(b3[0].type, 'moof');
    assert.equal(b3[0].data.length, moof.length);
  });
});

describe('RecordingsService', () => {
  const tmpDir = makeTempDir('tapo-rec-');
  after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  it('rejects path traversal and lists/deletes valid clips', () => {
    const service = new RecordingsService(tmpDir);
    assert.equal(service.resolveClipPath('../etc', 'passwd.mp4'), null);
    assert.equal(service.resolveClipPath('cam-1', '../../secret.mp4'), null);
    assert.equal(service.resolveClipPath('cam-1', 'notes.txt'), null);

    const camDir = path.join(tmpDir, 'cam-1');
    fs.mkdirSync(camDir, { recursive: true });
    const clipPath = path.join(camDir, '2026-12-18_10-00-00.mp4');
    fs.writeFileSync(clipPath, Buffer.alloc(1024, 1));

    const clips = service.listClips([
      {
        id: 'cam-1',
        name: 'Living Room',
        ip: '192.168.1.50',
        port: 554,
        username: 'u',
        password: 'p',
        recordStream: 'stream1',
        liveStream: 'stream2',
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
    ]);
    assert.equal(clips.length, 1);
    assert.equal(clips[0].date, '2026-12-18');
    assert.equal(clips[0].cameraName, 'Living Room');
    assert.equal(clips[0].sizeBytes, 1024);

    assert.equal(service.deleteClip('cam-1', '2026-12-18_10-00-00.mp4'), true);
    assert.equal(fs.existsSync(clipPath), false);
  });

  it('cleans up old clips by age and size while protecting active recordings', () => {
    const recDir = makeTempDir('tapo-cleanup-');
    try {
      const service = new RecordingsService(recDir);
      const camDir = path.join(recDir, 'cam-1');
      fs.mkdirSync(camDir, { recursive: true });

      const oldFile = path.join(camDir, '2026-12-01_00-00-00.mp4');
      const midFile = path.join(camDir, '2026-12-18_08-00-00.mp4');
      const activeFile = path.join(camDir, '2026-12-18_19-00-00.mp4');

      fs.writeFileSync(oldFile, Buffer.alloc(500));
      fs.writeFileSync(midFile, Buffer.alloc(500));
      fs.writeFileSync(activeFile, Buffer.alloc(500));

      const now = Date.now();
      const tenDaysAgo = new Date(now - 10 * 24 * 60 * 60 * 1000);
      const twoHoursAgo = new Date(now - 2 * 60 * 60 * 1000);

      fs.utimesSync(oldFile, tenDaysAgo, tenDaysAgo);
      fs.utimesSync(midFile, twoHoursAgo, twoHoursAgo);

      // First test retentionDays = 7 (should delete oldFile, keep midFile and activeFile)
      const res1 = service.runCleanup(
        { segmentDurationSeconds: 600, retentionDays: 7, maxStorageGb: 0 },
        new Set(['cam-1'])
      );
      assert.equal(res1.deletedFiles, 1);
      assert.equal(fs.existsSync(oldFile), false);
      assert.equal(fs.existsSync(midFile), true);
      assert.equal(fs.existsSync(activeFile), true);

      // Next test maxStorageGb tiny cap: should delete midFile, but still protect activeFile
      const res2 = service.runCleanup(
        { segmentDurationSeconds: 600, retentionDays: 0, maxStorageGb: 0.0000001 },
        new Set(['cam-1'])
      );
      assert.equal(res2.deletedFiles, 1);
      assert.equal(fs.existsSync(midFile), false);
      assert.equal(fs.existsSync(activeFile), true);
    } finally {
      fs.rmSync(recDir, { recursive: true, force: true });
    }
  });
});

describe('Express API integration', () => {
  const rootTmp = makeTempDir('tapo-api-');
  const dataDir = path.join(rootTmp, 'data');
  const recordingsDir = path.join(rootTmp, 'recordings');
  const hlsDir = path.join(rootTmp, 'hls');

  const { app, live, recorder } = createApp({
    port: 0,
    dataDir,
    recordingsDir,
    hlsDir,
    ffmpegPath: 'ffmpeg-nonexistent-for-test',
    clientDistDir: path.join(rootTmp, 'nonexistent-dist'),
  });

  const server = app.listen(0);
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  after(async () => {
    live.stopAll();
    await recorder.stopAll();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(rootTmp, { recursive: true, force: true });
  });

  it('GET /api/health returns storage stats and ffmpeg status', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; ffmpegAvailable: boolean };
    assert.equal(body.ok, true);
    assert.equal(body.ffmpegAvailable, false);
  });

  it('supports camera CRUD without leaking passwords', async () => {
    const createRes = await fetch(`${baseUrl}/api/cameras`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Garage',
        ip: '192.168.1.99',
        username: 'admin',
        password: 'secret',
        enabled: false,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      camera: { id: string; hasPassword: boolean; password?: string };
    };
    assert.equal(created.camera.hasPassword, true);
    assert.equal(created.camera.password, undefined);

    const listRes = await fetch(`${baseUrl}/api/cameras`);
    assert.equal(listRes.status, 200);
    const listed = (await listRes.json()) as { cameras: Array<{ id: string }> };
    assert.equal(listed.cameras.length, 1);

    const delRes = await fetch(`${baseUrl}/api/cameras/${created.camera.id}`, {
      method: 'DELETE',
    });
    assert.equal(delRes.status, 200);
  });

  it('streams recordings with Range support and download header', async () => {
    const camDir = path.join(recordingsDir, 'cam-test');
    fs.mkdirSync(camDir, { recursive: true });
    const sampleData = Buffer.from('0123456789abcdef');
    fs.writeFileSync(path.join(camDir, '2026-12-18_12-00-00.mp4'), sampleData);

    const listRes = await fetch(`${baseUrl}/api/recordings`);
    const listBody = (await listRes.json()) as { clips: Array<{ url: string; downloadUrl: string }> };
    assert.equal(listBody.clips.length, 1);

    const rangeRes = await fetch(`${baseUrl}${listBody.clips[0].url}`, {
      headers: { Range: 'bytes=0-3' },
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get('content-range'), 'bytes 0-3/16');
    assert.equal(await rangeRes.text(), '0123');

    const dlRes = await fetch(`${baseUrl}${listBody.clips[0].downloadUrl}`);
    assert.equal(dlRes.status, 200);
    assert.match(dlRes.headers.get('content-disposition') ?? '', /attachment/);
  });

  it('updates settings via PUT /api/settings', async () => {
    const res = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ retentionDays: 14, maxStorageGb: 100 }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      settings: { retentionDays: number; maxStorageGb: number };
    };
    assert.equal(body.settings.retentionDays, 14);
    assert.equal(body.settings.maxStorageGb, 100);
  });
});
