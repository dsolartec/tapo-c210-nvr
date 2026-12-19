export type StreamType = 'stream1' | 'stream2';

export interface Camera {
  id: string;
  name: string;
  ip: string;
  port: number;
  username: string;
  password: string;
  recordStream: StreamType;
  liveStream: StreamType;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CameraPublic {
  id: string;
  name: string;
  ip: string;
  port: number;
  username: string;
  hasPassword: boolean;
  recordStream: StreamType;
  liveStream: StreamType;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CameraInput {
  name: string;
  ip: string;
  port?: number;
  username: string;
  password?: string;
  recordStream?: StreamType;
  liveStream?: StreamType;
  enabled?: boolean;
}

export type RecorderState = 'stopped' | 'starting' | 'recording' | 'reconnecting' | 'error';

export interface CameraRuntimeStatus {
  cameraId: string;
  state: RecorderState;
  pid: number | null;
  startedAt: string | null;
  lastError: string | null;
  reconnectAttempts: number;
}

export interface CameraWithStatus extends CameraPublic {
  status: CameraRuntimeStatus;
}

export interface StorageSettings {
  segmentDurationSeconds: number;
  retentionDays: number;
  maxStorageGb: number;
}

export interface PersistedConfig {
  cameras: Camera[];
  settings: StorageSettings;
}

export interface RecordingClip {
  cameraId: string;
  cameraName: string;
  filename: string;
  date: string;
  timestamp: string;
  sizeBytes: number;
  url: string;
  downloadUrl: string;
}

export interface StorageStats {
  totalBytes: number;
  totalFiles: number;
  byCamera: Record<string, { bytes: number; files: number }>;
}

export interface CleanupResult {
  deletedFiles: number;
  freedBytes: number;
  errors: string[];
}

export interface HealthStatus {
  ok: boolean;
  ffmpegAvailable: boolean;
  ffmpegVersion: string | null;
  storage: StorageStats;
}
