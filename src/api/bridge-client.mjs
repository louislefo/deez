import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { BRIDGE_HOST, BRIDGE_PORT, HIDDEN_FLAG } from '../config/constants.mjs';
import { resolveDeezerInstallation } from '../config/deezer-paths.mjs';

let autoStartedBackground = false;

export function spawnDeezerBackground() {
  const install = resolveDeezerInstallation();
  if (!install) return false;

  const args = [
    HIDDEN_FLAG,
    '--disable-gpu',
    '--disable-gpu-compositing',
    '--disable-extensions',
    '--disable-component-update',
    '--disk-cache-size=10485760',
    '--media-cache-size=10485760',
    '--js-flags=--max-old-space-size=192'
  ];

  const child = spawn(install.exePath, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  });
  child.unref();
  autoStartedBackground = true;
  return true;
}

export function hasAutoStarted() {
  return autoStartedBackground;
}

export function bridgeRequest(method, urlPath, payload = null, timeoutMs = 6500) {
  return new Promise((resolve, reject) => {
    const data = payload ? JSON.stringify(payload) : null;
    const req = http.request(
      {
        hostname: BRIDGE_HOST,
        port: BRIDGE_PORT,
        path: urlPath,
        method,
        timeout: timeoutMs,
        headers: data
          ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }
          : {}
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => {
          try {
            resolve(JSON.parse(raw));
          } catch {
            resolve({ ok: false, raw });
          }
        });
      }
    );
    req.on('timeout', () => { req.destroy(new Error('Deezer bridge timeout')); });
    req.on('error', (err) => reject(err));
    if (data) req.write(data);
    req.end();
  });
}

export async function ensureBridgeReady(maxWaitMs = 12000) {
  try {
    const s = await bridgeRequest('GET', '/status', null, 2000);
    if (s && s.ok && s.connected) return true;
  } catch {}

  if (!autoStartedBackground) {
    if (!spawnDeezerBackground()) return false;
  }

  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 450));
    try {
      const s = await bridgeRequest('GET', '/status', null, 2000);
      if (s && s.ok && s.connected) return true;
    } catch {}
  }
  return false;
}

export function stopDeezerProcessSync() {
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill.exe', ['/IM', 'Deezer.exe', '/F'], { stdio: 'ignore' });
    } else {
      execFileSync('pkill', ['-f', 'Deezer'], { stdio: 'ignore' });
    }
  } catch {}
}

function parseTimeText(str) {
  if (!str || !str.includes(':')) return null;
  const parts = str.split(':').map((n) => parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n))) return null;
  return parts.length === 2 ? parts[0] * 60 + parts[1] : null;
}

export function extractNowPlaying(status) {
  const track = status?.track || {};
  const player = status?.player || {};
  const live = status?.live || {};

  const title = live.title || track.title || track.SNG_TITLE || 'No track playing';
  const artist =
    live.artist ||
    (typeof track.artist === 'string' ? track.artist : track.artist?.name) ||
    track.ART_NAME ||
    '';
  const album =
    (typeof track.album === 'string' ? track.album : track.album?.title) ||
    track.ALB_TITLE ||
    '';

  const playing =
    typeof live.playing === 'boolean'
      ? live.playing
      : player.state === 'playing';

  const elapsed =
    typeof live.elapsed === 'number'
      ? live.elapsed
      : parseTimeText(live.elapsedText);
  const duration =
    typeof live.duration === 'number' && live.duration > 0
      ? live.duration
      : (typeof track.duration === 'number' ? track.duration : parseTimeText(live.durationText));

  return {
    connected: Boolean(status?.connected),
    title,
    artist,
    album,
    playing,
    elapsed,
    duration,
    shuffle: Boolean(player.shuffle),
    repeatMode: Number(player.repeatMode) || 0
  };
}
