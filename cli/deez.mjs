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
  border: '\x1b[38;2;54;82;72m',
  borderHi: '\x1b[38;2;72;156;122m',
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
  const len = visibleLen(str);
  if (len >= width) return str;
  return str + ' '.repeat(width - len);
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
    req.on('timeout', () => { req.destroy(new Error('Timeout pont Deezer')); });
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

  const title = live.title || track.title || track.SNG_TITLE || 'Aucun titre en cours';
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
  if (!np || !np.title || np.title === 'Aucun titre en cours') return getDefaultLogoGraphic() || null;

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
        console.error('Impossible de demarrer ou joindre Deezer en arriere-plan (127.0.0.1:47321).');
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
      console.log(res.ok ? `OK (${controlMap[cmd]})` : `Erreur: ${res.error || 'inconnue'}`);
      return;
    }

    if (cmd === 'flow') {
      const res = await bridgeRequest('POST', '/flow', {});
      console.log(res.ok ? `Flow lance (${res.method})` : `Erreur: ${res.error || 'inconnue'}`);
      return;
    }

    if (cmd === 'playlists') {
      const res = await bridgeRequest('GET', '/playlists');
      (res.playlists || []).forEach((pl, i) => {
        console.log(`${String(i + 1).padStart(2, ' ')}. [${pl.id}] ${pl.title}`);
      });
      return;
    }

    if (cmd === 'play-id') {
      const id = args[1];
      if (!id) { console.error('Usage: node cli/deezer-cli.mjs play-id <trackId>'); process.exit(1); }
      const res = await bridgeRequest('POST', '/play-track', { trackId: id });
      console.log(res.ok ? `Lecture lancee pour #${id} (${res.method})` : `Erreur: ${res.error || 'inconnue'}`);
      return;
    }

    if (cmd === 'search') {
      const q = args.slice(1).join(' ').trim();
      if (!q) { console.error('Usage: node cli/deezer-cli.mjs search "<requete>"'); process.exit(1); }
      const tracks = await searchDeezer('track', q);
      if (tracks.length === 0) { console.log('Aucun resultat.'); return; }
      tracks.forEach((t, idx) => {
        console.log(`${String(idx + 1).padStart(2, ' ')}. [${t.id}] ${t.title} - ${t.artist?.name || '?'} (${fmtSec(t.duration)})`);
      });
      return;
    }

    console.log('Commandes: (aucune = TUI) | status | toggle | play | pause | next | prev | flow | playlists | search "<q>" | play-id <id>');
  } catch (err) {
    console.error('Erreur:', err.message);
    process.exit(1);
  }
}

// ============================================================================
// Mode TUI Plein Ecran Adaptatif (Moderne + Retro, 2 Colonnes, Playlists & Recherche)
// ============================================================================
async function runTui() {
  if (!process.stdin.isTTY) {
    console.error('Ce mode necessite un terminal interactif (TTY).');
    process.exit(1);
  }

  let latestStatus = null;
  let bridgeOnline = false;
  let eqTick = 0;

  // Etat navigation & vues
  let focusArea = 'main';      // 'sidebar' | 'main'
  let activeView = 'search';   // 'search' | 'playlists'
  let inputMode = 'normal';    // 'normal' | 'search'

  // Etat recherche
  const SEARCH_TYPES = [
    { id: 'track', label: 'TITRES' },
    { id: 'album', label: 'ALBUMS' },
    { id: 'artist', label: 'ARTISTES' },
    { id: 'playlist', label: 'PLAYLISTS' }
  ];
  let searchTypeIdx = 0;
  let searchQuery = '';
  let mainItems = [];          // Liste courante affichee dans le panneau principal
  let mainKind = 'track';      // 'track' | 'album' | 'artist' | 'playlist'
  let mainTitle = 'RECHERCHE';
  let mainSelected = 0;
  let mainScroll = 0;
  let mainNextUrl = null;      // URL de pagination suivante (chargement progressif)
  let mainTotalCount = null;
  let mainLoadingMore = false;

  // Etat playlists utilisateur
  let userPlaylists = [];
  let playlistsLoaded = false;
  let sidebarSelected = 0;
  let sidebarScroll = 0;

  let feedback = 'Pret. [/] Rechercher  [Tab] Changer filtre/zone  [2] Playlists  [f] Flow';

  async function loadUserPlaylists() {
    try {
      const res = await bridgeRequest('GET', '/playlists');
      if (res && res.ok) {
        const merged = [];
        const seen = new Set();
        for (const p of (res.playlists || [])) {
          if (!seen.has(String(p.id))) {
            seen.add(String(p.id));
            const cleanTitle = String(p.title || '').replace(/par\s+.+$/i, '').trim() || p.title;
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
    const cols = Math.max(72, process.stdout.columns || 110);
    const rows = Math.max(22, process.stdout.rows || 32);
    const useSidebar = cols >= 96;
    const sidebarW = useSidebar ? Math.max(24, Math.floor(cols * 0.22)) : 0;
    const mainW = useSidebar ? (cols - sidebarW - 1) : cols;
    const mainInner = mainW - 4;
    const sideInner = useSidebar ? (sidebarW - 4) : 0;

    const np = (bridgeOnline && latestStatus) ? extractNowPlaying(latestStatus) : null;
    const coverGraphic = getCoverGraphicForNowPlaying(latestStatus, np, () => render());
    const coverLines = coverGraphic ? makeBlankCoverLines() : makePlaceholderCover();

    // ------------------------------------------------------------------
    // 1. Barre superieure plein ecran (Header Retro-Moderne)
    // ------------------------------------------------------------------
    const statusPill = bridgeOnline
      ? `${C.pillPlayBg}${C.accent}${C.bold} ONLINE ${C.reset}`
      : `${C.pillPauseBg}${C.red}${C.bold} CONNECTING ${C.reset}`;
    const viewTabs = [
      activeView === 'search' ? `${C.tabActiveBg}${C.white}${C.bold} 1:RECHERCHE ${C.reset}` : `${C.muted} 1:RECHERCHE ${C.reset}`,
      activeView === 'playlists' ? `${C.tabActiveBg}${C.white}${C.bold} 2:PLAYLISTS ${C.reset}` : `${C.muted} 2:PLAYLISTS ${C.reset}`
    ].join(' ');
    const brand = `${C.purple}${C.bold}deez_${C.reset}  ${statusPill}   ${viewTabs}`;
    const clock = `${C.muted}${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}${C.reset}`;
    const topGap = Math.max(1, cols - 4 - visibleLen(brand) - visibleLen(clock));

    const screen = [];
    screen.push(`${C.borderHi}╭${'─'.repeat(cols - 2)}╮${C.reset}`);
    screen.push(`${C.borderHi}│${C.reset} ${brand}${' '.repeat(topGap)}${clock} ${C.borderHi}│${C.reset}`);
    screen.push(`${C.borderHi}╰${'─'.repeat(cols - 2)}╯${C.reset}`);

    // Hauteur disponible pour le corps (entre header 3 lignes et footer 3 lignes)
    const bodyHeight = Math.max(14, rows - 6);

    // ------------------------------------------------------------------
    // 2. Panneau Gauche : Sidebar Playlists (si terminal >= 96 cols)
    // ------------------------------------------------------------------
    const leftLines = [];
    if (useSidebar) {
      const sbBorder = focusArea === 'sidebar' ? C.accent : C.border;
      const sbTitle = focusArea === 'sidebar'
        ? `${C.accent}${C.bold} MES PLAYLISTS ${C.reset}`
        : `${C.white}${C.bold} MES PLAYLISTS ${C.reset}`;
      const sbTopRem = Math.max(0, sidebarW - 3 - visibleLen(sbTitle));
      leftLines.push(`${sbBorder}╭─${C.reset}${sbTitle}${sbBorder}${'─'.repeat(sbTopRem)}╮${C.reset}`);

      const maxPlRows = Math.max(4, bodyHeight - 4);
      if (sidebarSelected < sidebarScroll) sidebarScroll = sidebarSelected;
      if (sidebarSelected >= sidebarScroll + maxPlRows) sidebarScroll = sidebarSelected - maxPlRows + 1;

      if (userPlaylists.length === 0) {
        leftLines.push(`${sbBorder}│${C.reset} ${padEndVisible(`${C.muted}Chargement...`, sideInner)}${C.reset} ${sbBorder}│${C.reset}`);
        for (let i = 1; i < maxPlRows; i++) {
          leftLines.push(`${sbBorder}│${C.reset} ${' '.repeat(sideInner)} ${sbBorder}│${C.reset}`);
        }
      } else {
        for (let i = 0; i < maxPlRows; i++) {
          const idx = sidebarScroll + i;
          const pl = userPlaylists[idx];
          if (!pl) {
            leftLines.push(`${sbBorder}│${C.reset} ${' '.repeat(sideInner)} ${sbBorder}│${C.reset}`);
            continue;
          }
          const isSel = idx === sidebarSelected;
          const prefix = pl.id === 'loved' ? '* ' : '> ';
          const txt = truncate(prefix + pl.title, sideInner);
          if (isSel && focusArea === 'sidebar') {
            leftLines.push(`${sbBorder}│${C.reset} ${C.selBg}${C.accent}${C.bold}${padEndVisible(txt, sideInner)}${C.reset} ${sbBorder}│${C.reset}`);
          } else if (isSel) {
            leftLines.push(`${sbBorder}│${C.reset} ${C.selSidebarBg}${C.cyan}${padEndVisible(txt, sideInner)}${C.reset} ${sbBorder}│${C.reset}`);
          } else {
            leftLines.push(`${sbBorder}│${C.reset} ${C.white}${padEndVisible(txt, sideInner)}${C.reset} ${sbBorder}│${C.reset}`);
          }
        }
      }

      leftLines.push(`${sbBorder}├${'─'.repeat(sidebarW - 2)}┤${C.reset}`);
      const sbHint = truncate('[h/l] Focus  [p] Rafraichir', sideInner);
      leftLines.push(`${sbBorder}│${C.reset} ${C.muted}${padEndVisible(sbHint, sideInner)}${C.reset} ${sbBorder}│${C.reset}`);
      leftLines.push(`${sbBorder}╰${'─'.repeat(sidebarW - 2)}╯${C.reset}`);
    }

    // ------------------------------------------------------------------
    // 3. Panneau Droit : Now Playing (haut) + Liste/Recherche (bas)
    // ------------------------------------------------------------------
    const rightLines = [];
    const mainBorder = focusArea === 'main' ? C.borderHi : C.border;

    // 3A. Boite Now Playing (10 lignes : top + 8 lignes cover + bottom)
    const npTitleTag = `${C.accent}${C.bold} NOW PLAYING ${C.reset}`;
    const npTopRem = Math.max(0, mainW - 3 - visibleLen(npTitleTag));
    rightLines.push(`${C.borderHi}╭─${C.reset}${npTitleTag}${C.borderHi}${'─'.repeat(npTopRem)}╮${C.reset}`);

    const infoW = Math.max(28, mainInner - COVER_COLS - 3);
    const infoLines = [];
    if (bridgeOnline && latestStatus && np) {
      const badge = np.playing
        ? `${C.pillPlayBg}${C.accent}${C.bold} PLAYING ${C.reset}`
        : `${C.pillPauseBg}${C.amber}${C.bold} PAUSED  ${C.reset}`;
      const eq = buildRetroEqualizer(np.playing, eqTick, Math.min(16, Math.max(8, Math.floor(infoW * 0.22))));
      const repeatLabel = np.repeatMode === 2 ? 'ONE' : np.repeatMode === 1 ? 'ALL' : 'OFF';
      const pills = `${C.muted}SHUF ${np.shuffle ? C.accent + 'ON' : C.muted + 'OFF'}  ${C.muted}REP ${np.repeatMode > 0 ? C.accent + repeatLabel : C.muted + repeatLabel}${C.reset}`;

      const row0Left = `${badge}   ${eq}`;
      const row0Gap = Math.max(1, infoW - visibleLen(row0Left) - visibleLen(pills));
      infoLines.push(row0Left + ' '.repeat(row0Gap) + pills);
      infoLines.push('');
      infoLines.push(`${C.white}${C.bold}${truncate(np.title, infoW)}${C.reset}`);
      infoLines.push(`${C.cyan}${truncate(np.artist || 'Artiste inconnu', Math.floor(infoW * 0.55))}${C.reset}${np.album ? C.muted + '  //  ' + truncate(np.album, Math.floor(infoW * 0.38)) + C.reset : ''}`);
      infoLines.push('');
      const barW = Math.max(16, infoW - 15);
      infoLines.push(`${C.white}${fmtSec(np.elapsed)}${C.reset}  ${buildProgressBar(np.elapsed, np.duration, barW)}  ${C.muted}${fmtSec(np.duration)}${C.reset}`);
      infoLines.push('');
      infoLines.push(`${C.darkMuted}AUDIO: FLAC/HI-FI (Deezer Engine)   |   127.0.0.1:47321${C.reset}`);
    } else {
      infoLines.push(`${C.red}${C.bold}DEMARRAGE DE DEEZER EN ARRIERE-PLAN...${C.reset}`);
      infoLines.push('');
      infoLines.push(`${C.muted}Connexion automatique au pont local 127.0.0.1:47321${C.reset}`);
      infoLines.push(`${C.darkMuted}Patiente 2 a 3 secondes...${C.reset}`);
      infoLines.push('');
      infoLines.push('');
      infoLines.push('');
      infoLines.push('');
    }

    for (let i = 0; i < COVER_ROWS; i++) {
      const content = `${coverLines[i]}   ${padEndVisible(infoLines[i] || '', infoW)}`;
      rightLines.push(`${C.borderHi}│${C.reset} ${padEndVisible(content, mainInner)} ${C.borderHi}│${C.reset}`);
    }
    rightLines.push(`${C.borderHi}╰${'─'.repeat(mainW - 2)}╯${C.reset}`);

    // 3B. Boite Contenu Principal (remplit tout le reste de la hauteur !)
    const listBoxHeight = Math.max(6, bodyHeight - rightLines.length);
    const filterTabs = SEARCH_TYPES.map((t, i) =>
      i === searchTypeIdx
        ? `${C.tabActiveBg}${C.accent}${C.bold} ${t.label} ${C.reset}`
        : `${C.muted} ${t.label} ${C.reset}`
    ).join(' ');

    const boxTitle = activeView === 'search'
      ? `${C.white}${C.bold} ${mainTitle} ${C.reset} ${filterTabs}`
      : `${C.amber}${C.bold} ${mainTitle} ${C.reset}`;
    const boxTopRem = Math.max(0, mainW - 3 - visibleLen(boxTitle));
    rightLines.push(`${mainBorder}╭─${C.reset}${boxTitle}${mainBorder}${'─'.repeat(boxTopRem)}╮${C.reset}`);

    // Ligne barre de recherche
    if (inputMode === 'search') {
      const prompt = `${C.accent}${C.bold}SEARCH > ${C.white}${truncate(searchQuery, mainInner - 28)}${C.accent}_${C.reset}  ${C.muted}(Entree | Echap)${C.reset}`;
      rightLines.push(`${mainBorder}│${C.reset} ${padEndVisible(prompt, mainInner)} ${mainBorder}│${C.reset}`);
    } else {
      const countInfo = mainItems.length > 0
        ? `${mainSelected + 1}/${mainItems.length}${mainNextUrl ? '+' : ''}${mainLoadingMore ? ' (chargement...)' : ''}`
        : '0';
      const infoBar = mainItems.length > 0
        ? `${C.muted}${searchQuery ? 'Filtre: ' + C.white + truncate(searchQuery, 24) + C.muted + '  |  ' : ''}Elements: ${C.accent}${countInfo}${C.muted}   [PgUp/PgDn] Defiler  [Tab] Type  [/] Chercher${C.reset}`
        : `${C.muted}Appuie sur ${C.accent}/${C.muted} pour chercher (Titres, Albums, Artistes, Playlists) ou ${C.accent}2${C.muted} pour tes Playlists${C.reset}`;
      rightLines.push(`${mainBorder}│${C.reset} ${padEndVisible(infoBar, mainInner)} ${mainBorder}│${C.reset}`);
    }
    rightLines.push(`${mainBorder}├${'─'.repeat(mainW - 2)}┤${C.reset}`);

    // En-tete du tableau
    const colNum = 4;
    const colDur = 7;
    const colAlbum = mainInner >= 84 ? Math.floor((mainInner - colNum - colDur - 8) * 0.28) : 0;
    const colArtist = Math.max(14, Math.floor((mainInner - colNum - colDur - colAlbum - 8) * 0.34));
    const colTitle = Math.max(16, mainInner - colNum - colDur - colArtist - (colAlbum ? colAlbum + 2 : 0) - 6);

    const col2Label = mainKind === 'artist' ? 'FANS' : mainKind === 'playlist' ? 'CREATEUR' : 'ARTISTE';
    const col3Label = mainKind === 'track' ? 'ALBUM' : '';
    const col4Label = mainKind === 'track' ? 'DUREE' : 'TITRES';

    const hdr =
      `${C.muted}${'#'.padStart(2, ' ')}  ` +
      `${'TITRE'.padEnd(colTitle, ' ')}  ` +
      `${col2Label.padEnd(colArtist, ' ')}` +
      (colAlbum ? `  ${col3Label.padEnd(colAlbum, ' ')}` : '') +
      `  ${col4Label.padStart(colDur, ' ')}${C.reset}`;
    rightLines.push(`${mainBorder}│${C.reset} ${padEndVisible(hdr, mainInner)} ${mainBorder}│${C.reset}`);

    const visibleListRows = Math.max(2, listBoxHeight - 5);
    if (mainSelected < mainScroll) mainScroll = mainSelected;
    if (mainSelected >= mainScroll + visibleListRows) mainScroll = mainSelected - visibleListRows + 1;

    if (mainItems.length === 0) {
      for (let i = 0; i < visibleListRows; i++) {
        const msg = i === 1
          ? `${C.muted}   Tape ${C.accent}/${C.muted} pour rechercher un titre, album, artiste ou playlist — ou appuie sur ${C.accent}f${C.muted} pour Flow.`
          : '';
        rightLines.push(`${mainBorder}│${C.reset} ${padEndVisible(msg, mainInner)} ${mainBorder}│${C.reset}`);
      }
    } else {
      for (let i = 0; i < visibleListRows; i++) {
        const idx = mainScroll + i;
        const item = mainItems[idx];
        if (!item) {
          rightLines.push(`${mainBorder}│${C.reset} ${' '.repeat(mainInner)} ${mainBorder}│${C.reset}`);
          continue;
        }
        const isSel = idx === mainSelected && focusArea === 'main';
        const num = String(idx + 1).padStart(2, ' ');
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
          tCol4 = String(item.nb_album ? `${item.nb_album} alb` : '').padStart(colDur, ' ');
        } else {
          tCol2 = truncate(item.user?.name || 'Deezer', colArtist).padEnd(colArtist, ' ');
          tCol3 = colAlbum ? ' '.repeat(colAlbum) : '';
          tCol4 = String(item.nb_tracks || item.nbTracks || '').padStart(colDur, ' ');
        }

        const midPart = colAlbum ? `  ${tCol3}` : '';
        if (isSel) {
          const line = `${C.selBg}${C.accent}${C.bold}${num}  ${C.white}${tTitle}  ${C.accentSoft}${tCol2}${C.muted}${midPart}  ${C.amber}${tCol4}${C.reset}`;
          rightLines.push(`${mainBorder}│${C.reset} ${padEndVisible(line, mainInner)} ${mainBorder}│${C.reset}`);
        } else {
          const line = `${C.darkMuted}${num}  ${C.white}${tTitle}  ${C.cyan}${tCol2}${C.muted}${midPart}  ${C.muted}${tCol4}${C.reset}`;
          rightLines.push(`${mainBorder}│${C.reset} ${padEndVisible(line, mainInner)} ${mainBorder}│${C.reset}`);
        }
      }
    }
    rightLines.push(`${mainBorder}╰${'─'.repeat(mainW - 2)}╯${C.reset}`);

    // Fusionner gauche + droite ligne par ligne
    const maxBody = Math.max(leftLines.length, rightLines.length);
    for (let i = 0; i < maxBody; i++) {
      if (useSidebar) {
        const l = leftLines[i] || ' '.repeat(sidebarW);
        const r = rightLines[i] || ' '.repeat(mainW);
        screen.push(`${l} ${r}`);
      } else {
        screen.push(rightLines[i] || '');
      }
    }

    // ------------------------------------------------------------------
    // 4. Footer plein ecran (Raccourcis + Feedback)
    // ------------------------------------------------------------------
    const keys = truncate(
      '[Spc] Play/Pause  [n/p] Suiv/Prec  [+/-] Vol  [s] Shuf  [r] Rep  [f] Flow  [/] Search  [Tab] Type  [h/l] Zone  [w] App  [q] Quit',
      cols - 4
    );
    screen.push(`${C.border}╭${'─'.repeat(cols - 2)}╮${C.reset}`);
    screen.push(`${C.border}│${C.reset} ${C.accent}> ${C.white}${padEndVisible(truncate(feedback, cols - 6), cols - 6)}${C.reset} ${C.border}│${C.reset}`);
    screen.push(`${C.border}│${C.reset} ${C.muted}${padEndVisible(keys, cols - 4)}${C.reset} ${C.border}│${C.reset}`);

    const frameLines = screen.slice(0, rows).map((l) => l + '\x1b[K');
    let frame = C.home + frameLines.join('\n') + C.clearToEnd;

    if (coverGraphic) {
      // Position exacte de la pochette : ligne 5 (apres 3 lignes header + 1 top box), colonne (sidebarW + 4) ou 3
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
        feedback = 'Demarrage automatique de Deezer en arriere-plan...';
      }
    }
    render();
  }

  async function sendControl(action, label) {
    try {
      const res = await bridgeRequest('POST', '/control', { action });
      feedback = res.ok ? label : `Erreur: ${res.error || 'echec'}`;
    } catch {
      feedback = 'Deezer injoignable.';
    }
    await poll();
  }

  async function maybeLoadMoreItems() {
    if (!mainNextUrl || mainLoadingMore) return;
    if (mainSelected < mainItems.length - 8) return;
    mainLoadingMore = true;
    render();
    try {
      const page = await fetchDeezerPage(mainNextUrl);
      if (page.items.length > 0) {
        mainItems.push(...page.items);
        mainNextUrl = page.next;
        feedback = `${mainItems.length} elements charges${mainNextUrl ? ' (suite disponible en descendant)' : ' (tout charge)'}`;
      } else {
        mainNextUrl = null;
      }
    } catch {
      mainNextUrl = null;
    } finally {
      mainLoadingMore = false;
      render();
    }
  }

  async function runSearch(q) {
    const typeObj = SEARCH_TYPES[searchTypeIdx];
    activeView = 'search';
    focusArea = 'main';
    feedback = `Recherche ${typeObj.label.toLowerCase()} "${q}"...`;
    render();
    try {
      const page = await searchDeezerPage(typeObj.id, q, 30);
      mainKind = typeObj.id;
      mainItems = page.items;
      mainNextUrl = page.next;
      mainTotalCount = page.total;
      mainTitle = `RECHERCHE: ${q.toUpperCase()}`;
      mainSelected = 0;
      mainScroll = 0;
      feedback = page.items.length > 0
        ? `${page.items.length}${page.next ? '+' : ''} resultats (${typeObj.label}) — Haut/Bas + Entree`
        : `Aucun resultat pour "${q}"`;
    } catch (err) {
      feedback = `Erreur recherche: ${err.message}`;
    }
    render();
  }

  let activePlaylistId = null;

  async function openPlaylist(pl) {
    activeView = 'playlists';
    focusArea = 'main';
    activePlaylistId = pl.id;
    mainNextUrl = null;
    mainTotalCount = null;
    mainTitle = `PLAYLIST: ${(pl.title || '').toUpperCase()}`;
    feedback = `Chargement des titres de "${pl.title}"...`;
    render();

    // 1. Essayer l'API publique (chargement progressif par lots de 40)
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
          feedback = `${page.items.length}${page.next ? '+' : ''} titres dans "${pl.title}" — Entree pour jouer, Shift+P pour tout lancer`;
          render();
          return;
        }
      } catch {}
    }

    // 2. Coups de coeur ou playlist privee : lire la vraie liste depuis Deezer Desktop
    try {
      const res = await bridgeRequest('GET', `/playlist-tracks?id=${encodeURIComponent(pl.id)}`);
      if (res && res.ok && Array.isArray(res.tracks) && res.tracks.length > 0) {
        mainKind = 'track';
        mainItems = res.tracks;
        mainNextUrl = null;
        mainSelected = 0;
        mainScroll = 0;
        feedback = `${res.tracks.length} titres charges dans "${pl.title}" — Entree pour jouer un titre`;
        render();
        return;
      }
    } catch {}

    feedback = `Impossible de lire les titres de "${pl.title}" (Shift+P pour la lancer directement).`;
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
      feedback = `Lancement de "${item.title}"...`;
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
        }
        feedback = res.ok ? `Lecture: ${item.title} - ${item.artist?.name || ''}` : `Erreur: ${res.error || 'echec'}`;
      } catch {
        feedback = 'Deezer injoignable.';
      }
      setTimeout(poll, 1100);
      return;
    }

    // Drill-down sur Album, Artiste ou Playlist -> charger ses titres progressivement !
    feedback = `Chargement des titres de "${item.title || item.name}"...`;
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
        feedback = `${page.items.length}${page.next ? '+' : ''} titres charges — Entree pour lancer la lecture`;
      } else {
        feedback = 'Aucun titre public trouve.';
      }
    } catch (err) {
      feedback = `Erreur chargement: ${err.message}`;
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
  process.stdout.on('resize', render);

  process.stdin.on('keypress', async (str, key) => {
    if (key && key.ctrl && key.name === 'c') { cleanup(); return; }

    if (inputMode === 'search') {
      if (key && key.name === 'escape') {
        inputMode = 'normal';
        feedback = 'Recherche annulee.';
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
      feedback = 'Tape ta recherche (Tab pour changer Titres/Albums/Artistes/Playlists)...';
      render();
      return;
    }
    if (key && key.name === 'tab') {
      if (activeView === 'search') {
        searchTypeIdx = (searchTypeIdx + 1) % SEARCH_TYPES.length;
        if (searchQuery.trim()) await runSearch(searchQuery.trim());
        else { feedback = `Filtre recherche: ${SEARCH_TYPES[searchTypeIdx].label}`; render(); }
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
        mainTitle = 'MES PLAYLISTS';
        mainItems = userPlaylists;
        mainSelected = 0;
        mainScroll = 0;
      }
      render();
      return;
    }
    if (str === 'h' || (key && key.name === 'left' && focusArea === 'main' && (process.stdout.columns || 110) >= 96 && str === 'h')) {
      if ((process.stdout.columns || 110) >= 96) { focusArea = 'sidebar'; render(); }
      return;
    }
    if (str === 'l') { focusArea = 'main'; render(); return; }
    if (str === ' ') { await sendControl('play-pause', 'Play / Pause'); return; }
    if (str === 'n' || (key && key.name === 'right')) { await sendControl('next', 'Titre suivant'); return; }
    if (str === 'p' || (key && key.name === 'left')) {
      if (focusArea === 'sidebar' && str === 'p') {
        await loadUserPlaylists();
        feedback = `${userPlaylists.length} playlists rafraichies.`;
        render();
      } else {
        await sendControl('prev', 'Titre precedent');
      }
      return;
    }
    if (str === '+' || str === '=') { await sendControl('vol-up', 'Volume +'); return; }
    if (str === '-') { await sendControl('vol-down', 'Volume -'); return; }
    if (str === 's') { await sendControl('shuffle', 'Shuffle bascule'); return; }
    if (str === 'r') { await sendControl('repeat', 'Mode Repeat change'); return; }
    if (str === 'w') {
      try {
        const res = await bridgeRequest('POST', '/toggle-window', {});
        feedback = res.ok ? (res.visible ? 'Fenetre Deezer affichee.' : 'Fenetre Deezer masquee.') : 'Erreur.';
      } catch { feedback = 'Deezer injoignable.'; }
      render();
      return;
    }
    if (str === 'f') {
      try {
        const res = await bridgeRequest('POST', '/flow', {});
        feedback = res.ok ? 'Flow lance !' : 'Erreur lancement Flow';
      } catch { feedback = 'Deezer injoignable.'; }
      setTimeout(poll, 700);
      return;
    }
    if (str === 'P' && userPlaylists[sidebarSelected]) {
      const pl = userPlaylists[sidebarSelected];
      try {
        await bridgeRequest('POST', '/play-playlist', { playlistId: pl.id });
        feedback = `Lecture complete de "${pl.title}" lancee.`;
      } catch { feedback = 'Erreur lancement playlist.'; }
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
