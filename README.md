# Tapo Local NVR

A self-hosted Network Video Recorder (NVR) web application for **TP-Link Tapo C210** cameras. Record continuously to your own disk as segmented MP4 clips, watch live camera feeds in your browser, browse/play/download/delete recordings, and automatically clean up old clips by age or storage cap.

## Prerequisites

- **Node.js 20+** (tested on Node v24)
- **FFmpeg** installed and available in your `PATH`:
  ```bash
  brew install ffmpeg
  ```

## Tapo C210 Camera Setup

1. Open the **Tapo** mobile app and select your Tapo C210 camera.
2. Go to **Device Settings → Advanced Settings → Camera Account**.
3. Create a local **Username** and **Password** (this is separate from your TP-Link cloud login).
4. Note your camera's local **IP Address** (from **Device Settings → Device Info**). Assigning a static IP / DHCP reservation in your router is recommended so the IP doesn't change after a reboot.

> **Stream notes:**
> - `stream1` = Main HD stream (2K / 1080p) — best for recording.
> - `stream2` = Sub-stream (360p) — fast startup for live browser viewing.
> - Tapo C210 outputs H.264 video + `pcm_alaw` audio. The recorder copies video losslessly (`-c:v copy`) and transcodes audio to AAC so MP4 files play cleanly in any browser.

## Running the App

### Development (backend + Vite dev server)
```bash
npm install
npm run dev
```
- Web UI: http://localhost:5173
- Backend API: http://localhost:3001

### Production Build & Start
```bash
npm run build
npm start
```
In production, the Express server serves the built React app on http://localhost:3001.

## Storage & Configuration

By default, files are stored in the project directory:
- `data/config.json` — Camera definitions & retention settings
- `recordings/<cameraId>/YYYY-MM-DD_HH-mm-ss.mp4` — Recorded MP4 segments

You can override paths and port via environment variables:
- `PORT` (default `3001`)
- `DATA_DIR` (default `./data`)
- `RECORDINGS_DIR` (default `./recordings`)
- `HLS_DIR` (default `./data/hls`)
- `FFMPEG_PATH` (default `ffmpeg`)

## Verification Commands

```bash
npm run typecheck
npm run build
npm test
```
