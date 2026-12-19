import { useState, type FormEvent } from 'react';
import { CheckCircle2, ChevronDown, Edit2, Plus, Trash2, Wifi, X, XCircle } from 'lucide-react';
import { api, type Camera, type CameraFormInput } from '../api';

interface CamerasPageProps {
  cameras: Camera[];
  onRefresh: () => Promise<void>;
}

const EMPTY_FORM: CameraFormInput = {
  name: '',
  ip: '',
  port: 554,
  username: '',
  password: '',
  recordStream: 'stream1',
  liveStream: 'stream2',
  enabled: true,
};

export function CamerasPage({ cameras, onRefresh }: CamerasPageProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<CameraFormInput>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, { loading?: boolean; ok?: boolean; error?: string }>
  >({});

  function openAdd() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(cam: Camera) {
    setEditingId(cam.id);
    setForm({
      name: cam.name,
      ip: cam.ip,
      port: cam.port,
      username: cam.username,
      password: '',
      recordStream: cam.recordStream,
      liveStream: cam.liveStream,
      enabled: cam.enabled,
    });
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      if (editingId) {
        await api.updateCamera(editingId, form);
      } else {
        await api.createCamera(form);
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save camera');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(cam: Camera) {
    if (!window.confirm(`Remove camera "${cam.name}"? Existing recordings on disk will remain.`)) {
      return;
    }
    await api.deleteCamera(cam.id);
    await onRefresh();
  }

  async function handleTest(cam: Camera) {
    setTestResults((prev) => ({ ...prev, [cam.id]: { loading: true } }));
    try {
      const res = await api.testCamera(cam.id);
      setTestResults((prev) => ({ ...prev, [cam.id]: res }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [cam.id]: { ok: false, error: err instanceof Error ? err.message : 'Test failed' },
      }));
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">Tapo Cameras</h2>
          <p className="text-xs text-slate-400">
            Configure your Tapo C210 local Camera Account credentials and RTSP stream quality.
          </p>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500"
        >
          <Plus className="h-4 w-4" />
          Add Camera
        </button>
      </div>

      <div className="space-y-3">
        {cameras.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">
            No cameras configured. Click &ldquo;Add Camera&rdquo; to connect a Tapo C210.
          </div>
        ) : (
          cameras.map((cam) => {
            const test = testResults[cam.id];
            return (
              <div
                key={cam.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/70 p-4"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold text-white">{cam.name}</h3>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        cam.enabled
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {cam.enabled ? 'Auto-Record On' : 'Auto-Record Off'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    rtsp://{cam.username}:***@{cam.ip}:{cam.port}/{cam.recordStream} (Live:{' '}
                    {cam.liveStream})
                  </p>
                  {test && !test.loading && (
                    <p
                      className={`mt-1.5 flex items-center gap-1.5 text-xs ${
                        test.ok ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {test.ok ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" /> RTSP connection succeeded
                        </>
                      ) : (
                        <>
                          <XCircle className="h-3.5 w-3.5" /> {test.error ?? 'Connection failed'}
                        </>
                      )}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={test?.loading}
                    onClick={() => void handleTest(cam)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                  >
                    <Wifi className="h-3.5 w-3.5" />
                    {test?.loading ? 'Testing…' : 'Test RTSP'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(cam)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(cam)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600/20 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-600/30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-800 bg-slate-900 p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">
                {editingId ? 'Edit Camera' : 'Add Tapo C210 Camera'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Camera Name</label>
                <input
                  required
                  type="text"
                  placeholder="Living Room"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    IP Address
                  </label>
                  <input
                    required
                    type="text"
                    placeholder="192.168.1.50"
                    value={form.ip}
                    onChange={(e) => setForm({ ...form, ip: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">RTSP Port</label>
                  <input
                    required
                    type="number"
                    value={form.port}
                    onChange={(e) => setForm({ ...form, port: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Camera Account User
                  </label>
                  <input
                    required
                    type="text"
                    value={form.username}
                    onChange={(e) => setForm({ ...form, username: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Password {editingId ? '(blank keeps current)' : ''}
                  </label>
                  <input
                    required={!editingId}
                    type="password"
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Record Stream
                  </label>
                  <div className="relative flex items-center">
                    <select
                      value={form.recordStream}
                      onChange={(e) =>
                        setForm({ ...form, recordStream: e.target.value as 'stream1' | 'stream2' })
                      }
                      className="w-full appearance-none rounded-lg border border-slate-700 bg-slate-950 py-2 pl-3 pr-9 text-sm text-white"
                    >
                      <option value="stream1">stream1 (HD 2K/1080p)</option>
                      <option value="stream2">stream2 (SD 360p)</option>
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 h-4 w-4 text-slate-400" />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Live View Stream
                  </label>
                  <div className="relative flex items-center">
                    <select
                      value={form.liveStream}
                      onChange={(e) =>
                        setForm({ ...form, liveStream: e.target.value as 'stream1' | 'stream2' })
                      }
                      className="w-full appearance-none rounded-lg border border-slate-700 bg-slate-950 py-2 pl-3 pr-9 text-sm text-white"
                    >
                      <option value="stream2">stream2 (SD - Fast)</option>
                      <option value="stream1">stream1 (HD)</option>
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 h-4 w-4 text-slate-400" />
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 pt-1 text-sm text-slate-300">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-700 bg-slate-950"
                />
                Start continuous recording automatically
              </label>

              {formError && <p className="text-xs text-rose-400">{formError}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  {saving ? 'Saving…' : 'Save Camera'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
