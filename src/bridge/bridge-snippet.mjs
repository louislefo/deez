import { BRIDGE_PORT, HIDDEN_FLAG } from '../config/constants.mjs';

export function buildBridgeSnippet() {
  return `
;(function initDeezCliBridge(){
  try {
    const fs = require("node:fs");
    const path = require("node:path");
    const os = require("node:os");
    const http = require("node:http");

    const dataDir = process.platform === "win32"
      ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "deez")
      : path.join(os.homedir(), ".local", "share", "deez");
    const logFile = path.join(dataDir, "bridge.log");
    fs.mkdirSync(dataDir, { recursive: true });

    const log = (msg) => {
      try { fs.appendFileSync(logFile, "[" + new Date().toISOString() + "] " + msg + "\\n", "utf8"); } catch {}
    };

    let activeDeezerContents = null;
    let mainBrowserWindow = null;
    let keepHidden = process.argv.includes(${JSON.stringify(HIDDEN_FLAG)});

    const bridgeState = {
      userId: null,
      track: null,
      player: { state: "paused", shuffle: false, repeatMode: 0, volume: null }
    };

    external_electron_namespaceObject.ipcMain.on("shell-user-updated", (_ev, userData) => {
      if (userData && typeof userData === "object") {
        const uid = userData.id || userData.USER_ID || userData.userId || null;
        if (uid) bridgeState.userId = String(uid);
      }
    });
    external_electron_namespaceObject.ipcMain.on("shell-player-track", (_ev, track, player) => {
      if (track && typeof track === "object") bridgeState.track = Object.assign({}, bridgeState.track || {}, track);
      if (player && typeof player === "object") bridgeState.player = Object.assign({}, bridgeState.player, player);
    });
    external_electron_namespaceObject.ipcMain.on("shell-player-state", (_ev, state) => {
      if (typeof state === "string") bridgeState.player.state = state;
    });
    external_electron_namespaceObject.ipcMain.on("shell-player-info", (_ev, player) => {
      if (player && typeof player === "object") bridgeState.player = Object.assign({}, bridgeState.player, player);
    });

    const readBodyJson = (req) => new Promise((resolve) => {
      let raw = "";
      req.on("data", (chunk) => { raw += chunk; if (raw.length > 65536) raw = raw.slice(0, 65536); });
      req.on("end", () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); } });
      req.on("error", () => resolve({}));
    });

    const sendJson = (res, code, data) => {
      res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(data));
    };

    const queryRendererProgress = async () => {
      if (!activeDeezerContents || activeDeezerContents.isDestroyed()) return null;
      try {
        return await activeDeezerContents.executeJavaScript(\`
          (function(){
            try {
              var out = { elapsed: null, duration: null, title: null, artist: null, playing: null };
              if (window.dzPlayer) {
                if (typeof window.dzPlayer.getPosition === "function") out.elapsed = Math.floor(window.dzPlayer.getPosition() || 0);
                if (typeof window.dzPlayer.getDuration === "function") out.duration = Math.floor(window.dzPlayer.getDuration() || 0);
                if (typeof window.dzPlayer.isPlaying === "function") out.playing = Boolean(window.dzPlayer.isPlaying());
                if (typeof window.dzPlayer.getCurrentSong === "function") {
                  var s = window.dzPlayer.getCurrentSong();
                  if (s) {
                    out.title = s.SNG_TITLE || s.TITLE || null;
                    out.artist = s.ART_NAME || null;
                  }
                }
              }
              if (out.elapsed === null) {
                var eEl = document.querySelector('[data-testid="elapsed_time"]');
                var rEl = document.querySelector('[data-testid="remaining_time"]');
                if (eEl) out.elapsedText = (eEl.textContent || "").trim();
                if (rEl) out.durationText = (rEl.textContent || "").trim();
              }
              return out;
            } catch (e) { return null; }
          })();
        \`, true);
      } catch {
        return null;
      }
    };

    const server = http.createServer(async (req, res) => {
      try {
        const urlPath = (req.url || "/").split("?")[0];

        if (req.method === "GET" && urlPath === "/status") {
          const live = await queryRendererProgress();
          return sendJson(res, 200, {
            ok: true,
            connected: Boolean(activeDeezerContents && !activeDeezerContents.isDestroyed()),
            track: bridgeState.track,
            player: bridgeState.player,
            live
          });
        }

        if (req.method === "POST" && urlPath === "/control") {
          const body = await readBodyJson(req);
          const action = String(body.action || "");
          if (!activeDeezerContents || activeDeezerContents.isDestroyed()) {
            return sendJson(res, 503, { ok: false, error: "Deezer view not ready" });
          }
          if (["play", "pause", "play-pause", "stop", "next", "prev"].includes(action)) {
            activeDeezerContents.send("channel-player-media-control", action);
            if (action === "play") bridgeState.player.state = "playing";
            if (action === "pause") bridgeState.player.state = "paused";
            if (action === "play-pause") bridgeState.player.state = bridgeState.player.state === "playing" ? "paused" : "playing";
            return sendJson(res, 200, { ok: true, action });
          }
          if (action === "vol-up") {
            activeDeezerContents.send("channel-player-volume-update", 1);
            return sendJson(res, 200, { ok: true, action });
          }
          if (action === "vol-down") {
            activeDeezerContents.send("channel-player-volume-update", -1);
            return sendJson(res, 200, { ok: true, action });
          }
          if (action === "shuffle") {
            const nextVal = !bridgeState.player.shuffle;
            bridgeState.player.shuffle = nextVal;
            activeDeezerContents.send("channel-player-shuffle-update", nextVal);
            return sendJson(res, 200, { ok: true, action, shuffle: nextVal });
          }
          if (action === "repeat") {
            const nextMode = ((Number(bridgeState.player.repeatMode) || 0) + 1) % 3;
            bridgeState.player.repeatMode = nextMode;
            activeDeezerContents.send("channel-player-repeat-mode-update", nextMode);
            return sendJson(res, 200, { ok: true, action, repeatMode: nextMode });
          }
          return sendJson(res, 400, { ok: false, error: "Unknown action" });
        }

        if (req.method === "POST" && urlPath === "/play-track") {
          const body = await readBodyJson(req);
          const trackId = String(body.trackId || "").replace(/[^0-9]/g, "");
          const title = String(body.title || "");
          if (!trackId) return sendJson(res, 400, { ok: false, error: "Invalid trackId" });
          if (!activeDeezerContents || activeDeezerContents.isDestroyed()) {
            return sendJson(res, 503, { ok: false, error: "Deezer view not ready" });
          }
          const result = await activeDeezerContents.executeJavaScript(\`
            (function(id, trackTitle){
              try {
                if (window.__DEEZ_PLAY_TIMER__) { clearInterval(window.__DEEZ_PLAY_TIMER__); window.__DEEZ_PLAY_TIMER__ = null; }
                var root0 = document.querySelector("#page_content") || document.querySelector("main") || document.body;
                var prevH1 = (root0 && root0.querySelector("h1") ? root0.querySelector("h1").textContent : "").trim();
                var shortNeedle = (trackTitle || "").toLowerCase().trim().slice(0, 14);

                window.location.hash = "#/track/" + id;

                var attempts = 0;
                window.__DEEZ_PLAY_TIMER__ = setInterval(function(){
                  attempts++;
                  if (attempts > 45) { clearInterval(window.__DEEZ_PLAY_TIMER__); window.__DEEZ_PLAY_TIMER__ = null; return; }
                  var root = document.querySelector("#page_content") || document.querySelector("main") || document.body;
                  if (!root) return;
                  var pageText = (root.textContent || "").toLowerCase();
                  var curH1 = (root.querySelector("h1") ? root.querySelector("h1").textContent : "").trim();
                  var pageReady = shortNeedle ? pageText.indexOf(shortNeedle) !== -1 : ((curH1 && curH1 !== prevH1) || attempts > 8);
                  if (!pageReady) return;

                  var btns = Array.from(root.querySelectorAll('button[data-testid*="play" i], button[aria-label*="Play" i], button[aria-label*="Listen" i], button[aria-label*="Écouter" i], button[aria-label*="Ecouter" i], button[aria-label*="Lire" i], button[aria-label*="Abspielen" i], button[aria-label*="Reproducir" i]'))
                    .filter(function(b){
                      if (b.closest('#page_player, [data-testid="player"], footer')) return false;
                      var lbl = (b.getAttribute("aria-label") || b.textContent || "").toLowerCase();
                      return lbl.indexOf("pause") === -1;
                    });
                  if (btns.length === 0) return;

                  var chosen = btns[0];
                  if (shortNeedle) {
                    for (var i = 0; i < btns.length; i++) {
                      var row = btns[i].closest('[role="row"], [data-testid*="row"], section, article');
                      if (row && (row.textContent || "").toLowerCase().indexOf(shortNeedle) !== -1) { chosen = btns[i]; break; }
                    }
                  }
                  chosen.click();
                  clearInterval(window.__DEEZ_PLAY_TIMER__);
                  window.__DEEZ_PLAY_TIMER__ = null;
                  setTimeout(function(){
                    try {
                      if (window.dzPlayer && typeof window.dzPlayer.isPlaying === "function" && !window.dzPlayer.isPlaying()) {
                        if (window.dzPlayer.control && typeof window.dzPlayer.control.play === "function") window.dzPlayer.control.play();
                      }
                    } catch {}
                  }, 600);
                }, 200);
                return "spa-hash+autoplay";
              } catch (e) { return "error:" + e.message; }
            })(\${JSON.stringify(trackId)}, \${JSON.stringify(title)});
          \`, true);
          return sendJson(res, 200, { ok: true, trackId, method: result });
        }

        if (req.method === "GET" && urlPath === "/playlists") {
          if (!activeDeezerContents || activeDeezerContents.isDestroyed()) {
            return sendJson(res, 503, { ok: false, error: "Deezer view not ready" });
          }
          const data = await activeDeezerContents.executeJavaScript(\`
            (function(){
              try {
                var seen = {};
                var list = [];
                var links = Array.from(document.querySelectorAll('a[href*="playlist"], a[href*="loved"]'));
                for (var i = 0; i < links.length; i++) {
                  var href = links[i].getAttribute("href") || "";
                  var text = (links[i].textContent || "").split(String.fromCharCode(10)).join(" ").trim();
                  if (!text || text.length > 80) continue;
                  var pIdx = href.indexOf("/playlist/");
                  if (pIdx !== -1) {
                    var after = href.slice(pIdx + 10);
                    var id = "";
                    for (var j = 0; j < after.length; j++) {
                      if (after[j] >= "0" && after[j] <= "9") id += after[j];
                      else break;
                    }
                    if (!id || seen[id]) continue;
                    seen[id] = true;
                    list.push({ id: id, title: text, type: "playlist" });
                  } else if (href.indexOf("/loved") !== -1 && !seen["loved"]) {
                    seen["loved"] = true;
                    list.unshift({ id: "loved", title: "Favorites", type: "loved" });
                  }
                }
                var uid = (window.USER && window.USER.USER_ID) ? String(window.USER.USER_ID) : null;
                return { userId: uid, playlists: list };
              } catch (e) { return { userId: null, playlists: [] }; }
            })();
          \`, true);
          const finalUserId = (data && data.userId) || bridgeState.userId || null;
          return sendJson(res, 200, { ok: true, userId: finalUserId, playlists: (data && data.playlists) || [] });
        }

        if (req.method === "GET" && urlPath === "/playlist-tracks") {
          if (!activeDeezerContents || activeDeezerContents.isDestroyed()) {
            return sendJson(res, 503, { ok: false, error: "Deezer view not ready" });
          }
          const params = new URLSearchParams((req.url || "").split("?")[1] || "");
          const plId = String(params.get("id") || "").trim();
          const loadMore = params.get("more") === "1";
          if (!plId) return sendJson(res, 400, { ok: false, error: "Missing id" });
          const uid = bridgeState.userId || "me";
          const hashTarget = plId === "loved" ? "#/profile/" + uid + "/loved" : "#/playlist/" + plId.replace(/[^0-9]/g, "");

          const result = await activeDeezerContents.executeJavaScript(\`
            new Promise(function(resolve){
              try {
                var isMore = \${JSON.stringify(loadMore)};
                var findScroller = function() {
                  var cands = [document.querySelector("#page_content"), document.querySelector("main"), document.scrollingElement, document.documentElement];
                  for (var s = 0; s < cands.length; s++) {
                    if (cands[s] && cands[s].scrollHeight > cands[s].clientHeight + 40) return cands[s];
                  }
                  return document.scrollingElement || document.documentElement;
                };
                var extractTotal = function(root) {
                  try {
                    var txt = (root ? root.textContent : "").slice(0, 1200).toLowerCase();
                    var words = [" tracks", " track", " titres", " titre", " songs", " chansons", " titel", " canciones"];
                    for (var w = 0; w < words.length; w++) {
                      var idx = txt.indexOf(words[w]);
                      if (idx > 0) {
                        var left = txt.slice(Math.max(0, idx - 12), idx).trim();
                        var numStr = "";
                        for (var k = left.length - 1; k >= 0; k--) {
                          var c = left[k];
                          if (c >= "0" && c <= "9") numStr = c + numStr;
                          else if (c === " " || c === "," || c === "." || c === String.fromCharCode(160) || c === String.fromCharCode(8239)) continue;
                          else break;
                        }
                        var parsed = parseInt(numStr, 10);
                        if (!isNaN(parsed) && parsed > 0) return parsed;
                      }
                    }
                  } catch {}
                  return null;
                };
                var extractRows = function(root) {
                  var rows = root ? Array.from(root.querySelectorAll('[data-testid="track_row"], [role="row"]')).filter(function(r){
                    if (r.closest('#page_player, [data-testid="player"], footer')) return false;
                    return Boolean(r.querySelector('[data-testid="title"], a[href*="/track/"], a[href*="/album/"], span[itemprop="name"]'));
                  }) : [];
                  var out = [];
                  for (var i = 0; i < rows.length; i++) {
                    var row = rows[i];
                    var titleEl = row.querySelector('[data-testid="title"]') || row.querySelector('a[href*="/track/"]') || row.querySelector('span[itemprop="name"]');
                    var artistEl = row.querySelector('[data-testid="artist"]') || row.querySelector('a[href*="/artist/"]');
                    var albumEl = row.querySelector('[data-testid="album"]') || row.querySelector('a[href*="/album/"]');
                    var durEl = row.querySelector('[data-testid="duration"]');
                    var titleTxt = titleEl ? (titleEl.textContent || "").trim() : "";
                    if (!titleTxt) continue;
                    var trackId = null;
                    var tLink = row.querySelector('a[href*="/track/"]');
                    if (tLink) {
                      var h = tLink.getAttribute("href") || "";
                      var ti = h.indexOf("/track/");
                      if (ti !== -1) {
                        var rest = h.slice(ti + 7);
                        var digits = "";
                        for (var k = 0; k < rest.length; k++) {
                          if (rest[k] >= "0" && rest[k] <= "9") digits += rest[k];
                          else break;
                        }
                        if (digits) trackId = digits;
                      }
                    }
                    out.push({
                      id: trackId,
                      rowIndex: i,
                      title: titleTxt,
                      artist: { name: artistEl ? (artistEl.textContent || "").trim() : "" },
                      album: { title: albumEl ? (albumEl.textContent || "").trim() : "" },
                      durationText: durEl ? (durEl.textContent || "").trim() : ""
                    });
                  }
                  return out;
                };

                if (isMore) {
                  var sc = findScroller();
                  var prevTop = sc ? sc.scrollTop : window.scrollY;
                  if (sc && sc !== document.documentElement && sc !== document.scrollingElement) sc.scrollTop = prevTop + 850;
                  else window.scrollBy(0, 850);
                  setTimeout(function(){
                    var root = document.querySelector("#page_content") || document.querySelector("main") || document.body;
                    var newTop = sc ? sc.scrollTop : window.scrollY;
                    resolve({ total: extractTotal(root), tracks: extractRows(root), scrolled: newTop > prevTop + 5 });
                  }, 380);
                  return;
                }

                if (\${JSON.stringify(plId)} === "loved") {
                  var lovedLink = document.querySelector('a[href*="/loved"]');
                  if (lovedLink) lovedLink.click();
                  else window.location.hash = \${JSON.stringify(hashTarget)};
                } else {
                  var plLink = document.querySelector('a[href*="/playlist/' + \${JSON.stringify(plId)} + '"]');
                  if (plLink) plLink.click();
                  else if (window.location.hash !== \${JSON.stringify(hashTarget)}) window.location.hash = \${JSON.stringify(hashTarget)};
                }

                var tries = 0;
                var timer = setInterval(function(){
                  tries++;
                  var root = document.querySelector("#page_content") || document.querySelector("main") || document.body;
                  var list = extractRows(root);
                  if (list.length > 0 || tries >= 18) {
                    clearInterval(timer);
                    var sc0 = findScroller();
                    if (sc0) sc0.scrollTop = 0;
                    resolve({ total: extractTotal(root), tracks: list, scrolled: true });
                  }
                }, 180);
              } catch (e) { resolve({ total: null, tracks: [], scrolled: false }); }
            });
          \`, true);
          const tracks = (result && Array.isArray(result.tracks)) ? result.tracks : [];
          const total = (result && typeof result.total === "number") ? result.total : null;
          const hasMore = total ? tracks.length < total : Boolean(result && result.scrolled && tracks.length > 0);
          return sendJson(res, 200, { ok: true, playlistId: plId, total, hasMore, tracks });
        }

        if (req.method === "POST" && urlPath === "/play-row") {
          const body = await readBodyJson(req);
          const title = String(body.title || "").trim();
          const rowIndex = Number(body.rowIndex);
          if (!activeDeezerContents || activeDeezerContents.isDestroyed()) {
            return sendJson(res, 503, { ok: false, error: "Deezer view not ready" });
          }
          const result = await activeDeezerContents.executeJavaScript(\`
            (function(targetTitle, targetIdx){
              try {
                var root = document.querySelector("#page_content") || document.querySelector("main") || document.body;
                var rows = root ? Array.from(root.querySelectorAll('[data-testid="track_row"], [role="row"]')).filter(function(r){
                  return !r.closest('#page_player, [data-testid="player"], footer');
                }) : [];
                var needle = (targetTitle || "").toLowerCase().trim();
                var chosenRow = null;
                if (needle) {
                  for (var i = 0; i < rows.length; i++) {
                    if ((rows[i].textContent || "").toLowerCase().indexOf(needle) !== -1) { chosenRow = rows[i]; break; }
                  }
                }
                if (!chosenRow && targetIdx >= 0 && targetIdx < rows.length) chosenRow = rows[targetIdx];
                if (!chosenRow) return "row-not-found";
                var btn = chosenRow.querySelector('button[data-testid*="play" i], button[aria-label*="Play" i], button[aria-label*="Lire" i], button[aria-label*="Écouter" i], button');
                if (btn) { btn.click(); return "row-clicked"; }
                chosenRow.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
                return "row-dblclick";
              } catch (e) { return "error:" + e.message; }
            })(\${JSON.stringify(title)}, \${JSON.stringify(Number.isFinite(rowIndex) ? rowIndex : -1)});
          \`, true);
          return sendJson(res, 200, { ok: true, method: result });
        }

        if (req.method === "POST" && urlPath === "/play-playlist") {
          const body = await readBodyJson(req);
          const playlistId = String(body.playlistId || "").trim();
          if (!playlistId) return sendJson(res, 400, { ok: false, error: "Invalid playlistId" });
          if (!activeDeezerContents || activeDeezerContents.isDestroyed()) {
            return sendJson(res, 503, { ok: false, error: "Deezer view not ready" });
          }
          const uid = bridgeState.userId || "me";
          const hashTarget = playlistId === "loved" ? "#/profile/" + uid + "/loved" : "#/playlist/" + playlistId.replace(/[^0-9]/g, "");
          const result = await activeDeezerContents.executeJavaScript(\`
            (function(targetHash){
              try {
                if (window.__DEEZ_PLAY_TIMER__) { clearInterval(window.__DEEZ_PLAY_TIMER__); window.__DEEZ_PLAY_TIMER__ = null; }
                window.location.hash = targetHash;
                var attempts = 0;
                window.__DEEZ_PLAY_TIMER__ = setInterval(function(){
                  attempts++;
                  if (attempts > 40) { clearInterval(window.__DEEZ_PLAY_TIMER__); window.__DEEZ_PLAY_TIMER__ = null; return; }
                  var root = document.querySelector("#page_content") || document.querySelector("main") || document.body;
                  if (!root) return;
                  var btns = Array.from(root.querySelectorAll('button[data-testid*="play" i], button[aria-label*="Play" i], button[aria-label*="Listen" i], button[aria-label*="Écouter" i], button[aria-label*="Lire" i]'))
                    .filter(function(b){
                      if (b.closest('#page_player, [data-testid="player"], footer')) return false;
                      var lbl = (b.getAttribute("aria-label") || b.textContent || "").toLowerCase();
                      return lbl.indexOf("pause") === -1;
                    });
                  if (btns.length > 0) {
                    btns[0].click();
                    clearInterval(window.__DEEZ_PLAY_TIMER__);
                    window.__DEEZ_PLAY_TIMER__ = null;
                  }
                }, 220);
                return "playlist-autoplay";
              } catch (e) { return "error:" + e.message; }
            })(\${JSON.stringify(hashTarget)});
          \`, true);
          return sendJson(res, 200, { ok: true, playlistId, method: result });
        }

        if (req.method === "POST" && urlPath === "/flow") {
          if (!activeDeezerContents || activeDeezerContents.isDestroyed()) {
            return sendJson(res, 503, { ok: false, error: "Deezer view not ready" });
          }
          const result = await activeDeezerContents.executeJavaScript(\`
            (function(){
              try {
                var btn = document.querySelector('[data-testid*="flow" i] button, button[aria-label*="Flow" i]');
                if (btn) { btn.click(); return "button"; }
                var link = document.querySelector('a[href*="/flow"]');
                if (link) { link.click(); return "link"; }
                return "not-found";
              } catch (e) { return "error:" + e.message; }
            })();
          \`, true);
          return sendJson(res, 200, { ok: true, method: result });
        }

        if (req.method === "POST" && urlPath === "/toggle-window") {
          if (!mainBrowserWindow || mainBrowserWindow.isDestroyed()) {
            return sendJson(res, 503, { ok: false, error: "Window not ready" });
          }
          if (mainBrowserWindow.isVisible()) {
            keepHidden = true;
            mainBrowserWindow.hide();
            return sendJson(res, 200, { ok: true, visible: false });
          } else {
            keepHidden = false;
            mainBrowserWindow.setSkipTaskbar(false);
            mainBrowserWindow.show();
            mainBrowserWindow.focus();
            return sendJson(res, 200, { ok: true, visible: true });
          }
        }

        if (req.method === "POST" && urlPath === "/quit") {
          try {
            if (activeDeezerContents && !activeDeezerContents.isDestroyed()) {
              activeDeezerContents.send("channel-player-media-control", "pause");
            }
          } catch {}
          sendJson(res, 200, { ok: true, quitting: true });
          setTimeout(() => {
            try { external_electron_namespaceObject.app.exit(0); } catch { process.exit(0); }
          }, 120);
          return;
        }

        sendJson(res, 404, { ok: false, error: "Not found" });
      } catch (err) {
        sendJson(res, 500, { ok: false, error: err && err.message ? err.message : String(err) });
      }
    });

    server.on("error", (err) => log("Bridge error: " + err.message));
    server.listen(${BRIDGE_PORT}, "127.0.0.1", () => {
      log("deez_ bridge listening on http://127.0.0.1:${BRIDGE_PORT} (hidden=" + keepHidden + ")");
    });

    external_electron_namespaceObject.app.on("browser-window-created", (_ev, win) => {
      mainBrowserWindow = win;
      if (keepHidden) {
        win.setSkipTaskbar(true);
        win.hide();
        win.on("show", () => { if (keepHidden && !win.isDestroyed()) win.hide(); });
      }
      win.on("show", () => { if (!keepHidden && !win.isDestroyed()) win.setSkipTaskbar(false); });
    });

    // Mode economie memoire en arriere-plan : bloquer images, polices et trackers tant que la fenetre est cachee
    external_electron_namespaceObject.app.whenReady().then(() => {
      try {
        const ses = external_electron_namespaceObject.session.defaultSession;
        const blockedHosts = ["googletagmanager.com", "google-analytics.com", "doubleclick.net", "facebook.net", "sentry.io", "datadoghq.com"];
        ses.webRequest.onBeforeRequest((details, callback) => {
          if (!keepHidden) return callback({});
          const rType = details.resourceType;
          if (rType === "image" || rType === "font") {
            return callback({ cancel: true });
          }
          const urlLower = (details.url || "").toLowerCase();
          for (let i = 0; i < blockedHosts.length; i++) {
            if (urlLower.indexOf(blockedHosts[i]) !== -1) {
              return callback({ cancel: true });
            }
          }
          callback({});
        });
      } catch (err) {
        log("Memory saver hook error: " + err.message);
      }
    });

    external_electron_namespaceObject.app.on("second-instance", () => {
      keepHidden = false;
      if (mainBrowserWindow && !mainBrowserWindow.isDestroyed()) {
        mainBrowserWindow.setSkipTaskbar(false);
        mainBrowserWindow.show();
        mainBrowserWindow.focus();
      }
    });

    external_electron_namespaceObject.app.on("web-contents-created", (_ev, contents) => {
      contents.on("dom-ready", () => {
        const url = contents.getURL() || "";
        if (url.indexOf("deezer.com") !== -1) {
          activeDeezerContents = contents;
        }
      });
    });
  } catch (err) {
    try { console.error("[deez_ bridge] Init error:", err); } catch {}
  }
})();
`;
}
