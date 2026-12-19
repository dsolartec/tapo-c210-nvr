import { useEffect, useState } from 'react';
import { AlertTriangle, Camera as CameraIcon, Film, Settings, Video } from 'lucide-react';
import { api, type Camera, type HealthStatus } from './api';
import { LiveViewPage } from './pages/LiveViewPage';
import { RecordingsPage } from './pages/RecordingsPage';
import { CamerasPage } from './pages/CamerasPage';
import { SettingsPage } from './pages/SettingsPage';

type Tab = 'live' | 'recordings' | 'cameras' | 'settings';

export function App() {
  const [tab, setTab] = useState<Tab>('live');
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [health, setHealth] = useState<HealthStatus | null>(null);

  async function refresh() {
    const [camRes, healthRes] = await Promise.all([api.listCameras(), api.health()]);
    setCameras(camRes.cameras);
    setHealth(healthRes);
  }

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      void refresh();
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  const navItems: { id: Tab; label: string; icon: typeof Video }[] = [
    { id: 'live', label: 'Live View', icon: Video },
    { id: 'recordings', label: 'Recordings', icon: Film },
    { id: 'cameras', label: 'Cameras', icon: CameraIcon },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-600 font-bold text-white">
              NVR
            </div>
            <div>
              <h1 className="text-base font-semibold text-white">Tapo Local NVR</h1>
              <p className="text-xs text-slate-400">Self-hosted C210 recorder</p>
            </div>
          </div>

          <nav className="flex items-center gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ${
                    active
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {health && !health.ffmpegAvailable && (
          <div className="mb-6 flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            <div>
              <p className="font-semibold">FFmpeg is not installed or not in PATH</p>
              <p className="mt-1 text-xs text-amber-200/80">
                Recording and live HLS streaming require FFmpeg. On macOS, run{' '}
                <code className="rounded bg-slate-900 px-1.5 py-0.5 text-amber-300">
                  brew install ffmpeg
                </code>{' '}
                and restart the server.
              </p>
            </div>
          </div>
        )}

        {tab === 'live' && (
          <LiveViewPage
            cameras={cameras}
            ffmpegAvailable={health?.ffmpegAvailable ?? true}
            onRefresh={refresh}
            onGoToCameras={() => setTab('cameras')}
          />
        )}
        {tab === 'recordings' && <RecordingsPage cameras={cameras} />}
        {tab === 'cameras' && <CamerasPage cameras={cameras} onRefresh={refresh} />}
        {tab === 'settings' && <SettingsPage />}
      </main>
    </div>
  );
}

export default App;
