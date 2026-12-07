import readline from 'node:readline';
import {
  bridgeRequest,
  spawnDeezerBackground,
  hasAutoStarted,
  stopDeezerProcessSync
} from '../api/bridge-client.mjs';
import {
  fetchDeezerPage,
  searchDeezer,
  searchDeezerPage,
  fetchPublicCollectionPage,
  fetchUserPublicPlaylists
} from '../api/deezer-public.mjs';
import { C } from './theme.mjs';
import { registerTrackCover } from './artwork.mjs';
import { renderFrame } from './renderer.mjs';

export async function runTui() {
  if (!process.stdin.isTTY) {
    console.error('Interactive TTY required. Try: deez status');
    process.exit(1);
  }

  const state = {
    latestStatus: null,
    bridgeOnline: false,
    eqTick: 0,
    spinTick: 0,
    focusArea: 'main',
    activeView: 'search',
    inputMode: 'normal',
    SEARCH_TYPES: [
      { id: 'track', label: 'TRACKS' },
      { id: 'album', label: 'ALBUMS' },
      { id: 'artist', label: 'ARTISTS' },
      { id: 'playlist', label: 'PLAYLISTS' }
    ],
    searchTypeIdx: 0,
    searchQuery: '',
    mainItems: [],
    mainKind: 'track',
    mainTitle: 'SEARCH',
    mainSelected: 0,
    mainScroll: 0,
    mainNextUrl: null,
    mainBridgeMoreId: null,
    mainSeenKeys: new Set(),
    mainTotalCount: null,
    mainLoadingMore: false,
    userPlaylists: [],
    playlistsLoaded: false,
    sidebarSelected: 0,
    sidebarScroll: 0,
    activePlaylistId: null,
    feedback: 'Ready. [/] Search  [Tab] Filter  [2] Playlists  [f] Flow'
  };

  const render = () => renderFrame(state, render);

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
              : (String(p.title || '').replace(/(?:par|by)\s+.+$/i, '').trim() || p.title);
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
          state.userPlaylists = merged;
          state.playlistsLoaded = true;
        }
      }
    } catch {}
  }

  async function poll() {
    state.eqTick++;
    const wasOnline = state.bridgeOnline;
    try {
      state.latestStatus = await bridgeRequest('GET', '/status', null, 2000);
      state.bridgeOnline = Boolean(state.latestStatus && state.latestStatus.ok);
      if (state.bridgeOnline && !wasOnline) {
        // Effacer proprement le logo SIXEL du splash avant d'afficher le dashboard
        process.stdout.write(C.clearScreen);
      }
      if (state.bridgeOnline && !state.playlistsLoaded) {
        loadUserPlaylists().then(render);
      }
    } catch {
      state.bridgeOnline = false;
      if (!hasAutoStarted() && spawnDeezerBackground()) {
        state.feedback = 'Starting Deezer automatically in the background...';
      }
    }
    render();
  }

  async function sendControl(action, label) {
    try {
      const res = await bridgeRequest('POST', '/control', { action });
      state.feedback = res.ok ? label : `Error: ${res.error || 'failed'}`;
    } catch {
      state.feedback = 'Deezer unreachable.';
    }
    await poll();
  }

  async function maybeLoadMoreItems() {
    if (state.mainLoadingMore || state.mainSelected < state.mainItems.length - 6) return;

    if (state.mainNextUrl) {
      state.mainLoadingMore = true;
      render();
      try {
        const page = await fetchDeezerPage(state.mainNextUrl);
        if (page.items.length > 0) {
          state.mainItems.push(...page.items);
          state.mainNextUrl = page.next;
          state.feedback = `${state.mainItems.length}${state.mainTotalCount ? '/' + state.mainTotalCount : ''} items loaded`;
        } else {
          state.mainNextUrl = null;
        }
      } catch {
        state.mainNextUrl = null;
      } finally {
        state.mainLoadingMore = false;
        render();
      }
      return;
    }

    if (state.mainBridgeMoreId) {
      if (state.mainTotalCount && state.mainItems.length >= state.mainTotalCount) {
        state.mainBridgeMoreId = null;
        return;
      }
      state.mainLoadingMore = true;
      render();
      try {
        const res = await bridgeRequest('GET', `/playlist-tracks?id=${encodeURIComponent(state.mainBridgeMoreId)}&more=1`);
        if (res && res.ok && Array.isArray(res.tracks)) {
          if (typeof res.total === 'number') state.mainTotalCount = res.total;
          let added = 0;
          for (const t of res.tracks) {
            const k = `${(t.title || '').toLowerCase().trim()}|${(t.artist?.name || '').toLowerCase().trim()}`;
            if (!state.mainSeenKeys.has(k)) {
              state.mainSeenKeys.add(k);
              state.mainItems.push(t);
              added++;
            }
          }
          if (added === 0 && !res.hasMore) state.mainBridgeMoreId = null;
          else state.feedback = `Loaded ${state.mainItems.length}${state.mainTotalCount ? ' / ' + state.mainTotalCount : ''} tracks`;
        } else {
          state.mainBridgeMoreId = null;
        }
      } catch {
        state.mainBridgeMoreId = null;
      } finally {
        state.mainLoadingMore = false;
        render();
      }
    }
  }

  async function runSearch(q) {
    const typeObj = state.SEARCH_TYPES[state.searchTypeIdx];
    state.activeView = 'search';
    state.focusArea = 'main';
    state.mainBridgeMoreId = null;
    state.mainSeenKeys = new Set();
    state.feedback = `Searching ${typeObj.label.toLowerCase()} for "${q}"...`;
    render();
    try {
      const page = await searchDeezerPage(typeObj.id, q, 30);
      state.mainKind = typeObj.id;
      state.mainItems = page.items;
      state.mainNextUrl = page.next;
      state.mainTotalCount = page.total;
      state.mainTitle = `SEARCH: ${q.toUpperCase()}`;
      state.mainSelected = 0;
      state.mainScroll = 0;
      state.feedback = page.items.length > 0
        ? `${page.items.length}${page.next ? '+' : ''} results (${typeObj.label}) - Up/Down + Enter`
        : `No results for "${q}"`;
    } catch (err) {
      state.feedback = `Search error: ${err.message}`;
    }
    render();
  }

  async function openPlaylist(pl) {
    state.activeView = 'playlists';
    state.focusArea = 'main';
    state.activePlaylistId = pl.id;
    state.mainNextUrl = null;
    state.mainBridgeMoreId = null;
    state.mainSeenKeys = new Set();
    state.mainTotalCount = null;
    state.mainTitle = `PLAYLIST: ${(pl.title || '').toUpperCase()}`;
    state.feedback = `Loading tracks from "${pl.title}"...`;
    render();

    if (pl.id !== 'loved') {
      try {
        const page = await fetchPublicCollectionPage('playlist', pl.id, 40);
        if (page.items.length > 0) {
          state.mainKind = 'track';
          state.mainItems = page.items;
          state.mainNextUrl = page.next;
          state.mainTotalCount = page.total;
          state.mainSelected = 0;
          state.mainScroll = 0;
          state.feedback = `${page.items.length}${page.total ? ' / ' + page.total : (page.next ? '+' : '')} tracks in "${pl.title}"`;
          render();
          return;
        }
      } catch {}
    }

    try {
      const res = await bridgeRequest('GET', `/playlist-tracks?id=${encodeURIComponent(pl.id)}`);
      if (res && res.ok && Array.isArray(res.tracks) && res.tracks.length > 0) {
        state.mainKind = 'track';
        state.mainItems = [];
        for (const t of res.tracks) {
          const k = `${(t.title || '').toLowerCase().trim()}|${(t.artist?.name || '').toLowerCase().trim()}`;
          if (!state.mainSeenKeys.has(k)) {
            state.mainSeenKeys.add(k);
            state.mainItems.push(t);
          }
        }
        state.mainTotalCount = typeof res.total === 'number' ? res.total : null;
        state.mainBridgeMoreId = (res.hasMore || (state.mainTotalCount && state.mainItems.length < state.mainTotalCount)) ? pl.id : null;
        state.mainSelected = 0;
        state.mainScroll = 0;
        state.feedback = `Loaded ${state.mainItems.length}${state.mainTotalCount ? ' / ' + state.mainTotalCount : ''} tracks from "${pl.title}"`;
        render();
        return;
      }
    } catch {}

    state.feedback = `Could not load tracks for "${pl.title}" (Shift+P to play directly).`;
    render();
  }

  async function activateMainSelection() {
    const item = state.mainItems[state.mainSelected];
    if (!item) return;

    if (state.mainKind === 'track') {
      registerTrackCover(item.title, item.artist?.name, item.album?.cover_medium || item.album?.cover);
      state.feedback = `Playing "${item.title}"...`;
      render();
      try {
        let res;
        if (item.id) {
          res = await bridgeRequest('POST', '/play-track', { trackId: item.id, title: item.title });
        } else {
          res = await bridgeRequest('POST', '/play-row', {
            playlistId: state.activePlaylistId,
            rowIndex: item.rowIndex,
            title: item.title
          });
          if (!res || !res.ok || res.method === 'row-not-found') {
            const matches = await searchDeezer('track', `${item.title} ${item.artist?.name || ''}`);
            if (matches && matches[0]?.id) {
              res = await bridgeRequest('POST', '/play-track', { trackId: matches[0].id, title: item.title });
            }
          }
        }
        state.feedback = res && res.ok ? `Now playing: ${item.title} - ${item.artist?.name || ''}` : `Error: ${res?.error || 'failed'}`;
      } catch {
        state.feedback = 'Deezer unreachable.';
      }
      setTimeout(poll, 1100);
      return;
    }

    state.feedback = `Loading tracks from "${item.title || item.name}"...`;
    render();
    try {
      const page = await fetchPublicCollectionPage(state.mainKind, item.id, 40);
      if (page.items.length > 0) {
        state.mainTitle = `${state.mainKind.toUpperCase()}: ${(item.title || item.name || '').toUpperCase()}`;
        state.mainKind = 'track';
        state.mainItems = page.items;
        state.mainNextUrl = page.next;
        state.mainTotalCount = page.total;
        state.mainSelected = 0;
        state.mainScroll = 0;
        state.feedback = `${page.items.length}${page.next ? '+' : ''} tracks loaded - Enter to play`;
      } else {
        state.feedback = 'No public tracks found.';
      }
    } catch (err) {
      state.feedback = `Load error: ${err.message}`;
    }
    render();
  }

  let isShuttingDown = false;
  const restoreTerminal = () => {
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
    process.stdout.write(C.wrapOn + C.showCursor + C.reset + C.altScreenOff);
  };

  const cleanup = async () => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    clearInterval(timer);
    clearInterval(spinnerTimer);
    restoreTerminal();
    try { await bridgeRequest('POST', '/quit', {}, 1200); } catch {}
    stopDeezerProcessSync();
    process.exit(0);
  };

  // Enter Alternate Screen Buffer (zero scrollback pollution, 100% locked viewport)
  readline.emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdout.write('\x1b]0;deez_\x07' + C.altScreenOn + C.hideCursor + C.clearScreen);

  process.on('SIGINT', () => { cleanup(); });
  process.on('SIGTERM', () => { cleanup(); });
  process.on('SIGHUP', () => { restoreTerminal(); stopDeezerProcessSync(); process.exit(0); });
  process.on('SIGBREAK', () => { restoreTerminal(); stopDeezerProcessSync(); process.exit(0); });
  process.on('exit', () => { if (!isShuttingDown) { restoreTerminal(); stopDeezerProcessSync(); } });
  process.stdout.on('resize', () => {
    process.stdout.write(C.clearScreen);
    render();
  });

  process.stdin.on('keypress', async (str, key) => {
    if (key && key.ctrl && key.name === 'c') { cleanup(); return; }

    if (state.inputMode === 'search') {
      if (key && key.name === 'escape') { state.inputMode = 'normal'; state.feedback = 'Search cancelled.'; render(); return; }
      if (key && key.name === 'tab') { state.searchTypeIdx = (state.searchTypeIdx + 1) % state.SEARCH_TYPES.length; render(); return; }
      if (key && key.name === 'return') {
        const q = state.searchQuery.trim();
        state.inputMode = 'normal';
        if (q) await runSearch(q);
        else render();
        return;
      }
      if (key && key.name === 'backspace') { state.searchQuery = state.searchQuery.slice(0, -1); render(); return; }
      if (str && str.length === 1 && !key?.ctrl && !key?.meta) { state.searchQuery += str; render(); }
      return;
    }

    if (str === 'q') { cleanup(); return; }
    if (str === '/') {
      state.inputMode = 'search';
      state.searchQuery = '';
      state.feedback = 'Type your query (Tab to switch Tracks/Albums/Artists/Playlists)...';
      render();
      return;
    }
    if (key && key.name === 'tab') {
      if (state.activeView === 'search') {
        state.searchTypeIdx = (state.searchTypeIdx + 1) % state.SEARCH_TYPES.length;
        if (state.searchQuery.trim()) await runSearch(state.searchQuery.trim());
        else { state.feedback = `Search filter: ${state.SEARCH_TYPES[state.searchTypeIdx].label}`; render(); }
      } else {
        state.focusArea = state.focusArea === 'sidebar' ? 'main' : 'sidebar';
        render();
      }
      return;
    }
    if (str === '1') { state.activeView = 'search'; state.focusArea = 'main'; render(); return; }
    if (str === '2') {
      state.activeView = 'playlists';
      state.focusArea = (process.stdout.columns || 110) >= 96 ? 'sidebar' : 'main';
      if (!state.playlistsLoaded) await loadUserPlaylists();
      if ((process.stdout.columns || 110) < 96) {
        state.mainKind = 'playlist';
        state.mainTitle = 'MY PLAYLISTS';
        state.mainItems = state.userPlaylists;
        state.mainSelected = 0;
        state.mainScroll = 0;
      }
      render();
      return;
    }
    if (str === 'h') { if ((process.stdout.columns || 110) >= 96) { state.focusArea = 'sidebar'; render(); } return; }
    if (str === 'l') { state.focusArea = 'main'; render(); return; }
    if (str === ' ') { await sendControl('play-pause', 'Play / Pause'); return; }
    if (str === 'n' || (key && key.name === 'right')) { await sendControl('next', 'Next track'); return; }
    if (str === 'p' || (key && key.name === 'left')) {
      if (state.focusArea === 'sidebar' && str === 'p') {
        await loadUserPlaylists();
        state.feedback = `${state.userPlaylists.length} playlists refreshed.`;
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
        state.feedback = res.ok ? (res.visible ? 'Deezer window shown.' : 'Deezer window hidden.') : 'Error.';
      } catch { state.feedback = 'Deezer unreachable.'; }
      render();
      return;
    }
    if (str === 'f') {
      try {
        const res = await bridgeRequest('POST', '/flow', {});
        state.feedback = res.ok ? 'Flow started.' : 'Failed to start Flow.';
      } catch { state.feedback = 'Deezer unreachable.'; }
      setTimeout(poll, 700);
      return;
    }
    if (str === 'P' && state.userPlaylists[state.sidebarSelected]) {
      const pl = state.userPlaylists[state.sidebarSelected];
      try {
        await bridgeRequest('POST', '/play-playlist', { playlistId: pl.id });
        state.feedback = `Playing full playlist "${pl.title}".`;
      } catch { state.feedback = 'Failed to start playlist.'; }
      setTimeout(poll, 900);
      return;
    }

    if (key && key.name === 'up') {
      if (state.focusArea === 'sidebar' && state.userPlaylists.length > 0) state.sidebarSelected = Math.max(0, state.sidebarSelected - 1);
      else if (state.mainItems.length > 0) state.mainSelected = Math.max(0, state.mainSelected - 1);
      render();
      return;
    }
    if (key && key.name === 'down') {
      if (state.focusArea === 'sidebar' && state.userPlaylists.length > 0) state.sidebarSelected = Math.min(state.userPlaylists.length - 1, state.sidebarSelected + 1);
      else if (state.mainItems.length > 0) { state.mainSelected = Math.min(state.mainItems.length - 1, state.mainSelected + 1); maybeLoadMoreItems(); }
      render();
      return;
    }
    if (key && key.name === 'pageup') {
      if (state.focusArea === 'sidebar' && state.userPlaylists.length > 0) state.sidebarSelected = Math.max(0, state.sidebarSelected - 10);
      else if (state.mainItems.length > 0) state.mainSelected = Math.max(0, state.mainSelected - 10);
      render();
      return;
    }
    if (key && key.name === 'pagedown') {
      if (state.focusArea === 'sidebar' && state.userPlaylists.length > 0) state.sidebarSelected = Math.min(state.userPlaylists.length - 1, state.sidebarSelected + 10);
      else if (state.mainItems.length > 0) { state.mainSelected = Math.min(state.mainItems.length - 1, state.mainSelected + 10); maybeLoadMoreItems(); }
      render();
      return;
    }
    if (key && key.name === 'return') {
      if (state.focusArea === 'sidebar' && state.userPlaylists[state.sidebarSelected]) {
        await openPlaylist(state.userPlaylists[state.sidebarSelected]);
      } else if (state.mainItems.length > 0) {
        await activateMainSelection();
      }
    }
  });

  render();
  const spinnerTimer = setInterval(() => {
    if (!state.bridgeOnline) {
      state.spinTick++;
      render();
    }
  }, 120);

  await poll();
  const timer = setInterval(poll, 750);
}
