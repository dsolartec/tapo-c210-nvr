export type StreamType = 'stream1' | 'stream2';
export type RecorderState = 'stopped' | 'starting' | 'recording' | 'reconnecting' | 'error';

export interface CameraRuntimeStatus {
  cameraId: string;
  state: RecorderState;
  pid: number | null;
  startedAt: string | null;
  lastError: string | null;
  reconnectAttempts: number;
}

export interface Camera {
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
  status: CameraRuntimeStatus;
}

export interface CameraFormInput {
  name: string;
  ip: string;
  port: number;
  username: string;
  password?: string;
  recordStream: StreamType;
  liveStream: StreamType;
  enabled: boolean;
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

export interface StorageSettings {
  segmentDurationSeconds: number;
  retentionDays: number;
  maxStorageGb: number;
}

export interface StorageStats {
  totalBytes: number;
  totalFiles: number;
  byCamera: Record<string, { bytes: number; files: number }>;
}

export interface HealthStatus {
  ok: boolean;
  ffmpegAvailable: boolean;
  ffmpegVersion: string | null;
  storage: StorageStats;
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  health: () => request<HealthStatus>('/api/health'),

  listCameras: () => request<{ cameras: Camera[] }>('/api/cameras'),
  createCamera: (input: CameraFormInput) =>
    request<{ camera: Camera }>('/api/cameras', { method: 'POST', body: JSON.stringify(input) }),
  updateCamera: (id: string, input: Partial<CameraFormInput>) =>
    request<{ camera: Camera }>(`/api/cameras/${id}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
  deleteCamera: (id: string) =>
    request<{ ok: boolean }>(`/api/cameras/${id}`, { method: 'DELETE' }),
  startRecording: (id: string) =>
    request<{ status: CameraRuntimeStatus }>(`/api/cameras/${id}/start`, { method: 'POST' }),
  stopRecording: (id: string) =>
    request<{ status: CameraRuntimeStatus }>(`/api/cameras/${id}/stop`, { method: 'POST' }),
  testCamera: (id: string, stream?: StreamType) =>
    request<{ ok: boolean; error?: string }>(`/api/cameras/${id}/test`, {
      method: 'POST',
      body: JSON.stringify({ stream }),
    }),

  startLive: (cameraId: string, stream?: StreamType) =>
    request<{ playlistUrl: string; stream: StreamType }>(`/api/live/${cameraId}/start`, {
      method: 'POST',
      body: JSON.stringify({ stream }),
    }),
  stopLive: (cameraId: string) =>
    request<{ ok: boolean }>(`/api/live/${cameraId}/stop`, { method: 'POST' }),

  listRecordings: (cameraId?: string, date?: string) => {
    const params = new URLSearchParams();
    if (cameraId) params.set('cameraId', cameraId);
    if (date) params.set('date', date);
    const qs = params.toString();
    return request<{ clips: RecordingClip[] }>(`/api/recordings${qs ? `?${qs}` : ''}`);
  },
  deleteRecording: (cameraId: string, filename: string) =>
    request<{ ok: boolean }>(
      `/api/recordings/${encodeURIComponent(cameraId)}/${encodeURIComponent(filename)}`,
      { method: 'DELETE' }
    ),

  getSettings: () =>
    request<{ settings: StorageSettings; storage: StorageStats }>('/api/settings'),
  updateSettings: (settings: Partial<StorageSettings>) =>
    request<{ settings: StorageSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),
  runCleanup: () =>
    request<{
      result: { deletedFiles: number; freedBytes: number; errors: string[] };
      storage: StorageStats;
    }>('/api/settings/cleanup', { method: 'POST' }),
};

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, i);
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}
