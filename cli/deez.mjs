#!/usr/bin/env node
import http from 'node:http';
import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';
import jpeg from 'jpeg-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ASSETS_DIR = path.resolve(__dirname, '..', 'assets');
const DEFAULT_LOGO_PNG = path.join(ASSETS_DIR, 'deez_.png');
const DEFAULT_LOGO_JPG = path.join(ASSETS_DIR, 'deez_.jpg');

const BRIDGE_HOST = '127.0.0.1';
const BRIDGE_PORT = 47321;
const DEEZER_EXE = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'Programs',
  'deezer-desktop',
  'Deezer.exe'
);

let autoStartedBackground = false;

// ============================================================================
// Palette Moderne + Retro (24-bit TrueColor ANSI)
// ============================================================================
const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  border: '\x1b[38;2;74;110;96m',
  borderHi: '\x1b[38;2;92;204;156m',
  accent: '\x1b[38;2;50;255;154m',
  accentSoft: '\x1b[38;2;130;245;190m',
  cyan: '\x1b[38;2;78;220;255m',
  amber: '\x1b[38;2;255;194;66m',
  purple: '\x1b[38;2;168;56;255m',
  magenta: '\x1b[38;2;218;122;255m',
  red: '\x1b[38;2;255;98;108m',
  white: '\x1b[38;2;244;247;250m',
  muted: '\x1b[38;2;124;138;152m',
  darkMuted: '\x1b[38;2;74;84;94m',
  trackEmpty: '\x1b[38;2;46;58;64m',
  selBg: '\x1b[48;2;20;62;44m',
  selSidebarBg: '\x1b[48;2;24;48;62m',
  pillPlayBg: '\x1b[48;2;18;84;48m',
  pillPauseBg: '\x1b[48;2;86;62;16m',
  tabActiveBg: '\x1b[48;2;32;96;66m',
  home: '\x1b[H',
  clearToEnd: '\x1b[J',
  hideCursor: '\x1b[?25l',
  showCursor: '\x1b[?25h'
};

// ============================================================================
// Utilitaires texte & dessin de boites
// ============================================================================
function stripAnsi(str) {
  return String(str || '').replace(/\x1b\[[0-9;]*m/g, '');
}

function visibleLen(str) {
  return stripAnsi(str).length;
}

function sanitizeTerminalText(str) {
  // Supprimer les emojis/symboles double-largeur pour garder des bordures 100% droites
  return String(str || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u200D]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function truncate(str, max) {
  const s = sanitizeTerminalText(str);
  if (max <= 0) return '';
  if (s.length <= max) return s;
  return max > 1 ? s.slice(0, max - 1) + '~' : s.slice(0, max);
}

function padEndVisible(str, width) {
  return fitVisible(str, width);
}

// Tronque ET complete une chaine contenant des codes ANSI pour garantir EXACTEMENT `width` colonnes visibles
function fitVisible(str, width) {
  if (width <= 0) return '';
  const input = String(str || '');
  let out = '';
  let vis = 0;
  let i = 0;
  let hadAnsi = false;

  while (i < input.length) {
    if (input[i] === '\x1b' && input[i + 1] === '[') {
      const mIdx = input.indexOf('m', i + 2);
      if (mIdx !== -1) {
        out += input.slice(i, mIdx + 1);
        hadAnsi = true;
        i = mIdx + 1;
        continue;
      }
    }
    const cp = input.codePointAt(i);
    const charLen = cp > 0xffff ? 2 : 1;
    // Ignorer les emojis / symboles double-largeur qui decalent les bordures
    if ((cp >= 0x1f000 && cp <= 0x1faff) || (cp >= 0x2600 && cp <= 0x27bf) || cp === 0xfe0f || cp === 0x200d) {
      i += charLen;
      continue;
    }
    if (vis >= width) break;
    out += input.slice(i, i + charLen);
    vis++;
    i += charLen;
  }

  if (vis < width) {
    out += ' '.repeat(width - vis);
  }
  if (hadAnsi) {
    out += C.reset;
  }
  return out;
}

function makeBoxTop(width, title, borderColor) {
  const inner = Math.max(0, width - 2);
  if (!title) {
    return `${borderColor}╭${'─'.repeat(inner)}╮${C.reset}`;
  }
  const maxTitle = Math.max(0, inner - 2);
  const clipped = visibleLen(title) > maxTitle ? fitVisible(title, maxTitle) : title;
  const rem = Math.max(0, inner - 1 - visibleLen(clipped));
  return `${borderColor}╭─${C.reset}${clipped}${borderColor}${'─'.repeat(rem)}╮${C.reset}`;
}

function makeBoxSep(width, borderColor) {
  return `${borderColor}├${'─'.repeat(Math.max(0, width - 2))}┤${C.reset}`;
}

function makeBoxBottom(width, borderColor) {
  return `${borderColor}╰${'─'.repeat(Math.max(0, width - 2))}╯${C.reset}`;
}

function makeBoxLine(width, content, borderColor) {
  const inner = Math.max(0, width - 4);
  return `${borderColor}│${C.reset} ${fitVisible(content, inner)} ${borderColor}│${C.reset}`;
}

function fmtSec(sec) {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return '--:--';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function parseTimeText(str) {
  if (!str || !str.includes(':')) return null;
  const parts = str.split(':').map((n) => parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n))) return null;
  return parts.length === 2 ? parts[0] * 60 + parts[1] : null;
}

function buildProgressBar(elapsed, duration, width = 40) {
  if (width < 6) return '';
  if (typeof elapsed !== 'number' || typeof duration !== 'number' || duration <= 0) {
    return `${C.trackEmpty}${'─'.repeat(width)}${C.reset}`;
  }
  const ratio = Math.max(0, Math.min(1, elapsed / duration));
  const filled = Math.round(ratio * width);
  const left = '━'.repeat(Math.max(0, filled - 1));
  const head = filled > 0 ? '╸' : '';
  const right = '─'.repeat(Math.max(0, width - filled));
  return `${C.accent}${left}${C.amber}${head}${C.trackEmpty}${right}${C.reset}`;
}

function buildRetroEqualizer(playing, tick, bars = 12) {
  const glyphs = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];
  if (!playing) {
    return `${C.darkMuted}${'▁'.repeat(bars)}${C.reset}`;
  }
  let s = '';
  for (let i = 0; i < bars; i++) {
    const wave = Math.abs(Math.sin(tick * 0.75 + i * 0.9) * Math.cos(tick * 0.35 + i * 1.4));
    const idx = Math.min(glyphs.length - 1, Math.max(1, Math.floor(wave * glyphs.length)));
    const color = idx >= 6 ? C.amber : idx >= 4 ? C.accent : C.cyan;
    s += color + glyphs[idx];
  }
  return s + C.reset;
}

// ============================================================================
// Pont HTTP local + Auto-demarrage Deezer en arriere-plan
// ============================================================================
function spawnDeezerBackground() {
  if (!fs.existsSync(DEEZER_EXE)) return false;
  const child = spawn(DEEZER_EXE, ['--deezer-cli-hidden'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  });
  child.unref();
  autoStartedBackground = true;
  return true;
}

function bridgeRequest(method, urlPath, payload = null) {
  return new Promise((resolve, reject) => {
    const data = payload ? JSON.stringify(payload) : null;
    const req = http.request(
      {
        hostname: BRIDGE_HOST,
        port: BRIDGE_PORT,
        path: urlPath,
        method,
        timeout: 6500,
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

async function ensureBridgeReady(maxWaitMs = 12000) {
  try {
    const s = await bridgeRequest('GET', '/status');
    if (s && s.ok && s.connected) return true;
  } catch {}
  if (!autoStartedBackground) spawnDeezerBackground();
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      const s = await bridgeRequest('GET', '/status');
      if (s && s.ok && s.connected) return true;
    } catch {}
  }
  return false;
}

// ============================================================================
// API Publique Deezer (Pagination progressive sans limite fixe)
// ============================================================================
async function fetchDeezerPage(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return {
    items: Array.isArray(json.data) ? json.data : [],
    next: typeof json.next === 'string' ? json.next : null,
    total: typeof json.total === 'number' ? json.total : null
  };
}

async function searchDeezerPage(type, query, limit = 30) {
  const endpointMap = {
    track: 'search/track',
    album: 'search/album',
    artist: 'search/artist',
    playlist: 'search/playlist'
  };
  const ep = endpointMap[type] || 'search/track';
  const url = `https://api.deezer.com/${ep}?limit=${limit}&q=${encodeURIComponent(query)}`;
  return fetchDeezerPage(url);
}

async function searchDeezer(type, query) {
  const page = await searchDeezerPage(type, query, 25);
  return page.items;
}

async function fetchPublicCollectionPage(kind, id, limit = 40) {
  let url = '';
  if (kind === 'album') url = `https://api.deezer.com/album/${id}/tracks?limit=${limit}`;
  else if (kind === 'artist') url = `https://api.deezer.com/artist/${id}/top?limit=${limit}`;
  else if (kind === 'playlist') url = `https://api.deezer.com/playlist/${id}/tracks?limit=${limit}`;
  else return { items: [], next: null, total: 0 };
  return fetchDeezerPage(url);
}

async function fetchUserPublicPlaylists(userId) {
  if (!userId) return [];
  const all = [];
  let nextUrl = `https://api.deezer.com/user/${userId}/playlists?limit=50`;
  try {
    for (let guard = 0; guard < 10 && nextUrl; guard++) {
      const page = await fetchDeezerPage(nextUrl);
      all.push(...page.items);
      nextUrl = page.next;
    }
  } catch {}
  return all;
}

function extractNowPlaying(status) {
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

// ============================================================================
// Rendu pochette Haute Resolution (Sixel 144x144 / iTerm2 OSC 1337)
// ============================================================================
const COVER_COLS = 18;
const COVER_ROWS = 8;
const SIXEL_SIZE = 144; // 144x144 pixels reels (multiple de 6)
const coverGraphicCache = new Map();
const coverUrlByTrackKey = new Map();
const coverLoadingKeys = new Set();

function detectImageProtocol() {
  const tp = (process.env.TERM_PROGRAM || '').toLowerCase();
  if (tp === 'vscode' || tp === 'iterm.app' || tp === 'wezterm') return 'iterm2';
  return 'sixel';
}
const IMAGE_PROTOCOL = detectImageProtocol();

function makeBlankCoverLines() {
  const blank = ' '.repeat(COVER_COLS);
  return Array.from({ length: COVER_ROWS }, () => blank);
}

function makePlaceholderCover() {
  const w = COVER_COLS - 2;
  const center = (t) => {
    const l = Math.floor((w - t.length) / 2);
    return ' '.repeat(Math.max(0, l)) + t + ' '.repeat(Math.max(0, w - l - t.length));
  };
  return [
    `${C.borderHi}╭${'─'.repeat(w)}╮${C.reset}`,
    `${C.borderHi}│${' '.repeat(w)}│${C.reset}`,
    `${C.borderHi}│${C.accent}${center('DEEZ')}${C.borderHi}│${C.reset}`,
    `${C.borderHi}│${C.muted}${center('RETRO TUI')}${C.borderHi}│${C.reset}`,
    `${C.borderHi}│${' '.repeat(w)}│${C.reset}`,
    `${C.borderHi}│${C.darkMuted}${center('[ NO ART ]')}${C.borderHi}│${C.reset}`,
    `${C.borderHi}│${' '.repeat(w)}│${C.reset}`,
    `${C.borderHi}╰${'─'.repeat(w)}╯${C.reset}`
  ];
}

function encodeSixelFromRgba(data, srcW, srcH, targetW, targetH) {
  const levels = [0, 51, 102, 153, 204, 255];
  const paletteIdx = new Int16Array(targetW * targetH);
  const usedColors = new Map();
  let nextColorId = 0;

  for (let y = 0; y < targetH; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y + 0.5) * srcH / targetH));
    for (let x = 0; x < targetW; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x + 0.5) * srcW / targetW));
      const off = (sy * srcW + sx) * 4;
      const rIdx = Math.round(data[off] / 51);
      const gIdx = Math.round(data[off + 1] / 51);
      const bIdx = Math.round(data[off + 2] / 51);
      const cubeIdx = rIdx * 36 + gIdx * 6 + bIdx;
      let cid = usedColors.get(cubeIdx);
      if (cid === undefined) {
        cid = nextColorId++;
        usedColors.set(cubeIdx, cid);
      }
      paletteIdx[y * targetW + x] = cid;
    }
  }

  let out = '\x1bP0;1;0q"1;1;' + targetW + ';' + targetH;
  for (const [cubeIdx, cid] of usedColors.entries()) {
    const r = Math.round((levels[Math.floor(cubeIdx / 36)] * 100) / 255);
    const g = Math.round((levels[Math.floor((cubeIdx % 36) / 6)] * 100) / 255);
    const b = Math.round((levels[cubeIdx % 6] * 100) / 255);
    out += `#${cid};2;${r};${g};${b}`;
  }

  for (let bandY = 0; bandY < targetH; bandY += 6) {
    const bandColors = new Set();
    for (let dy = 0; dy < 6 && bandY + dy < targetH; dy++) {
      const rowOff = (bandY + dy) * targetW;
      for (let x = 0; x < targetW; x++) bandColors.add(paletteIdx[rowOff + x]);
    }
    let firstInBand = true;
    for (const cid of bandColors) {
      if (!firstInBand) out += '$';
      firstInBand = false;
      out += `#${cid}`;
      let runChar = '';
      let runLen = 0;
      const flush = () => {
        if (runLen === 0) return;
        out += runLen >= 4 ? `!${runLen}${runChar}` : runChar.repeat(runLen);
        runLen = 0;
      };
      for (let x = 0; x < targetW; x++) {
        let bits = 0;
        for (let dy = 0; dy < 6 && bandY + dy < targetH; dy++) {
          if (paletteIdx[(bandY + dy) * targetW + x] === cid) bits |= (1 << dy);
        }
        const ch = String.fromCharCode(63 + bits);
        if (ch === runChar) runLen++;
        else { flush(); runChar = ch; runLen = 1; }
      }
      flush();
    }
    if (bandY + 6 < targetH) out += '-';
  }

  out += '\x1b\\';
  return out;
}

async function fetchCoverGraphic(rawUrl) {
  const hdUrl = rawUrl.replace(/\/\d+x\d+-/, '/250x250-');
  if (coverGraphicCache.has(hdUrl)) return coverGraphicCache.get(hdUrl);

  const res = await fetch(hdUrl);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());

  let seq = '';
  if (IMAGE_PROTOCOL === 'iterm2') {
    const b64 = buf.toString('base64');
    seq = `\x1b]1337;File=inline=1;size=${buf.length};width=${COVER_COLS};height=${COVER_ROWS};preserveAspectRatio=1:${b64}\x07`;
  } else {
    const decoded = jpeg.decode(buf, { useTArray: true });
    seq = encodeSixelFromRgba(decoded.data, decoded.width, decoded.height, SIXEL_SIZE, SIXEL_SIZE);
  }
  coverGraphicCache.set(hdUrl, seq);
  return seq;
}

let defaultLogoGraphic = null;
function getDefaultLogoGraphic() {
  if (defaultLogoGraphic !== null) return defaultLogoGraphic;
  try {
    if (IMAGE_PROTOCOL === 'iterm2' && fs.existsSync(DEFAULT_LOGO_PNG)) {
      const buf = fs.readFileSync(DEFAULT_LOGO_PNG);
      defaultLogoGraphic = `\x1b]1337;File=inline=1;size=${buf.length};width=${COVER_COLS};height=${COVER_ROWS};preserveAspectRatio=1:${buf.toString('base64')}\x07`;
      return defaultLogoGraphic;
    }
    if (fs.existsSync(DEFAULT_LOGO_JPG)) {
      const buf = fs.readFileSync(DEFAULT_LOGO_JPG);
      const decoded = jpeg.decode(buf, { useTArray: true });
      defaultLogoGraphic = encodeSixelFromRgba(decoded.data, decoded.width, decoded.height, SIXEL_SIZE, SIXEL_SIZE);
      return defaultLogoGraphic;
    }
  } catch {}
  defaultLogoGraphic = '';
  return defaultLogoGraphic;
}

function getCoverGraphicForNowPlaying(status, np, onLoaded) {
  if (!np || !np.title || np.title === 'No track playing') return getDefaultLogoGraphic() || null;

  const key = `${np.title.toLowerCase().trim()}|${(np.artist || '').toLowerCase().trim()}`;
  let url = coverUrlByTrackKey.get(key) || null;

  if (!url && status?.track?.coverUrl) {
    const ipcTitle = (status.track.title || '').toLowerCase().trim();
    if (!ipcTitle || ipcTitle === np.title.toLowerCase().trim()) {
      url = status.track.coverUrl;
      coverUrlByTrackKey.set(key, url);
    }
  }

  if (url) {
    const hdUrl = url.replace(/\/\d+x\d+-/, '/250x250-');
    if (coverGraphicCache.has(hdUrl)) return coverGraphicCache.get(hdUrl);
    if (!coverLoadingKeys.has(key)) {
      coverLoadingKeys.add(key);
      fetchCoverGraphic(url)
        .then(() => { coverLoadingKeys.delete(key); onLoaded(); })
        .catch(() => { coverLoadingKeys.delete(key); });
    }
    return getDefaultLogoGraphic() || null;
  }

  if (!coverLoadingKeys.has(key)) {
    coverLoadingKeys.add(key);
    searchDeezer('track', `${np.title} ${np.artist || ''}`)
      .then((results) => {
        const foundUrl = results?.[0]?.album?.cover_medium || results?.[0]?.album?.cover;
        if (foundUrl) {
          coverUrlByTrackKey.set(key, foundUrl);
          return fetchCoverGraphic(foundUrl);
        }
      })
      .then(() => { coverLoadingKeys.delete(key); onLoaded(); })
      .catch(() => { coverLoadingKeys.delete(key); });
  }
  return getDefaultLogoGraphic() || null;
}

// ============================================================================
// Mode commandes directes (one-shot)
// ============================================================================
async function runOneShot(args) {
  const cmd = args[0].toLowerCase();
  try {
    if (cmd !== 'search' && cmd !== 'help' && cmd !== '--help' && cmd !== '-h') {
      const ready = await ensureBridgeReady(12000);
      if (!ready) {
        console.error('Unable to start or reach Deezer in the background (127.0.0.1:47321).');
        process.exit(1);
      }
    }

    if (cmd === 'status') {
      const status = await bridgeRequest('GET', '/status');
      const np = extractNowPlaying(status);
      const stateTag = np.playing ? '[PLAYING]' : '[PAUSED]';
      console.log(`${stateTag} ${np.title}${np.artist ? ' - ' + np.artist : ''}`);
      console.log(`${fmtSec(np.elapsed)} ${buildProgressBar(np.elapsed, np.duration, 28)} ${fmtSec(np.duration)}`);
      return;
    }

    const controlMap = {
      toggle: 'play-pause', play: 'play', pause: 'pause',
      next: 'next', prev: 'prev', 'vol-up': 'vol-up',
      'vol-down': 'vol-down', shuffle: 'shuffle', repeat: 'repeat'
    };

    if (controlMap[cmd]) {
      const res = await bridgeRequest('POST', '/control', { action: controlMap[cmd] });
      console.log(res.ok ? `OK (${controlMap[cmd]})` : `Error: ${res.error || 'unknown'}`);
      return;
    }

    if (cmd === 'flow') {
      const res = await bridgeRequest('POST', '/flow', {});
      console.log(res.ok ? `Flow started (${res.method})` : `Error: ${res.error || 'unknown'}`);
      return;
    }

    if (cmd === 'playlists') {
      const res = await bridgeRequest('GET', '/playlists');
      (res.playlists || []).forEach((pl, i) => {
        const label = pl.id === 'loved' ? 'Favorites' : pl.title;
        console.log(`${String(i + 1).padStart(2, ' ')}. [${pl.id}] ${label}`);
      });
      return;
    }

    if (cmd === 'play-id') {
      const id = args[1];
      if (!id) { console.error('Usage: deez play-id <trackId>'); process.exit(1); }
      const res = await bridgeRequest('POST', '/play-track', { trackId: id });
      console.log(res.ok ? `Playing #${id} (${res.method})` : `Error: ${res.error || 'unknown'}`);
      return;
    }

    if (cmd === 'search') {
      const q = args.slice(1).join(' ').trim();
      if (!q) { console.error('Usage: deez search "<query>"'); process.exit(1); }
      const tracks = await searchDeezer('track', q);
      if (tracks.length === 0) { console.log('No results.'); return; }
      tracks.forEach((t, idx) => {
        console.log(`${String(idx + 1).padStart(2, ' ')}. [${t.id}] ${t.title} - ${t.artist?.name || '?'} (${fmtSec(t.duration)})`);
      });
      return;
    }

    console.log('Commands: (none = TUI) | status | toggle | play | pause | next | prev | flow | playlists | search "<q>" | play-id <id>');
  } catch (err) {
    console.error('Error:', err.message);
    process.exit(1);
  }
}

// ============================================================================
// Mode TUI Plein Ecran Adaptatif (Moderne + Retro, 2 Colonnes, Playlists & Recherche)
// ============================================================================
async function runTui() {
  if (!process.stdin.isTTY) {
    console.error('Interactive TTY required. Try: deez status');
    process.exit(1);
  }

  let latestStatus = null;
  let bridgeOnline = false;
  let eqTick = 0;

  let focusArea = 'main';      // 'sidebar' | 'main'
  let activeView = 'search';   // 'search' | 'playlists'
  let inputMode = 'normal';    // 'normal' | 'search'

  const SEARCH_TYPES = [
    { id: 'track', label: 'TRACKS' },
    { id: 'album', label: 'ALBUMS' },
    { id: 'artist', label: 'ARTISTS' },
    { id: 'playlist', label: 'PLAYLISTS' }
  ];
  let searchTypeIdx = 0;
  let searchQuery = '';
  let mainItems = [];
  let mainKind = 'track';
  let mainTitle = 'SEARCH';
  let mainSelected = 0;
  let mainScroll = 0;
  let mainNextUrl = null;
  let mainBridgeMoreId = null; // ID de playlist/loved pour scroll progressif via le pont local
  let mainSeenKeys = new Set();
  let mainTotalCount = null;
  let mainLoadingMore = false;

  let userPlaylists = [];
  let playlistsLoaded = false;
  let sidebarSelected = 0;
  let sidebarScroll = 0;

  let feedback = 'Ready. [/] Search  [Tab] Filter  [2] Playlists  [f] Flow';

  async function loadUserPlaylists() {
    try {
      const res = await bridgeRequest('GET', '/playlists');
      if (res && res.ok) {
        const merged = [];
        const seen = new Set();
        for (const p of (res.playlists || [])) {
          if (!seen.has(String(p.id))) {
            seen.add(String(p.id));
            const cleanTitle = p.id === 'loved'
              ? 'Favorites'
              : (String(p.title || '').replace(/par\s+.+$/i, '').trim() || p.title);
            merged.push({ ...p, title: cleanTitle });
          }
        }
        if (res.userId) {
          const pub = await fetchUserPublicPlaylists(res.userId);
          for (const p of pub) {
            if (!seen.has(String(p.id))) {
              seen.add(String(p.id));
              merged.push({ id: String(p.id), title: p.title, nbTracks: p.nb_tracks, type: 'playlist' });
            }
          }
        }
        if (merged.length > 0) {
          userPlaylists = merged;
          playlistsLoaded = true;
        }
      }
    } catch {}
  }

  function render() {
    const cols = Math.max(44, process.stdout.columns || 110);
    const rows = Math.max(16, process.stdout.rows || 32);
    const useSidebar = cols >= 96 && rows >= 20;
    const compactNowPlaying = rows < 24 || cols < 76;
    const sidebarW = useSidebar ? Math.max(24, Math.min(36, Math.floor(cols * 0.22))) : 0;
    const mainW = useSidebar ? (cols - sidebarW - 1) : cols;
    const mainInner = Math.max(10, mainW - 4);
    const sideInner = useSidebar ? Math.max(10, sidebarW - 4) : 0;

    const np = (bridgeOnline && latestStatus) ? extractNowPlaying(latestStatus) : null;
    const showCover = !compactNowPlaying && mainInner >= COVER_COLS + 30;
    const coverGraphic = showCover ? getCoverGraphicForNowPlaying(latestStatus, np, () => render()) : null;
    const coverLines = coverGraphic ? makeBlankCoverLines() : makePlaceholderCover();

    // ------------------------------------------------------------------
    // 1. Barre superieure plein ecran (3 lignes strictes)
    // ------------------------------------------------------------------
    const statusPill = bridgeOnline
      ? `${C.pillPlayBg}${C.accent}${C.bold} ONLINE ${C.reset}`
      : `${C.pillPauseBg}${C.red}${C.bold} CONNECTING ${C.reset}`;
    const viewTabs = [
      activeView === 'search' ? `${C.tabActiveBg}${C.white}${C.bold} 1:SEARCH ${C.reset}` : `${C.muted} 1:SEARCH ${C.reset}`,
      activeView === 'playlists' ? `${C.tabActiveBg}${C.white}${C.bold} 2:PLAYLISTS ${C.reset}` : `${C.muted} 2:PLAYLISTS ${C.reset}`
    ].join(' ');
    const brand = `${C.purple}${C.bold}deez_${C.reset}  ${statusPill}${cols >= 68 ? '   ' + viewTabs : ''}`;
    const clock = cols >= 58 ? `${C.muted}${new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })}${C.reset}` : '';
    const headerInner = cols - 4;
    const topGap = Math.max(1, headerInner - visibleLen(brand) - visibleLen(clock));
    const headerContent = clock ? (brand + ' '.repeat(topGap) + clock) : brand;

    const screen = [];
    screen.push(makeBoxTop(cols, '', C.borderHi));
    screen.push(makeBoxLine(cols, headerContent, C.borderHi));
    screen.push(makeBoxBottom(cols, C.borderHi));

    // Hauteur exacte du corps : rows - 3 (header) - 4 (footer ferme sur 4 cotes)
    const bodyHeight = Math.max(9, rows - 7);

    // ------------------------------------------------------------------
    // 2. Panneau Gauche : Sidebar Playlists (hauteur exacte = bodyHeight)
    // ------------------------------------------------------------------
    const leftLines = [];
    if (useSidebar) {
      const sbBorder = focusArea === 'sidebar' ? C.accent : C.border;
      const sbTitle = focusArea === 'sidebar'
        ? `${C.accent}${C.bold} MY PLAYLISTS ${C.reset}`
        : `${C.white}${C.bold} MY PLAYLISTS ${C.reset}`;
      leftLines.push(makeBoxTop(sidebarW, sbTitle, sbBorder));

      const maxPlRows = Math.max(1, bodyHeight - 4);
      if (sidebarSelected < sidebarScroll) sidebarScroll = sidebarSelected;
      if (sidebarSelected >= sidebarScroll + maxPlRows) sidebarScroll = sidebarSelected - maxPlRows + 1;

      for (let i = 0; i < maxPlRows; i++) {
        if (userPlaylists.length === 0) {
          leftLines.push(makeBoxLine(sidebarW, i === 0 ? `${C.muted}Loading...${C.reset}` : '', sbBorder));
          continue;
        }
        const idx = sidebarScroll + i;
        const pl = userPlaylists[idx];
        if (!pl) {
          leftLines.push(makeBoxLine(sidebarW, '', sbBorder));
          continue;
        }
        const isSel = idx === sidebarSelected;
        const prefix = pl.id === 'loved' ? '* ' : '> ';
        const txt = truncate(prefix + pl.title, sideInner);
        if (isSel && focusArea === 'sidebar') {
          leftLines.push(makeBoxLine(sidebarW, `${C.selBg}${C.accent}${C.bold}${txt.padEnd(sideInner, ' ')}${C.reset}`, sbBorder));
        } else if (isSel) {
          leftLines.push(makeBoxLine(sidebarW, `${C.selSidebarBg}${C.cyan}${txt.padEnd(sideInner, ' ')}${C.reset}`, sbBorder));
        } else {
          leftLines.push(makeBoxLine(sidebarW, `${C.white}${txt}${C.reset}`, sbBorder));
        }
      }

      leftLines.push(makeBoxSep(sidebarW, sbBorder));
      leftLines.push(makeBoxLine(sidebarW, `${C.muted}${truncate('[h/l] Focus  [p] Refresh', sideInner)}${C.reset}`, sbBorder));
      leftLines.push(makeBoxBottom(sidebarW, sbBorder));
    }

    // ------------------------------------------------------------------
    // 3. Panneau Droit : Now Playing + Liste/Recherche (hauteur exacte = bodyHeight)
    // ------------------------------------------------------------------
    const rightLines = [];
    const mainBorder = focusArea === 'main' ? C.borderHi : C.border;

    // 3A. Boite Now Playing (10 lignes normal, ou 5 lignes compact)
    const npTitleTag = `${C.accent}${C.bold} NOW PLAYING ${C.reset}`;
    rightLines.push(makeBoxTop(mainW, npTitleTag, C.borderHi));

    const npRows = showCover ? COVER_ROWS : 3;
    const infoW = showCover ? Math.max(20, mainInner - COVER_COLS - 3) : mainInner;
    const infoLines = [];

    if (bridgeOnline && latestStatus && np) {
      const badge = np.playing
        ? `${C.pillPlayBg}${C.accent}${C.bold} PLAYING ${C.reset}`
        : `${C.pillPauseBg}${C.amber}${C.bold} PAUSED  ${C.reset}`;
      const eq = buildRetroEqualizer(np.playing, eqTick, Math.min(14, Math.max(6, Math.floor(infoW * 0.18))));
      const repeatLabel = np.repeatMode === 2 ? 'ONE' : np.repeatMode === 1 ? 'ALL' : 'OFF';
      const pills = infoW >= 42
        ? `${C.muted}SHUF ${np.shuffle ? C.accent + 'ON' : C.muted + 'OFF'}  ${C.muted}REP ${np.repeatMode > 0 ? C.accent + repeatLabel : C.muted + repeatLabel}${C.reset}`
        : '';

      const row0Left = `${badge}  ${eq}`;
      const row0Gap = Math.max(1, infoW - visibleLen(row0Left) - visibleLen(pills));
      const row0 = pills ? (row0Left + ' '.repeat(row0Gap) + pills) : row0Left;
      const titleLine = `${C.white}${C.bold}${truncate(np.title, infoW)}${C.reset}`;
      const artistLine = `${C.cyan}${truncate(np.artist || 'Unknown Artist', Math.floor(infoW * 0.52))}${C.reset}${np.album && infoW >= 44 ? C.muted + '  //  ' + truncate(np.album, Math.floor(infoW * 0.36)) + C.reset : ''}`;
      const barW = Math.max(10, infoW - 15);
      const progLine = `${C.white}${fmtSec(np.elapsed)}${C.reset}  ${buildProgressBar(np.elapsed, np.duration, barW)}  ${C.muted}${fmtSec(np.duration)}${C.reset}`;

      if (showCover) {
        infoLines.push(row0, '', titleLine, artistLine, '', progLine, '', `${C.darkMuted}${truncate('AUDIO: FLAC/HI-FI (Deezer Engine)  |  127.0.0.1:47321', infoW)}${C.reset}`);
      } else {
        infoLines.push(row0, `${titleLine}  ${C.muted}- ${C.cyan}${truncate(np.artist || '', 24)}${C.reset}`, progLine);
      }
    } else {
      infoLines.push(`${C.red}${C.bold}STARTING DEEZER IN BACKGROUND...${C.reset}`);
      infoLines.push(`${C.muted}Connecting to local bridge 127.0.0.1:47321${C.reset}`);
      infoLines.push(`${C.darkMuted}Please wait 2 to 3 seconds...${C.reset}`);
    }

    for (let i = 0; i < npRows; i++) {
      const content = showCover
        ? `${coverLines[i]}   ${fitVisible(infoLines[i] || '', infoW)}`
        : (infoLines[i] || '');
      rightLines.push(makeBoxLine(mainW, content, C.borderHi));
    }
    rightLines.push(makeBoxBottom(mainW, C.borderHi));

    // 3B. Boite Contenu Principal (remplit exactement le reste de bodyHeight)
    const listBoxHeight = Math.max(6, bodyHeight - rightLines.length);
    const filterTabs = SEARCH_TYPES.map((t, i) =>
      i === searchTypeIdx
        ? `${C.tabActiveBg}${C.accent}${C.bold} ${t.label} ${C.reset}`
        : `${C.muted} ${t.label} ${C.reset}`
    ).join(' ');

    const boxTitle = activeView === 'search'
      ? `${C.white}${C.bold} ${truncate(mainTitle, Math.max(10, mainInner - 42))} ${C.reset} ${filterTabs}`
      : `${C.amber}${C.bold} ${truncate(mainTitle, mainInner - 4)} ${C.reset}`;
    rightLines.push(makeBoxTop(mainW, boxTitle, mainBorder));

    // Ligne barre de recherche / compteur
    if (inputMode === 'search') {
      const prompt = `${C.accent}${C.bold}SEARCH > ${C.white}${truncate(searchQuery, Math.max(8, mainInner - 28))}${C.accent}_${C.reset}  ${C.muted}(Enter | Esc)${C.reset}`;
      rightLines.push(makeBoxLine(mainW, prompt, mainBorder));
    } else {
      const totalSuffix = mainTotalCount ? `/${mainTotalCount}` : `/${mainItems.length}${(mainNextUrl || mainBridgeMoreId) ? '+' : ''}`;
      const countInfo = mainItems.length > 0
        ? `${mainSelected + 1}${totalSuffix}${mainLoadingMore ? ' (loading...)' : ''}`
        : '0';
      const infoBar = mainItems.length > 0
        ? `${C.muted}${searchQuery ? 'Query: ' + C.white + truncate(searchQuery, 20) + C.muted + ' | ' : ''}Items: ${C.accent}${countInfo}${C.muted}  [PgUp/PgDn]  [Tab] Filter  [/] Search${C.reset}`
        : `${C.muted}Press ${C.accent}/${C.muted} to search or ${C.accent}2${C.muted} for My Playlists${C.reset}`;
      rightLines.push(makeBoxLine(mainW, infoBar, mainBorder));
    }
    rightLines.push(makeBoxSep(mainW, mainBorder));

    // En-tete et colonnes strictement proportionnelles a mainInner
    const colNum = 3;
    const colDur = 6;
    const gaps = mainInner >= 84 ? 8 : 6;
    const avail = Math.max(20, mainInner - colNum - colDur - gaps);
    const colAlbum = mainInner >= 84 ? Math.floor(avail * 0.27) : 0;
    const colArtist = Math.max(10, Math.floor((avail - colAlbum) * 0.34));
    const colTitle = Math.max(10, avail - colAlbum - colArtist);

    const col2Label = mainKind === 'artist' ? 'FANS' : mainKind === 'playlist' ? 'CREATOR' : 'ARTIST';
    const col3Label = mainKind === 'track' ? 'ALBUM' : '';
    const col4Label = mainKind === 'track' ? 'TIME' : 'TRACKS';

    const hdr =
      `${C.muted}${'#'.padStart(colNum, ' ')}  ` +
      `${'TITLE'.padEnd(colTitle, ' ')}  ` +
      `${col2Label.padEnd(colArtist, ' ')}` +
      (colAlbum ? `  ${col3Label.padEnd(colAlbum, ' ')}` : '') +
      `  ${col4Label.padStart(colDur, ' ')}${C.reset}`;
    rightLines.push(makeBoxLine(mainW, hdr, mainBorder));

    const visibleListRows = Math.max(1, listBoxHeight - 5);
    if (mainSelected < mainScroll) mainScroll = mainSelected;
    if (mainSelected >= mainScroll + visibleListRows) mainScroll = mainSelected - visibleListRows + 1;

    for (let i = 0; i < visibleListRows; i++) {
      if (mainItems.length === 0) {
        const msg = i === 1
          ? `${C.muted}  Press ${C.accent}/${C.muted} to search — or press ${C.accent}f${C.muted} to start Flow.`
          : '';
        rightLines.push(makeBoxLine(mainW, msg, mainBorder));
        continue;
      }
      const idx = mainScroll + i;
      const item = mainItems[idx];
      if (!item) {
        rightLines.push(makeBoxLine(mainW, '', mainBorder));
        continue;
      }
      const isSel = idx === mainSelected && focusArea === 'main';
      const num = String(idx + 1).padStart(colNum, ' ');
      const tTitle = truncate(item.title || item.name || '?', colTitle).padEnd(colTitle, ' ');
      let tCol2 = '';
      let tCol3 = '';
      let tCol4 = '';

      if (mainKind === 'track') {
        tCol2 = truncate(item.artist?.name || '?', colArtist).padEnd(colArtist, ' ');
        tCol3 = colAlbum ? truncate(item.album?.title || '', colAlbum).padEnd(colAlbum, ' ') : '';
        const durStr = typeof item.duration === 'number' ? fmtSec(item.duration) : (item.durationText || '--:--');
        tCol4 = durStr.padStart(colDur, ' ');
      } else if (mainKind === 'album') {
        tCol2 = truncate(item.artist?.name || '?', colArtist).padEnd(colArtist, ' ');
        tCol3 = colAlbum ? ' '.repeat(colAlbum) : '';
        tCol4 = String(item.nb_tracks || '').padStart(colDur, ' ');
      } else if (mainKind === 'artist') {
        tCol2 = truncate(item.nb_fan ? `${item.nb_fan} fans` : '', colArtist).padEnd(colArtist, ' ');
        tCol3 = colAlbum ? ' '.repeat(colAlbum) : '';
        tCol4 = String(item.nb_album ? `${item.nb_album}a` : '').padStart(colDur, ' ');
      } else {
        tCol2 = truncate(item.user?.name || 'Deezer', colArtist).padEnd(colArtist, ' ');
        tCol3 = colAlbum ? ' '.repeat(colAlbum) : '';
        tCol4 = String(item.nb_tracks || item.nbTracks || '').padStart(colDur, ' ');
      }

      const midPart = colAlbum ? `  ${tCol3}` : '';
      if (isSel) {
        const line = `${C.selBg}${C.accent}${C.bold}${num}  ${C.white}${tTitle}  ${C.accentSoft}${tCol2}${C.muted}${midPart}  ${C.amber}${tCol4}${C.reset}`;
        rightLines.push(makeBoxLine(mainW, line, mainBorder));
      } else {
        const line = `${C.darkMuted}${num}  ${C.white}${tTitle}  ${C.cyan}${tCol2}${C.muted}${midPart}  ${C.muted}${tCol4}${C.reset}`;
        rightLines.push(makeBoxLine(mainW, line, mainBorder));
      }
    }
    rightLines.push(makeBoxBottom(mainW, mainBorder));

    // Fusionner gauche + droite sur exactement bodyHeight lignes
    for (let i = 0; i < bodyHeight; i++) {
      if (useSidebar) {
        const l = leftLines[i] || ' '.repeat(sidebarW);
        const r = rightLines[i] || ' '.repeat(mainW);
        screen.push(`${l} ${r}`);
      } else {
        screen.push(rightLines[i] || '');
      }
    }

    // ------------------------------------------------------------------
    // 4. Footer ferme sur 4 cotes (4 lignes strictes)
    // ------------------------------------------------------------------
    const keys = '[Spc] Play  [n/p] Next/Prev  [+/-] Vol  [s] Shuf  [r] Rep  [f] Flow  [/] Search  [Tab] Filter  [h/l] Focus  [w] App  [q] Quit';
    screen.push(makeBoxTop(cols, '', C.border));
    screen.push(makeBoxLine(cols, `${C.accent}> ${C.white}${truncate(feedback, cols - 6)}${C.reset}`, C.border));
    screen.push(makeBoxLine(cols, `${C.muted}${truncate(keys, cols - 4)}${C.reset}`, C.border));
    screen.push(makeBoxBottom(cols, C.border));

    const frameLines = screen.slice(0, rows).map((l) => l + '\x1b[K');
    let frame = C.home + frameLines.join('\n') + C.clearToEnd;

    if (coverGraphic && showCover) {
      const coverRow = 5;
      const coverCol = useSidebar ? (sidebarW + 4) : 3;
      frame += `\x1b[${coverRow};${coverCol}H${coverGraphic}\x1b[${rows};1H`;
    }

    process.stdout.write(frame);
  }

  async function poll() {
    eqTick++;
    try {
      latestStatus = await bridgeRequest('GET', '/status');
      bridgeOnline = Boolean(latestStatus && latestStatus.ok);
      if (bridgeOnline && !playlistsLoaded) {
        loadUserPlaylists().then(() => render());
      }
    } catch {
      bridgeOnline = false;
      if (!autoStartedBackground && spawnDeezerBackground()) {
        feedback = 'Starting Deezer automatically in the background...';
      }
    }
    render();
  }

  async function sendControl(action, label) {
    try {
      const res = await bridgeRequest('POST', '/control', { action });
      feedback = res.ok ? label : `Error: ${res.error || 'failed'}`;
    } catch {
      feedback = 'Deezer unreachable.';
    }
    await poll();
  }

  async function maybeLoadMoreItems() {
    if (mainLoadingMore) return;
    if (mainSelected < mainItems.length - 6) return;

    // 1. Pagination via API publique (recherche, playlists publiques, albums)
    if (mainNextUrl) {
      mainLoadingMore = true;
      render();
      try {
        const page = await fetchDeezerPage(mainNextUrl);
        if (page.items.length > 0) {
          mainItems.push(...page.items);
          mainNextUrl = page.next;
          feedback = `${mainItems.length}${mainTotalCount ? '/' + mainTotalCount : ''} items loaded`;
        } else {
          mainNextUrl = null;
        }
      } catch {
        mainNextUrl = null;
      } finally {
        mainLoadingMore = false;
        render();
      }
      return;
    }

    // 2. Pagination progressive via scroll Deezer Desktop (Favorites & playlists privees)
    if (mainBridgeMoreId) {
      if (mainTotalCount && mainItems.length >= mainTotalCount) {
        mainBridgeMoreId = null;
        return;
      }
      mainLoadingMore = true;
      render();
      try {
        const res = await bridgeRequest('GET', `/playlist-tracks?id=${encodeURIComponent(mainBridgeMoreId)}&more=1`);
        if (res && res.ok && Array.isArray(res.tracks)) {
          if (typeof res.total === 'number') mainTotalCount = res.total;
          let added = 0;
          for (const t of res.tracks) {
            const k = `${(t.title || '').toLowerCase().trim()}|${(t.artist?.name || '').toLowerCase().trim()}`;
            if (!mainSeenKeys.has(k)) {
              mainSeenKeys.add(k);
              mainItems.push(t);
              added++;
            }
          }
          if (added === 0 && !res.hasMore) {
            mainBridgeMoreId = null;
          } else {
            feedback = `Loaded ${mainItems.length}${mainTotalCount ? ' / ' + mainTotalCount : ''} tracks (scroll down for more)`;
          }
        } else {
          mainBridgeMoreId = null;
        }
      } catch {
        mainBridgeMoreId = null;
      } finally {
        mainLoadingMore = false;
        render();
      }
    }
  }

  async function runSearch(q) {
    const typeObj = SEARCH_TYPES[searchTypeIdx];
    activeView = 'search';
    focusArea = 'main';
    mainBridgeMoreId = null;
    mainSeenKeys = new Set();
    feedback = `Searching ${typeObj.label.toLowerCase()} for "${q}"...`;
    render();
    try {
      const page = await searchDeezerPage(typeObj.id, q, 30);
      mainKind = typeObj.id;
      mainItems = page.items;
      mainNextUrl = page.next;
      mainTotalCount = page.total;
      mainTitle = `SEARCH: ${q.toUpperCase()}`;
      mainSelected = 0;
      mainScroll = 0;
      feedback = page.items.length > 0
        ? `${page.items.length}${page.next ? '+' : ''} results (${typeObj.label}) - Up/Down + Enter`
        : `No results for "${q}"`;
    } catch (err) {
      feedback = `Search error: ${err.message}`;
    }
    render();
  }

  let activePlaylistId = null;

  async function openPlaylist(pl) {
    activeView = 'playlists';
    focusArea = 'main';
    activePlaylistId = pl.id;
    mainNextUrl = null;
    mainBridgeMoreId = null;
    mainSeenKeys = new Set();
    mainTotalCount = null;
    mainTitle = `PLAYLIST: ${(pl.title || '').toUpperCase()}`;
    feedback = `Loading tracks from "${pl.title}"...`;
    render();

    if (pl.id !== 'loved') {
      try {
        const page = await fetchPublicCollectionPage('playlist', pl.id, 40);
        if (page.items.length > 0) {
          mainKind = 'track';
          mainItems = page.items;
          mainNextUrl = page.next;
          mainTotalCount = page.total;
          mainSelected = 0;
          mainScroll = 0;
          feedback = `${page.items.length}${page.total ? ' / ' + page.total : (page.next ? '+' : '')} tracks in "${pl.title}" - Enter to play`;
          render();
          return;
        }
      } catch {}
    }

    try {
      const res = await bridgeRequest('GET', `/playlist-tracks?id=${encodeURIComponent(pl.id)}`);
      if (res && res.ok && Array.isArray(res.tracks) && res.tracks.length > 0) {
        mainKind = 'track';
        mainItems = [];
        for (const t of res.tracks) {
          const k = `${(t.title || '').toLowerCase().trim()}|${(t.artist?.name || '').toLowerCase().trim()}`;
          if (!mainSeenKeys.has(k)) {
            mainSeenKeys.add(k);
            mainItems.push(t);
          }
        }
        mainTotalCount = typeof res.total === 'number' ? res.total : null;
        mainBridgeMoreId = (res.hasMore || (mainTotalCount && mainItems.length < mainTotalCount)) ? pl.id : null;
        mainSelected = 0;
        mainScroll = 0;
        feedback = `Loaded ${mainItems.length}${mainTotalCount ? ' / ' + mainTotalCount : ''} tracks from "${pl.title}" - scroll down to load more`;
        render();
        return;
      }
    } catch {}

    feedback = `Could not load tracks for "${pl.title}" (press Shift+P to play directly).`;
    render();
  }

  async function activateMainSelection() {
    const item = mainItems[mainSelected];
    if (!item) return;

    if (mainKind === 'track') {
      if (item.album?.cover_medium || item.album?.cover) {
        const k = `${(item.title || '').toLowerCase().trim()}|${(item.artist?.name || '').toLowerCase().trim()}`;
        coverUrlByTrackKey.set(k, item.album.cover_medium || item.album.cover);
      }
      feedback = `Playing "${item.title}"...`;
      render();
      try {
        let res;
        if (item.id) {
          res = await bridgeRequest('POST', '/play-track', { trackId: item.id, title: item.title });
        } else {
          res = await bridgeRequest('POST', '/play-row', {
            playlistId: activePlaylistId,
            rowIndex: item.rowIndex,
            title: item.title
          });
          // Fallback si la ligne n'est plus dans le viewport virtualise de Deezer
          if (!res || !res.ok || res.method === 'row-not-found') {
            const matches = await searchDeezer('track', `${item.title} ${item.artist?.name || ''}`);
            if (matches && matches[0]?.id) {
              res = await bridgeRequest('POST', '/play-track', { trackId: matches[0].id, title: item.title });
            }
          }
        }
        feedback = res && res.ok ? `Now playing: ${item.title} - ${item.artist?.name || ''}` : `Error: ${res?.error || 'failed'}`;
      } catch {
        feedback = 'Deezer unreachable.';
      }
      setTimeout(poll, 1100);
      return;
    }

    feedback = `Loading tracks from "${item.title || item.name}"...`;
    render();
    try {
      const page = await fetchPublicCollectionPage(mainKind, item.id, 40);
      if (page.items.length > 0) {
        mainTitle = `${mainKind.toUpperCase()}: ${(item.title || item.name || '').toUpperCase()}`;
        mainKind = 'track';
        mainItems = page.items;
        mainNextUrl = page.next;
        mainTotalCount = page.total;
        mainSelected = 0;
        mainScroll = 0;
        feedback = `${page.items.length}${page.next ? '+' : ''} tracks loaded - Enter to play`;
      } else {
        feedback = 'No public tracks found.';
      }
    } catch (err) {
      feedback = `Load error: ${err.message}`;
    }
    render();
  }

  // Arret complet de Deezer a la fermeture du terminal
  let isShuttingDown = false;
  const shutdownDeezerSync = () => {
    try { execFileSync('taskkill.exe', ['/IM', 'Deezer.exe', '/F'], { stdio: 'ignore' }); } catch {}
  };

  const cleanup = async () => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    clearInterval(timer);
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
    process.stdout.write(C.showCursor + C.reset + '\n');
    try { await bridgeRequest('POST', '/quit', {}); } catch {}
    shutdownDeezerSync();
    process.exit(0);
  };

  readline.emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdout.write('\x1b]0;deez_\x07\x1b[2J' + C.home + C.hideCursor);

  process.on('SIGINT', () => { cleanup(); });
  process.on('SIGTERM', () => { cleanup(); });
  process.on('SIGHUP', () => { shutdownDeezerSync(); process.exit(0); });
  process.on('SIGBREAK', () => { shutdownDeezerSync(); process.exit(0); });
  process.on('exit', () => { if (!isShuttingDown) shutdownDeezerSync(); });
  process.stdout.on('resize', () => {
    process.stdout.write('\x1b[2J' + C.home);
    render();
  });

  process.stdin.on('keypress', async (str, key) => {
    if (key && key.ctrl && key.name === 'c') { cleanup(); return; }

    if (inputMode === 'search') {
      if (key && key.name === 'escape') {
        inputMode = 'normal';
        feedback = 'Search cancelled.';
        render();
        return;
      }
      if (key && key.name === 'tab') {
        searchTypeIdx = (searchTypeIdx + 1) % SEARCH_TYPES.length;
        render();
        return;
      }
      if (key && key.name === 'return') {
        const q = searchQuery.trim();
        inputMode = 'normal';
        if (q) await runSearch(q);
        else render();
        return;
      }
      if (key && key.name === 'backspace') {
        searchQuery = searchQuery.slice(0, -1);
        render();
        return;
      }
      if (str && str.length === 1 && !key?.ctrl && !key?.meta) {
        searchQuery += str;
        render();
      }
      return;
    }

    if (str === 'q') { cleanup(); return; }
    if (str === '/') {
      inputMode = 'search';
      searchQuery = '';
      feedback = 'Type your query (Tab to switch Tracks/Albums/Artists/Playlists)...';
      render();
      return;
    }
    if (key && key.name === 'tab') {
      if (activeView === 'search') {
        searchTypeIdx = (searchTypeIdx + 1) % SEARCH_TYPES.length;
        if (searchQuery.trim()) await runSearch(searchQuery.trim());
        else { feedback = `Search filter: ${SEARCH_TYPES[searchTypeIdx].label}`; render(); }
      } else {
        focusArea = focusArea === 'sidebar' ? 'main' : 'sidebar';
        render();
      }
      return;
    }
    if (str === '1') { activeView = 'search'; focusArea = 'main'; render(); return; }
    if (str === '2') {
      activeView = 'playlists';
      focusArea = (process.stdout.columns || 110) >= 96 ? 'sidebar' : 'main';
      if (!playlistsLoaded) await loadUserPlaylists();
      if ((process.stdout.columns || 110) < 96) {
        mainKind = 'playlist';
        mainTitle = 'MY PLAYLISTS';
        mainItems = userPlaylists;
        mainSelected = 0;
        mainScroll = 0;
      }
      render();
      return;
    }
    if (str === 'h') {
      if ((process.stdout.columns || 110) >= 96) { focusArea = 'sidebar'; render(); }
      return;
    }
    if (str === 'l') { focusArea = 'main'; render(); return; }
    if (str === ' ') { await sendControl('play-pause', 'Play / Pause'); return; }
    if (str === 'n' || (key && key.name === 'right')) { await sendControl('next', 'Next track'); return; }
    if (str === 'p' || (key && key.name === 'left')) {
      if (focusArea === 'sidebar' && str === 'p') {
        await loadUserPlaylists();
        feedback = `${userPlaylists.length} playlists refreshed.`;
        render();
      } else {
        await sendControl('prev', 'Previous track');
      }
      return;
    }
    if (str === '+' || str === '=') { await sendControl('vol-up', 'Volume +'); return; }
    if (str === '-') { await sendControl('vol-down', 'Volume -'); return; }
    if (str === 's') { await sendControl('shuffle', 'Shuffle toggled'); return; }
    if (str === 'r') { await sendControl('repeat', 'Repeat mode cycled'); return; }
    if (str === 'w') {
      try {
        const res = await bridgeRequest('POST', '/toggle-window', {});
        feedback = res.ok ? (res.visible ? 'Deezer window shown.' : 'Deezer window hidden.') : 'Error.';
      } catch { feedback = 'Deezer unreachable.'; }
      render();
      return;
    }
    if (str === 'f') {
      try {
        const res = await bridgeRequest('POST', '/flow', {});
        feedback = res.ok ? 'Flow started.' : 'Failed to start Flow.';
      } catch { feedback = 'Deezer unreachable.'; }
      setTimeout(poll, 700);
      return;
    }
    if (str === 'P' && userPlaylists[sidebarSelected]) {
      const pl = userPlaylists[sidebarSelected];
      try {
        await bridgeRequest('POST', '/play-playlist', { playlistId: pl.id });
        feedback = `Playing full playlist "${pl.title}".`;
      } catch { feedback = 'Failed to start playlist.'; }
      setTimeout(poll, 900);
      return;
    }

    if (key && key.name === 'up') {
      if (focusArea === 'sidebar' && userPlaylists.length > 0) {
        sidebarSelected = Math.max(0, sidebarSelected - 1);
      } else if (mainItems.length > 0) {
        mainSelected = Math.max(0, mainSelected - 1);
      }
      render();
      return;
    }
    if (key && key.name === 'down') {
      if (focusArea === 'sidebar' && userPlaylists.length > 0) {
        sidebarSelected = Math.min(userPlaylists.length - 1, sidebarSelected + 1);
      } else if (mainItems.length > 0) {
        mainSelected = Math.min(mainItems.length - 1, mainSelected + 1);
        maybeLoadMoreItems();
      }
      render();
      return;
    }
    if (key && key.name === 'pageup') {
      if (focusArea === 'sidebar' && userPlaylists.length > 0) {
        sidebarSelected = Math.max(0, sidebarSelected - 10);
      } else if (mainItems.length > 0) {
        mainSelected = Math.max(0, mainSelected - 10);
      }
      render();
      return;
    }
    if (key && key.name === 'pagedown') {
      if (focusArea === 'sidebar' && userPlaylists.length > 0) {
        sidebarSelected = Math.min(userPlaylists.length - 1, sidebarSelected + 10);
      } else if (mainItems.length > 0) {
        mainSelected = Math.min(mainItems.length - 1, mainSelected + 10);
        maybeLoadMoreItems();
      }
      render();
      return;
    }
    if (key && key.name === 'return') {
      if (focusArea === 'sidebar' && userPlaylists[sidebarSelected]) {
        await openPlaylist(userPlaylists[sidebarSelected]);
      } else if (mainItems.length > 0) {
        await activateMainSelection();
      }
    }
  });

  await poll();
  const timer = setInterval(poll, 750);
}

const args = process.argv.slice(2);
if (args.length > 0) {
  runOneShot(args);
} else {
  runTui();
}
