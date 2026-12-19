import path from 'node:path';

export interface AppConfig {
  port: number;
  dataDir: string;
  recordingsDir: string;
  hlsDir: string;
  ffmpegPath: string;
  clientDistDir: string;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const rootDir = process.cwd();
  // When running from server/ workspace, default data/recordings to repo root unless overridden
  const baseDir = path.basename(rootDir) === 'server' ? path.resolve(rootDir, '..') : rootDir;

  const dataDir = overrides.dataDir ?? process.env.DATA_DIR ?? path.join(baseDir, 'data');
  const recordingsDir =
    overrides.recordingsDir ?? process.env.RECORDINGS_DIR ?? path.join(baseDir, 'recordings');
  const hlsDir = overrides.hlsDir ?? process.env.HLS_DIR ?? path.join(dataDir, 'hls');
  const clientDistDir =
    overrides.clientDistDir ?? process.env.CLIENT_DIST_DIR ?? path.join(baseDir, 'client', 'dist');

  return {
    port: overrides.port ?? Number(process.env.PORT ?? 3001),
    dataDir: path.resolve(dataDir),
    recordingsDir: path.resolve(recordingsDir),
    hlsDir: path.resolve(hlsDir),
    ffmpegPath: overrides.ffmpegPath ?? process.env.FFMPEG_PATH ?? 'ffmpeg',
    clientDistDir: path.resolve(clientDistDir),
  };
}
