import { C } from './theme.mjs';

export function stripAnsi(str) {
  return String(str || '').replace(/\x1b\[[0-9;]*m/g, '');
}

export function visibleLen(str) {
  return stripAnsi(str).length;
}

export function sanitizeTerminalText(str) {
  return String(str || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u200D]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function truncate(str, max) {
  const s = sanitizeTerminalText(str);
  if (max <= 0) return '';
  if (s.length <= max) return s;
  return max > 1 ? s.slice(0, max - 1) + '~' : s.slice(0, max);
}

// Guarantees exact visible column width while preserving ANSI escape codes
export function fitVisible(str, width) {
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
    if ((cp >= 0x1f000 && cp <= 0x1faff) || (cp >= 0x2600 && cp <= 0x27bf) || cp === 0xfe0f || cp === 0x200d) {
      i += charLen;
      continue;
    }
    if (vis >= width) break;
    out += input.slice(i, i + charLen);
    vis++;
    i += charLen;
  }

  if (vis < width) out += ' '.repeat(width - vis);
  if (hadAnsi) out += C.reset;
  return out;
}

export function makeBoxTop(width, title, borderColor) {
  const inner = Math.max(0, width - 2);
  if (!title) return `${borderColor}╭${'─'.repeat(inner)}╮${C.reset}`;
  const maxTitle = Math.max(0, inner - 2);
  const clipped = visibleLen(title) > maxTitle ? fitVisible(title, maxTitle) : title;
  const rem = Math.max(0, inner - 1 - visibleLen(clipped));
  return `${borderColor}╭─${C.reset}${clipped}${borderColor}${'─'.repeat(rem)}╮${C.reset}`;
}

export function makeBoxSep(width, borderColor) {
  return `${borderColor}├${'─'.repeat(Math.max(0, width - 2))}┤${C.reset}`;
}

export function makeBoxBottom(width, borderColor) {
  return `${borderColor}╰${'─'.repeat(Math.max(0, width - 2))}╯${C.reset}`;
}

export function makeBoxLine(width, content, borderColor) {
  const inner = Math.max(0, width - 4);
  return `${borderColor}│${C.reset} ${fitVisible(content, inner)} ${borderColor}│${C.reset}`;
}

export function fmtSec(sec) {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return '--:--';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function buildProgressBar(elapsed, duration, width = 40) {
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

export function buildRetroEqualizer(playing, tick, bars = 12) {
  const glyphs = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];
  if (!playing) return `${C.darkMuted}${'▁'.repeat(bars)}${C.reset}`;
  let s = '';
  for (let i = 0; i < bars; i++) {
    const wave = Math.abs(Math.sin(tick * 0.75 + i * 0.9) * Math.cos(tick * 0.35 + i * 1.4));
    const idx = Math.min(glyphs.length - 1, Math.max(1, Math.floor(wave * glyphs.length)));
    const color = idx >= 6 ? C.amber : idx >= 4 ? C.accent : C.cyan;
    s += color + glyphs[idx];
  }
  return s + C.reset;
}
