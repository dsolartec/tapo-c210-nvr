import { useEffect, useState, type FormEvent } from 'react';
import { HardDrive, Save, Trash2 } from 'lucide-react';
import { api, formatBytes, type StorageSettings, type StorageStats } from '../api';

export function SettingsPage() {
  const [settings, setSettings] = useState<StorageSettings>({
    segmentDurationSeconds: 600,
    retentionDays: 7,
    maxStorageGb: 50,
  });
  const [storage, setStorage] = useState<StorageStats>({
    totalBytes: 0,
    totalFiles: 0,
    byCamera: {},
  });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function load() {
    const res = await api.getSettings();
    setSettings(res.settings);
    setStorage(res.storage);
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const res = await api.updateSettings(settings);
      setSettings(res.settings);
      setMessage('Settings saved. New segment duration applies when recorders restart.');
    } finally {
      setSaving(false);
    }
  }

  async function handleCleanup() {
    setMessage(null);
    const res = await api.runCleanup();
    setStorage(res.storage);
    setMessage(
      `Cleanup complete: removed ${res.result.deletedFiles} file(s), freed ${formatBytes(
        res.result.freedBytes
      )}.`
    );
  }

  const maxBytes = settings.maxStorageGb > 0 ? settings.maxStorageGb * 1024 * 1024 * 1024 : 0;
  const usagePct = maxBytes > 0 ? Math.min(100, (storage.totalBytes / maxBytes) * 100) : 0;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <HardDrive className="h-5 w-5 text-sky-400" />
            <h2 className="text-base font-semibold text-white">Local Storage Usage</h2>
          </div>
          <span className="text-sm font-medium text-slate-200">
            {formatBytes(storage.totalBytes)} ({storage.totalFiles} clips)
          </span>
        </div>

        {maxBytes > 0 && (
          <div className="mt-4">
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-sky-500 transition-all"
                style={{ width: `${usagePct}%` }}
              />
            </div>
            <p className="mt-1.5 text-xs text-slate-400">
              {usagePct.toFixed(1)}% of {settings.maxStorageGb} GB cap
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={() => void handleCleanup()}
          className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Run Retention Cleanup Now
        </button>
      </div>

      <form
        onSubmit={(e) => void handleSave(e)}
        className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/70 p-6"
      >
        <h2 className="text-base font-semibold text-white">Recording & Retention Policy</h2>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">
            Clip Segment Duration (seconds)
          </label>
          <input
            type="number"
            min={30}
            max={3600}
            value={settings.segmentDurationSeconds}
            onChange={(e) =>
              setSettings({ ...settings, segmentDurationSeconds: Number(e.target.value) })
            }
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
          <p className="mt-1 text-xs text-slate-500">
            Default is 600 seconds (10-minute MP4 clips).
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Retention Days (0 = unlimited)
            </label>
            <input
              type="number"
              min={0}
              value={settings.retentionDays}
              onChange={(e) => setSettings({ ...settings, retentionDays: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Max Storage Cap in GB (0 = unlimited)
            </label>
            <input
              type="number"
              min={0}
              value={settings.maxStorageGb}
              onChange={(e) => setSettings({ ...settings, maxStorageGb: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>
        </div>

        {message && <p className="text-xs text-emerald-400">{message}</p>}

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {saving ? 'Saving…' : 'Save Settings'}
        </button>
      </form>
    </div>
  );
}
