import { CircleDot, Play, Plus, Square, Video } from 'lucide-react';
import { api, type Camera } from '../api';
import { HlsPlayer } from '../components/HlsPlayer';

interface LiveViewPageProps {
  cameras: Camera[];
  ffmpegAvailable: boolean;
  onRefresh: () => Promise<void>;
  onGoToCameras: () => void;
}

const STATE_BADGE: Record<Camera['status']['state'], { label: string; cls: string }> = {
  recording: { label: 'Recording', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40' },
  starting: { label: 'Starting', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' },
  reconnecting: {
    label: 'Reconnecting',
    cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  },
  error: { label: 'Error', cls: 'bg-red-500/20 text-red-300 border-red-500/40' },
  stopped: { label: 'Stopped', cls: 'bg-slate-700/50 text-slate-300 border-slate-600' },
};

export function LiveViewPage({
  cameras,
  ffmpegAvailable,
  onRefresh,
  onGoToCameras,
}: LiveViewPageProps) {
  async function handleToggleRecord(cam: Camera) {
    if (cam.status.state === 'stopped' || cam.status.state === 'error') {
      await api.startRecording(cam.id);
    } else {
      await api.stopRecording(cam.id);
    }
    await onRefresh();
  }

  if (cameras.length === 0) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-sky-500/15 text-sky-400">
          <Video className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-semibold text-white">No Tapo C210 cameras added yet</h2>
        <p className="mt-2 text-sm text-slate-400">
          In the Tapo mobile app, open your camera&apos;s{' '}
          <span className="text-slate-200">Device Settings → Advanced Settings → Camera Account</span>{' '}
          to create a local username and password. Then add your camera&apos;s IP address here to
          start recording locally.
        </p>
        <button
          type="button"
          onClick={onGoToCameras}
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500"
        >
          <Plus className="h-4 w-4" />
          Add Your First Camera
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {cameras.map((cam) => {
        const badge = STATE_BADGE[cam.status.state];
        const isStopped = cam.status.state === 'stopped' || cam.status.state === 'error';

        return (
          <div
            key={cam.id}
            className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/70 shadow-sm"
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <div>
                <h3 className="font-semibold text-white">{cam.name}</h3>
                <p className="text-xs text-slate-400">
                  {cam.ip}:{cam.port} • Record: {cam.recordStream}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.cls}`}
                >
                  <CircleDot className="h-3 w-3" />
                  {badge.label}
                </span>
                <button
                  type="button"
                  onClick={() => void handleToggleRecord(cam)}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    isStopped
                      ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                      : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  {isStopped ? (
                    <>
                      <Play className="h-3 w-3" /> Record
                    </>
                  ) : (
                    <>
                      <Square className="h-3 w-3" /> Stop
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="p-3">
              <HlsPlayer
                cameraId={cam.id}
                initialStream={cam.liveStream}
                ffmpegAvailable={ffmpegAvailable}
              />
              {cam.status.lastError && (
                <p className="mt-2 truncate text-xs text-amber-400" title={cam.status.lastError}>
                  Recorder note: {cam.status.lastError}
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
