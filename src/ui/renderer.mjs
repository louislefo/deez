import { extractNowPlaying } from '../api/bridge-client.mjs';
import { BRIDGE_HOST, BRIDGE_PORT } from '../config/constants.mjs';
import { getMemoryStats } from '../config/memory.mjs';
import { C } from './theme.mjs';
import {
  visibleLen,
  truncate,
  fitVisible,
  makeBoxTop,
  makeBoxSep,
  makeBoxBottom,
  makeBoxLine,
  fmtSec,
  buildProgressBar,
  buildRetroEqualizer
} from './layout.mjs';
import {
  COVER_COLS,
  COVER_ROWS,
  makeBlankCoverLines,
  makePlaceholderCover,
  getDefaultLogoGraphic,
  getCoverGraphicForNowPlaying
} from './artwork.mjs';

const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

function renderSplashScreen(state, cols, rows) {
  const inner = Math.max(10, cols - 4);
  const logoGraphic = getDefaultLogoGraphic();
  const hasGraphic = Boolean(logoGraphic && cols >= COVER_COLS + 8 && rows >= COVER_ROWS + 10);

  const p1 = '\x1b[38;2;204;118;255m';
  const p2 = '\x1b[38;2;168;56;255m';
  const p3 = '\x1b[38;2;136;28;235m';
  const p4 = '\x1b[38;2;218;88;255m';
  const word1 = `${p1}█▀▄ ${p2}█▀▀ ${p2}█▀▀ ${p4}▀▀█    ${C.reset}`;
  const word2 = `${p2}█▄▀ ${p3}██▄ ${p3}██▄ ${p2}█▄▄ ${p1}▄▄▄${C.reset}`;

  const spinChar = SPINNER_FRAMES[(state.spinTick || 0) % SPINNER_FRAMES.length];
  const statusLine = `${C.accent}${C.bold}${spinChar}${C.reset}  ${C.white}Connecting to Deezer...${C.reset}`;
  const hintLine = `${C.darkMuted}Starting background audio engine  |  Press q to quit${C.reset}`;

  const centerIn = (str) => {
    const len = visibleLen(str);
    const padL = Math.max(0, Math.floor((inner - len) / 2));
    return ' '.repeat(padL) + str;
  };

  const blockHeight = (hasGraphic ? COVER_ROWS + 1 : 0) + 5;
  const bodyRows = Math.max(6, rows - 2);
  const topPad = Math.max(1, Math.floor((bodyRows - blockHeight) / 2));

  const lines = [];
  lines.push(makeBoxTop(cols, '', C.borderHi));

  let logoStartRow = -1;
  for (let i = 0; i < topPad; i++) {
    lines.push(makeBoxLine(cols, '', C.borderHi));
  }

  if (hasGraphic) {
    logoStartRow = lines.length + 1; // 1-based terminal row
    for (let i = 0; i < COVER_ROWS; i++) {
      lines.push(makeBoxLine(cols, '', C.borderHi));
    }
    lines.push(makeBoxLine(cols, '', C.borderHi));
  }

  lines.push(makeBoxLine(cols, centerIn(word1), C.borderHi));
  lines.push(makeBoxLine(cols, centerIn(word2), C.borderHi));
  lines.push(makeBoxLine(cols, '', C.borderHi));
  lines.push(makeBoxLine(cols, centerIn(statusLine), C.borderHi));
  lines.push(makeBoxLine(cols, centerIn(hintLine), C.borderHi));

  while (lines.length < rows - 1) {
    lines.push(makeBoxLine(cols, '', C.borderHi));
  }
  lines.push(makeBoxBottom(cols, C.borderHi));

  let frame = C.syncStart + C.wrapOff;
  const maxRows = Math.min(rows, lines.length);
  for (let r = 0; r < maxRows; r++) {
    frame += `\x1b[${r + 1};1H${lines[r]}\x1b[K`;
  }

  if (hasGraphic && logoStartRow > 0) {
    const logoCol = Math.max(3, Math.floor((cols - COVER_COLS) / 2) + 1);
    frame += `\x1b[${logoStartRow};${logoCol}H${logoGraphic}`;
  }

  frame += C.wrapOn + C.syncEnd;
  process.stdout.write(frame);
}

export function renderFrame(state, onCoverLoaded) {
  const rawCols = process.stdout.columns || 110;
  const rawRows = process.stdout.rows || 32;
  const cols = Math.max(40, rawCols);
  const rows = Math.max(15, rawRows);

  if (!state.bridgeOnline) {
    renderSplashScreen(state, cols, rows);
    return;
  }

  const useSidebar = cols >= 96 && rows >= 20;
  const compactNowPlaying = rows < 24 || cols < 76;
  const sidebarW = useSidebar ? Math.max(24, Math.min(36, Math.floor(cols * 0.22))) : 0;
  const mainW = useSidebar ? (cols - sidebarW - 1) : cols;
  const mainInner = Math.max(10, mainW - 4);
  const sideInner = useSidebar ? Math.max(10, sidebarW - 4) : 0;

  const np = (state.bridgeOnline && state.latestStatus) ? extractNowPlaying(state.latestStatus) : null;
  const showCover = !compactNowPlaying && mainInner >= COVER_COLS + 30;
  const coverGraphic = showCover ? getCoverGraphicForNowPlaying(state.latestStatus, np, onCoverLoaded) : null;
  const coverLines = coverGraphic ? makeBlankCoverLines() : makePlaceholderCover();

  // 1. Header (4 rows with compact 2-line pixel-art DEEZ_ logo, or 3 rows on narrow terminals)
  const usePixelBrand = cols >= 70 && rows >= 18;
  const statusPill = state.bridgeOnline
    ? `${C.pillPlayBg}${C.accent}${C.bold} ONLINE ${C.reset}`
    : `${C.pillPauseBg}${C.red}${C.bold} CONNECTING ${C.reset}`;
  const viewTabs = [
    state.activeView === 'search' ? `${C.tabActiveBg}${C.white}${C.bold} 1:SEARCH ${C.reset}` : `${C.muted} 1:SEARCH ${C.reset}`,
    state.activeView === 'playlists' ? `${C.tabActiveBg}${C.white}${C.bold} 2:PLAYLISTS ${C.reset}` : `${C.muted} 2:PLAYLISTS ${C.reset}`
  ].join(' ');
  const mem = getMemoryStats();
  const memText = cols >= 96
    ? `${C.muted}RAM ${C.cyan}${mem.cliMb}M${mem.engineMb > 0 ? C.muted + '+' + C.amber + mem.engineMb + 'M' : ''}${C.reset}`
    : cols >= 74
      ? `${C.muted}RAM ${C.cyan}${mem.totalMb}M${C.reset}`
      : '';
  const clockOnly = cols >= 58
    ? `${C.muted}${new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })}${C.reset}`
    : '';
  const clock = memText && clockOnly
    ? `${memText}  ${C.darkMuted}|${C.reset}  ${clockOnly}`
    : clockOnly;

  const screen = [];
  screen.push(makeBoxTop(cols, '', C.borderHi));

  if (usePixelBrand) {
    const p1 = '\x1b[38;2;204;118;255m';
    const p2 = '\x1b[38;2;168;56;255m';
    const p3 = '\x1b[38;2;136;28;235m';
    const p4 = '\x1b[38;2;218;88;255m';
    const logoRow1 = `${p1}█▀▄ ${p2}█▀▀ ${p2}█▀▀ ${p4}▀▀█    ${C.reset}`;
    const logoRow2 = `${p2}█▄▀ ${p3}██▄ ${p3}██▄ ${p2}█▄▄ ${p1}▄▄▄${C.reset}`;

    const rightRow1 = `${statusPill}   ${viewTabs}`;
    const gap1 = Math.max(1, (cols - 4) - visibleLen(logoRow1) - 3 - visibleLen(rightRow1) - visibleLen(clock));
    const line1 = `${logoRow1}   ${rightRow1}${' '.repeat(gap1)}${clock}`;

    const subTag = `${C.darkMuted}TERMINAL MUSIC ENGINE${C.reset}`;
    const gap2 = Math.max(2, (cols - 4) - visibleLen(logoRow2) - visibleLen(subTag));
    const line2 = `${logoRow2}${' '.repeat(gap2)}${subTag}`;

    screen.push(makeBoxLine(cols, line1, C.borderHi));
    screen.push(makeBoxLine(cols, line2, C.borderHi));
  } else {
    const brand = `${C.purple}${C.bold}deez_${C.reset}  ${statusPill}${cols >= 68 ? '   ' + viewTabs : ''}`;
    const topGap = Math.max(1, (cols - 4) - visibleLen(brand) - visibleLen(clock));
    const headerContent = clock ? (brand + ' '.repeat(topGap) + clock) : brand;
    screen.push(makeBoxLine(cols, headerContent, C.borderHi));
  }
  screen.push(makeBoxBottom(cols, C.borderHi));

  const headerRows = screen.length;
  const bodyHeight = Math.max(8, rows - headerRows - 4);

  // 2. Left Sidebar: My Playlists
  const leftLines = [];
  if (useSidebar) {
    const sbBorder = state.focusArea === 'sidebar' ? C.accent : C.border;
    const sbTitle = state.focusArea === 'sidebar'
      ? `${C.accent}${C.bold} MY PLAYLISTS ${C.reset}`
      : `${C.white}${C.bold} MY PLAYLISTS ${C.reset}`;
    leftLines.push(makeBoxTop(sidebarW, sbTitle, sbBorder));

    const maxPlRows = Math.max(1, bodyHeight - 4);
    if (state.sidebarSelected < state.sidebarScroll) state.sidebarScroll = state.sidebarSelected;
    if (state.sidebarSelected >= state.sidebarScroll + maxPlRows) {
      state.sidebarScroll = state.sidebarSelected - maxPlRows + 1;
    }

    for (let i = 0; i < maxPlRows; i++) {
      if (state.userPlaylists.length === 0) {
        leftLines.push(makeBoxLine(sidebarW, i === 0 ? `${C.muted}Loading...${C.reset}` : '', sbBorder));
        continue;
      }
      const idx = state.sidebarScroll + i;
      const pl = state.userPlaylists[idx];
      if (!pl) {
        leftLines.push(makeBoxLine(sidebarW, '', sbBorder));
        continue;
      }
      const isSel = idx === state.sidebarSelected;
      const prefix = pl.id === 'loved' ? '* ' : '> ';
      const txt = truncate(prefix + pl.title, sideInner);
      if (isSel && state.focusArea === 'sidebar') {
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

  // 3. Right Main Pane: Now Playing + List/Search
  const rightLines = [];
  const mainBorder = state.focusArea === 'main' ? C.borderHi : C.border;

  const npTitleTag = `${C.accent}${C.bold} NOW PLAYING ${C.reset}`;
  rightLines.push(makeBoxTop(mainW, npTitleTag, C.borderHi));

  const npRows = showCover ? COVER_ROWS : 3;
  const infoW = showCover ? Math.max(20, mainInner - COVER_COLS - 3) : mainInner;
  const infoLines = [];

  if (state.bridgeOnline && state.latestStatus && np) {
    const badge = np.playing
      ? `${C.pillPlayBg}${C.accent}${C.bold} PLAYING ${C.reset}`
      : `${C.pillPauseBg}${C.amber}${C.bold} PAUSED  ${C.reset}`;
    const eq = buildRetroEqualizer(np.playing, state.eqTick, Math.min(14, Math.max(6, Math.floor(infoW * 0.18))));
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
      infoLines.push(row0, '', titleLine, artistLine, '', progLine, '', `${C.darkMuted}${truncate(`AUDIO: FLAC/HI-FI (Deezer Engine)  |  ${BRIDGE_HOST}:${BRIDGE_PORT}`, infoW)}${C.reset}`);
    } else {
      infoLines.push(row0, `${titleLine}  ${C.muted}- ${C.cyan}${truncate(np.artist || '', 24)}${C.reset}`, progLine);
    }
  } else {
    infoLines.push(`${C.red}${C.bold}STARTING DEEZER IN BACKGROUND...${C.reset}`);
    infoLines.push(`${C.muted}Connecting to local bridge ${BRIDGE_HOST}:${BRIDGE_PORT}${C.reset}`);
    infoLines.push(`${C.darkMuted}Please wait 2 to 3 seconds...${C.reset}`);
  }

  for (let i = 0; i < npRows; i++) {
    const content = showCover
      ? `${coverLines[i]}   ${fitVisible(infoLines[i] || '', infoW)}`
      : (infoLines[i] || '');
    rightLines.push(makeBoxLine(mainW, content, C.borderHi));
  }
  rightLines.push(makeBoxBottom(mainW, C.borderHi));

  // 3B. Main List Box
  const listBoxHeight = Math.max(6, bodyHeight - rightLines.length);
  const filterTabs = state.SEARCH_TYPES.map((t, i) =>
    i === state.searchTypeIdx
      ? `${C.tabActiveBg}${C.accent}${C.bold} ${t.label} ${C.reset}`
      : `${C.muted} ${t.label} ${C.reset}`
  ).join(' ');

  const boxTitle = state.activeView === 'search'
    ? `${C.white}${C.bold} ${truncate(state.mainTitle, Math.max(10, mainInner - 42))} ${C.reset} ${filterTabs}`
    : `${C.amber}${C.bold} ${truncate(state.mainTitle, mainInner - 4)} ${C.reset}`;
  rightLines.push(makeBoxTop(mainW, boxTitle, mainBorder));

  if (state.inputMode === 'search') {
    const prompt = `${C.accent}${C.bold}SEARCH > ${C.white}${truncate(state.searchQuery, Math.max(8, mainInner - 28))}${C.accent}_${C.reset}  ${C.muted}(Enter | Esc)${C.reset}`;
    rightLines.push(makeBoxLine(mainW, prompt, mainBorder));
  } else {
    const totalSuffix = state.mainTotalCount
      ? `/${state.mainTotalCount}`
      : `/${state.mainItems.length}${(state.mainNextUrl || state.mainBridgeMoreId) ? '+' : ''}`;
    const countInfo = state.mainItems.length > 0
      ? `${state.mainSelected + 1}${totalSuffix}${state.mainLoadingMore ? ' (loading...)' : ''}`
      : '0';
    const infoBar = state.mainItems.length > 0
      ? `${C.muted}${state.searchQuery ? 'Query: ' + C.white + truncate(state.searchQuery, 20) + C.muted + ' | ' : ''}Items: ${C.accent}${countInfo}${C.muted}  [PgUp/PgDn]  [Tab] Filter  [/] Search${C.reset}`
      : `${C.muted}Press ${C.accent}/${C.muted} to search or ${C.accent}2${C.muted} for My Playlists${C.reset}`;
    rightLines.push(makeBoxLine(mainW, infoBar, mainBorder));
  }
  rightLines.push(makeBoxSep(mainW, mainBorder));

  const colNum = 3;
  const colDur = 6;
  const gaps = mainInner >= 84 ? 8 : 6;
  const avail = Math.max(20, mainInner - colNum - colDur - gaps);
  const colAlbum = mainInner >= 84 ? Math.floor(avail * 0.27) : 0;
  const colArtist = Math.max(10, Math.floor((avail - colAlbum) * 0.34));
  const colTitle = Math.max(10, avail - colAlbum - colArtist);

  const col2Label = state.mainKind === 'artist' ? 'FANS' : state.mainKind === 'playlist' ? 'CREATOR' : 'ARTIST';
  const col3Label = state.mainKind === 'track' ? 'ALBUM' : '';
  const col4Label = state.mainKind === 'track' ? 'TIME' : 'TRACKS';

  const hdr =
    `${C.muted}${'#'.padStart(colNum, ' ')}  ` +
    `${'TITLE'.padEnd(colTitle, ' ')}  ` +
    `${col2Label.padEnd(colArtist, ' ')}` +
    (colAlbum ? `  ${col3Label.padEnd(colAlbum, ' ')}` : '') +
    `  ${col4Label.padStart(colDur, ' ')}${C.reset}`;
  rightLines.push(makeBoxLine(mainW, hdr, mainBorder));

  const visibleListRows = Math.max(1, listBoxHeight - 5);
  if (state.mainSelected < state.mainScroll) state.mainScroll = state.mainSelected;
  if (state.mainSelected >= state.mainScroll + visibleListRows) {
    state.mainScroll = state.mainSelected - visibleListRows + 1;
  }

  for (let i = 0; i < visibleListRows; i++) {
    if (state.mainItems.length === 0) {
      const msg = i === 1
        ? `${C.muted}  Press ${C.accent}/${C.muted} to search - or press ${C.accent}f${C.muted} to start Flow.`
        : '';
      rightLines.push(makeBoxLine(mainW, msg, mainBorder));
      continue;
    }
    const idx = state.mainScroll + i;
    const item = state.mainItems[idx];
    if (!item) {
      rightLines.push(makeBoxLine(mainW, '', mainBorder));
      continue;
    }
    const isSel = idx === state.mainSelected && state.focusArea === 'main';
    const num = String(idx + 1).padStart(colNum, ' ');
    const tTitle = truncate(item.title || item.name || '?', colTitle).padEnd(colTitle, ' ');
    let tCol2 = '';
    let tCol3 = '';
    let tCol4 = '';

    if (state.mainKind === 'track') {
      tCol2 = truncate(item.artist?.name || '?', colArtist).padEnd(colArtist, ' ');
      tCol3 = colAlbum ? truncate(item.album?.title || '', colAlbum).padEnd(colAlbum, ' ') : '';
      const durStr = typeof item.duration === 'number' ? fmtSec(item.duration) : (item.durationText || '--:--');
      tCol4 = durStr.padStart(colDur, ' ');
    } else if (state.mainKind === 'album') {
      tCol2 = truncate(item.artist?.name || '?', colArtist).padEnd(colArtist, ' ');
      tCol3 = colAlbum ? ' '.repeat(colAlbum) : '';
      tCol4 = String(item.nb_tracks || '').padStart(colDur, ' ');
    } else if (state.mainKind === 'artist') {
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

  for (let i = 0; i < bodyHeight; i++) {
    if (useSidebar) {
      const l = leftLines[i] || ' '.repeat(sidebarW);
      const r = rightLines[i] || ' '.repeat(mainW);
      screen.push(`${l} ${r}`);
    } else {
      screen.push(rightLines[i] || '');
    }
  }

  // 4. Footer (4 rows)
  const keys = '[Spc] Play  [n/p] Next/Prev  [+/-] Vol  [s] Shuf  [r] Rep  [f] Flow  [/] Search  [Tab] Filter  [h/l] Focus  [w] App  [q] Quit';
  screen.push(makeBoxTop(cols, '', C.border));
  screen.push(makeBoxLine(cols, `${C.accent}> ${C.white}${truncate(state.feedback, cols - 6)}${C.reset}`, C.border));
  screen.push(makeBoxLine(cols, `${C.muted}${truncate(keys, cols - 4)}${C.reset}`, C.border));
  screen.push(makeBoxBottom(cols, C.border));

  // Atomic synchronized draw with explicit row positioning (NO newlines -> NEVER scrolls!)
  const maxRows = Math.min(rows, screen.length);
  let frame = C.syncStart + C.wrapOff;
  for (let r = 0; r < maxRows; r++) {
    frame += `\x1b[${r + 1};1H${screen[r]}\x1b[K`;
  }
  for (let r = maxRows; r < rows; r++) {
    frame += `\x1b[${r + 1};1H\x1b[K`;
  }

  if (coverGraphic && showCover) {
    const coverRow = headerRows + 2;
    const coverCol = useSidebar ? (sidebarW + 4) : 3;
    frame += `\x1b[${coverRow};${coverCol}H${coverGraphic}`;
  }

  frame += C.wrapOn + C.syncEnd;
  process.stdout.write(frame);
}
