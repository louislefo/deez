import fs from 'node:fs';
import jpeg from 'jpeg-js';
import { DEFAULT_LOGO_PNG, DEFAULT_LOGO_JPG } from '../config/constants.mjs';
import { searchDeezer } from '../api/deezer-public.mjs';
import { C } from './theme.mjs';

export const COVER_COLS = 18;
export const COVER_ROWS = 8;
const SIXEL_SIZE = 144; // Multiple of 6 for SIXEL bands

const coverGraphicCache = new Map();
const coverUrlByTrackKey = new Map();
const coverLoadingKeys = new Set();

function detectImageProtocol() {
  const tp = (process.env.TERM_PROGRAM || '').toLowerCase();
  if (tp === 'vscode' || tp === 'iterm.app' || tp === 'wezterm') return 'iterm2';
  return 'sixel';
}

const IMAGE_PROTOCOL = detectImageProtocol();

export function registerTrackCover(title, artist, url) {
  if (!title || !url) return;
  const k = `${String(title).toLowerCase().trim()}|${String(artist || '').toLowerCase().trim()}`;
  coverUrlByTrackKey.set(k, url);
}

export function makeBlankCoverLines() {
  const blank = ' '.repeat(COVER_COLS);
  return Array.from({ length: COVER_ROWS }, () => blank);
}

export function makePlaceholderCover() {
  const w = COVER_COLS - 2;
  const center = (t) => {
    const l = Math.floor((w - t.length) / 2);
    return ' '.repeat(Math.max(0, l)) + t + ' '.repeat(Math.max(0, w - l - t.length));
  };
  return [
    `${C.borderHi}╭${'─'.repeat(w)}╮${C.reset}`,
    `${C.borderHi}│${' '.repeat(w)}│${C.reset}`,
    `${C.borderHi}│${C.purple}${C.bold}${center('deez_')}${C.reset}${C.borderHi}│${C.reset}`,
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

let defaultLogoGraphic = null;
export function getDefaultLogoGraphic() {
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

async function fetchCoverGraphic(rawUrl) {
  const hdUrl = rawUrl.replace(/\/\d+x\d+-/, '/250x250-');
  if (coverGraphicCache.has(hdUrl)) return coverGraphicCache.get(hdUrl);

  const res = await fetch(hdUrl);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());

  let seq = '';
  if (IMAGE_PROTOCOL === 'iterm2') {
    seq = `\x1b]1337;File=inline=1;size=${buf.length};width=${COVER_COLS};height=${COVER_ROWS};preserveAspectRatio=1:${buf.toString('base64')}\x07`;
  } else {
    const decoded = jpeg.decode(buf, { useTArray: true });
    seq = encodeSixelFromRgba(decoded.data, decoded.width, decoded.height, SIXEL_SIZE, SIXEL_SIZE);
  }
  coverGraphicCache.set(hdUrl, seq);
  return seq;
}

export function getCoverGraphicForNowPlaying(status, np, onLoaded) {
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
