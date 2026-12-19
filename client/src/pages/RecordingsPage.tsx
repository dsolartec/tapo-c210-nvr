import { useEffect, useRef, useState } from 'react';
import { Calendar, ChevronDown, Download, Film, RefreshCw, Trash2 } from 'lucide-react';
import { api, formatBytes, type Camera, type RecordingClip } from '../api';

interface RecordingsPageProps {
  cameras: Camera[];
}

export function RecordingsPage({ cameras }: RecordingsPageProps) {
  const [selectedCamera, setSelectedCamera] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [clips, setClips] = useState<RecordingClip[]>([]);
  const [activeClip, setActiveClip] = useState<RecordingClip | null>(null);
  const [loading, setLoading] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  async function loadClips() {
    setLoading(true);
    try {
      const res = await api.listRecordings(
        selectedCamera || undefined,
        selectedDate || undefined
      );
      setClips(res.clips);
      if (
        activeClip &&
        !res.clips.some(
          (c) => c.cameraId === activeClip.cameraId && c.filename === activeClip.filename
        )
      ) {
        setActiveClip(null);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadClips();
  }, [selectedCamera, selectedDate]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, activeClip]);

  async function handleDelete(clip: RecordingClip) {
    if (!window.confirm(`Delete recording ${clip.filename}?`)) return;
    await api.deleteRecording(clip.cameraId, clip.filename);
    if (activeClip?.cameraId === clip.cameraId && activeClip?.filename === clip.filename) {
      setActiveClip(null);
    }
    await loadClips();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative inline-flex items-center">
            <select
              value={selectedCamera}
              onChange={(e) => setSelectedCamera(e.target.value)}
              className="appearance-none rounded-lg border border-slate-700 bg-slate-950 py-2 pl-3 pr-9 text-sm text-slate-100"
            >
              <option value="">All Cameras</option>
              {cameras.map((cam) => (
                <option key={cam.id} value={cam.id}>
                  {cam.name}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 h-4 w-4 text-slate-400" />
          </div>

          <div className="relative flex items-center">
            <Calendar className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-sm text-slate-100 [color-scheme:dark]"
            />
          </div>

          {selectedDate && (
            <button
              type="button"
              onClick={() => setSelectedDate('')}
              className="text-xs text-sky-400 hover:underline"
            >
              Clear date
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => void loadClips()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/70">
            {activeClip ? (
              <div>
                <div className="aspect-video bg-black">
                  <video
                    ref={videoRef}
                    key={`${activeClip.cameraId}/${activeClip.filename}`}
                    src={activeClip.url}
                    controls
                    autoPlay
                    className="h-full w-full"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 p-4">
                  <div>
                    <p className="font-medium text-white">{activeClip.cameraName}</p>
                    <p className="text-xs text-slate-400">
                      {new Date(activeClip.timestamp).toLocaleString()} •{' '}
                      {formatBytes(activeClip.sizeBytes)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-xs">
                      {[0.5, 1, 2, 4].map((rate) => (
                        <button
                          key={rate}
                          type="button"
                          onClick={() => setPlaybackRate(rate)}
                          className={`rounded px-2 py-1 font-medium ${
                            playbackRate === rate
                              ? 'bg-sky-600 text-white'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          {rate}x
                        </button>
                      ))}
                    </div>
                    <a
                      href={activeClip.downloadUrl}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleDelete(activeClip)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600/20 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-600/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex aspect-video flex-col items-center justify-center p-8 text-center text-slate-400">
                <Film className="mb-3 h-10 w-10 text-slate-600" />
                <p className="text-sm font-medium text-slate-300">Select a recording to play</p>
                <p className="mt-1 text-xs text-slate-500">
                  Recorded MP4 clips appear in the list on the right.
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70">
          <div className="border-b border-slate-800 px-4 py-3">
            <h3 className="text-sm font-semibold text-white">
              Recorded Clips ({clips.length})
            </h3>
          </div>
          <div className="max-h-[540px] divide-y divide-slate-800/80 overflow-y-auto">
            {clips.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                No recordings found for the current filter.
              </p>
            ) : (
              clips.map((clip) => {
                const isSelected =
                  activeClip?.cameraId === clip.cameraId &&
                  activeClip?.filename === clip.filename;
                return (
                  <div
                    key={`${clip.cameraId}/${clip.filename}`}
                    onClick={() => setActiveClip(clip)}
                    className={`flex cursor-pointer items-center justify-between gap-2 px-4 py-3 transition ${
                      isSelected ? 'bg-sky-500/15' : 'hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-100">
                        {clip.cameraName}
                      </p>
                      <p className="truncate text-xs text-slate-400">
                        {new Date(clip.timestamp).toLocaleString()}
                      </p>
                      <p className="text-[11px] text-slate-500">{formatBytes(clip.sizeBytes)}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <a
                        href={clip.downloadUrl}
                        onClick={(e) => e.stopPropagation()}
                        className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                        title="Download MP4"
                      >
                        <Download className="h-4 w-4" />
                      </a>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDelete(clip);
                        }}
                        className="rounded p-1.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                        title="Delete clip"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
