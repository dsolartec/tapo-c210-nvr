import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  Camera,
  CameraInput,
  CameraPublic,
  PersistedConfig,
  StorageSettings,
} from '../types.js';

export const DEFAULT_SETTINGS: StorageSettings = {
  segmentDurationSeconds: 600,
  retentionDays: 7,
  maxStorageGb: 50,
};

export function toPublicCamera(camera: Camera): CameraPublic {
  return {
    id: camera.id,
    name: camera.name,
    ip: camera.ip,
    port: camera.port,
    username: camera.username,
    hasPassword: camera.password.length > 0,
    recordStream: camera.recordStream,
    liveStream: camera.liveStream,
    enabled: camera.enabled,
    createdAt: camera.createdAt,
    updatedAt: camera.updatedAt,
  };
}

export class CameraStore {
  private readonly configPath: string;
  private state: PersistedConfig;

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.configPath = path.join(dataDir, 'config.json');
    this.state = this.load();
  }

  private load(): PersistedConfig {
    if (!fs.existsSync(this.configPath)) {
      const initial: PersistedConfig = {
        cameras: [],
        settings: { ...DEFAULT_SETTINGS },
      };
      this.writeAtomic(initial);
      return initial;
    }

    const raw = fs.readFileSync(this.configPath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<PersistedConfig>;
    return {
      cameras: Array.isArray(parsed.cameras) ? parsed.cameras : [],
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings ?? {}),
      },
    };
  }

  private writeAtomic(next: PersistedConfig): void {
    const tmpPath = `${this.configPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), 'utf-8');
    fs.renameSync(tmpPath, this.configPath);
  }

  listCameras(): Camera[] {
    return this.state.cameras.map((c) => ({ ...c }));
  }

  listPublicCameras(): CameraPublic[] {
    return this.state.cameras.map(toPublicCamera);
  }

  getCamera(id: string): Camera | undefined {
    const found = this.state.cameras.find((c) => c.id === id);
    return found ? { ...found } : undefined;
  }

  createCamera(input: CameraInput): Camera {
    const now = new Date().toISOString();
    const camera: Camera = {
      id: `cam-${crypto.randomBytes(4).toString('hex')}`,
      name: input.name.trim(),
      ip: input.ip.trim(),
      port: Number(input.port ?? 554),
      username: input.username.trim(),
      password: input.password ?? '',
      recordStream: input.recordStream ?? 'stream1',
      liveStream: input.liveStream ?? 'stream2',
      enabled: input.enabled ?? true,
      createdAt: now,
      updatedAt: now,
    };
    this.state.cameras.push(camera);
    this.writeAtomic(this.state);
    return { ...camera };
  }

  updateCamera(id: string, input: Partial<CameraInput>): Camera | undefined {
    const idx = this.state.cameras.findIndex((c) => c.id === id);
    if (idx === -1) return undefined;

    const existing = this.state.cameras[idx];
    const updated: Camera = {
      ...existing,
      name: input.name !== undefined ? input.name.trim() : existing.name,
      ip: input.ip !== undefined ? input.ip.trim() : existing.ip,
      port: input.port !== undefined ? Number(input.port) : existing.port,
      username: input.username !== undefined ? input.username.trim() : existing.username,
      // Preserve existing password if omitted or empty string on update
      password:
        input.password !== undefined && input.password.length > 0
          ? input.password
          : existing.password,
      recordStream: input.recordStream ?? existing.recordStream,
      liveStream: input.liveStream ?? existing.liveStream,
      enabled: input.enabled ?? existing.enabled,
      updatedAt: new Date().toISOString(),
    };

    this.state.cameras[idx] = updated;
    this.writeAtomic(this.state);
    return { ...updated };
  }

  deleteCamera(id: string): boolean {
    const idx = this.state.cameras.findIndex((c) => c.id === id);
    if (idx === -1) return false;
    this.state.cameras.splice(idx, 1);
    this.writeAtomic(this.state);
    return true;
  }

  getSettings(): StorageSettings {
    return { ...this.state.settings };
  }

  updateSettings(partial: Partial<StorageSettings>): StorageSettings {
    const next: StorageSettings = {
      segmentDurationSeconds: Math.max(
        30,
        Math.min(3600, Number(partial.segmentDurationSeconds ?? this.state.settings.segmentDurationSeconds))
      ),
      retentionDays: Math.max(0, Number(partial.retentionDays ?? this.state.settings.retentionDays)),
      maxStorageGb: Math.max(0, Number(partial.maxStorageGb ?? this.state.settings.maxStorageGb)),
    };
    this.state.settings = next;
    this.writeAtomic(this.state);
    return { ...next };
  }
}
