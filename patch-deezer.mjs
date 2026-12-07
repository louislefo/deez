import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const LOCAL_APP_DATA = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const RESOURCES_DIR = path.join(LOCAL_APP_DATA, 'Programs', 'deezer-desktop', 'resources');
const ASAR_PATH = path.join(RESOURCES_DIR, 'app.asar');
const BACKUP_PATH = path.join(RESOURCES_DIR, 'app.asar.bak');
const PLUGINS_DIR = path.join(LOCAL_APP_DATA, 'DeezMod', 'Data', 'plugins');
const TEMP_DIR = path.join(os.tmpdir(), 'deezer-custom-ux-patch');

const LOADER_CODE = `
;(function initDeezModV8Loader(){
  try {
    const fs = require("node:fs");
    const path = require("node:path");
    const os = require("node:os");
    const http = require("node:http");
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    const dataDir = path.join(localAppData, "DeezMod", "Data");
    const pluginsDir = path.join(dataDir, "plugins");
    const logFile = path.join(dataDir, "deezmod.log");
    const stateFile = path.join(dataDir, "theme-state.json");
    fs.mkdirSync(pluginsDir, { recursive: true });

    const log = (msg) => {
      try { fs.appendFileSync(logFile, "[" + new Date().toISOString() + "] " + msg + "\\n", "utf8"); } catch {}
    };

    const readTheme = () => {
      try {
        if (fs.existsSync(stateFile)) {
          const parsed = JSON.parse(fs.readFileSync(stateFile, "utf8"));
          if (parsed && typeof parsed.theme === "string") return parsed.theme;
        }
      } catch {}
      return "normal";
    };

    const writeTheme = (theme) => {
      try {
        fs.writeFileSync(stateFile, JSON.stringify({ theme }, null, 2), "utf8");
      } catch (err) {
        log("Failed to save theme state: " + err.message);
      }
    };

    let activeDeezerContents = null;
    let mainBrowserWindow = null;
    let keepHidden = process.argv.includes("--deezer-cli-hidden");
    let pendingAutoPlay = null;
    const bridgeState = {
      userId: null,
      track: null,
      player: {
        state: "paused",
        shuffle: false,
        repeatMode: 0,
        volume: null
      }
    };

    // Ecoute passive des evenements IPC natifs de Deezer 8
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
      req.on("end", () => {
        try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
      });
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

    // Pont HTTP local strictement sur 127.0.0.1:47321
    const CLI_BRIDGE_PORT = 47321;
    const server = http.createServer(async (req, res) => {
      try {
        const urlPath = (req.url || "/").split("?")[0];
        if (req.method === "GET" && urlPath === "/status") {
          const live = await queryRendererProgress();
          return sendJson(res, 200, {
            ok: true,
            connected: Boolean(activeDeezerContents && !activeDeezerContents.isDestroyed()),
            theme: readTheme(),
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
          return sendJson(res, 400, { ok: false, error: "Unknown action: " + action });
        }

        if (req.method === "POST" && urlPath === "/play-track") {
          const body = await readBodyJson(req);
          const trackId = String(body.trackId || "").replace(/[^0-9]/g, "");
          const title = String(body.title || "");
          if (!trackId) return sendJson(res, 400, { ok: false, error: "Invalid trackId" });
          if (!activeDeezerContents || activeDeezerContents.isDestroyed()) {
            return sendJson(res, 503, { ok: false, error: "Deezer view not ready" });
          }
          log("CLI play-track -> SPA #/track/" + trackId + " (" + title + ")");
          const result = await activeDeezerContents.executeJavaScript(\`
            (function(id, trackTitle){
              try {
                if (window.__CUX_PLAY_TIMER__) {
                  clearInterval(window.__CUX_PLAY_TIMER__);
                  window.__CUX_PLAY_TIMER__ = null;
                }
                var root0 = document.querySelector("#page_content") || document.querySelector("main") || document.body;
                var prevH1 = (root0 && root0.querySelector("h1") ? root0.querySelector("h1").textContent : "").trim();
                var normTitle = (trackTitle || "").toLowerCase().trim();
                var shortNeedle = normTitle.slice(0, 14);

                window.location.hash = "#/track/" + id;

                var attempts = 0;
                window.__CUX_PLAY_TIMER__ = setInterval(function(){
                  attempts++;
                  if (attempts > 45) {
                    clearInterval(window.__CUX_PLAY_TIMER__);
                    window.__CUX_PLAY_TIMER__ = null;
                    return;
                  }
                  var root = document.querySelector("#page_content") || document.querySelector("main") || document.body;
                  if (!root) return;

                  // Attendre que la nouvelle page soit chargee (titre present ou h1 change)
                  var pageText = (root.textContent || "").toLowerCase();
                  var curH1 = (root.querySelector("h1") ? root.querySelector("h1").textContent : "").trim();
                  var pageReady = shortNeedle
                    ? pageText.includes(shortNeedle)
                    : (curH1 && curH1 !== prevH1) || attempts > 8;
                  if (!pageReady) return;

                  var btns = Array.from(root.querySelectorAll('button[data-testid*="play" i], button[aria-label*="Écouter" i], button[aria-label*="Ecouter" i], button[aria-label*="Lire" i], button[aria-label*="Play" i]'))
                    .filter(function(b){
                      if (b.closest('#page_player, [data-testid="player"], footer, #cux-drawer')) return false;
                      var lbl = (b.getAttribute("aria-label") || b.textContent || "").toLowerCase();
                      if (lbl.includes("pause")) return false;
                      return true;
                    });
                  if (btns.length === 0) return;

                  var chosen = btns[0];
                  if (shortNeedle) {
                    for (var i = 0; i < btns.length; i++) {
                      var row = btns[i].closest('[role="row"], [data-testid*="row"], section, article');
                      if (row && (row.textContent || "").toLowerCase().includes(shortNeedle)) {
                        chosen = btns[i];
                        break;
                      }
                    }
                  }
                  chosen.click();
                  clearInterval(window.__CUX_PLAY_TIMER__);
                  window.__CUX_PLAY_TIMER__ = null;
                  setTimeout(function(){
                    try {
                      if (window.dzPlayer && typeof window.dzPlayer.isPlaying === "function" && !window.dzPlayer.isPlaying()) {
                        if (window.dzPlayer.control && typeof window.dzPlayer.control.play === "function") {
                          window.dzPlayer.control.play();
                        }
                      }
                    } catch {}
                  }, 600);
                }, 200);
                return "spa-hash+wait-ready";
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
                      var ch = after[j];
                      if (ch >= "0" && ch <= "9") id += ch;
                      else break;
                    }
                    if (!id || seen[id]) continue;
                    seen[id] = true;
                    var parIdx = text.toLowerCase().indexOf(" par ");
                    var cleanTitle = parIdx > 0 ? text.slice(0, parIdx).trim() : text;
                    list.push({ id: id, title: cleanTitle || text, type: "playlist" });
                  } else if (href.indexOf("/loved") !== -1 && !seen["loved"]) {
                    seen["loved"] = true;
                    list.unshift({ id: "loved", title: "Coups de coeur", type: "loved" });
                  }
                }
                var uid = null;
                if (window.USER && window.USER.USER_ID) uid = String(window.USER.USER_ID);
                return { userId: uid, playlists: list };
              } catch (e) { return { userId: null, playlists: [], error: e.message }; }
            })();
          \`, true);
          const finalUserId = (data && data.userId) || bridgeState.userId || null;
          return sendJson(res, 200, { ok: true, userId: finalUserId, playlists: (data && data.playlists) || [] });
        }

        if (req.method === "GET" && urlPath === "/playlist-tracks") {
          if (!activeDeezerContents || activeDeezerContents.isDestroyed()) {
            return sendJson(res, 503, { ok: false, error: "Deezer view not ready" });
          }
          const qStr = (req.url || "").split("?")[1] || "";
          const params = new URLSearchParams(qStr);
          const plId = String(params.get("id") || "").trim();
          const loadMore = params.get("more") === "1";
          if (!plId) return sendJson(res, 400, { ok: false, error: "Missing id" });
          const uid = bridgeState.userId || "me";
          const hashTarget = plId === "loved" ? "#/profile/" + uid + "/loved" : "#/playlist/" + plId.replace(/[^0-9]/g, "");
          log("CLI playlist-tracks -> " + hashTarget + (loadMore ? " (more)" : " (init)"));
          const result = await activeDeezerContents.executeJavaScript(\`
            new Promise(function(resolve){
              try {
                var isMore = \${JSON.stringify(loadMore)};
                var findScroller = function() {
                  var cands = [
                    document.querySelector("#page_content"),
                    document.querySelector("main"),
                    document.scrollingElement,
                    document.documentElement
                  ];
                  for (var s = 0; s < cands.length; s++) {
                    var el = cands[s];
                    if (el && el.scrollHeight > el.clientHeight + 40) return el;
                  }
                  return document.scrollingElement || document.documentElement;
                };

                var extractTotal = function(root) {
                  try {
                    var txt = (root ? root.textContent : "").slice(0, 1200).toLowerCase();
                    var words = [" titres", " titre", " tracks", " track", " chansons", " songs"];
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
                    if (r.closest('#page_player, [data-testid="player"], footer, #cux-drawer')) return false;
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
                  if (sc && sc !== document.documentElement && sc !== document.scrollingElement) {
                    sc.scrollTop = prevTop + 850;
                  } else {
                    window.scrollBy(0, 850);
                  }
                  setTimeout(function(){
                    var root = document.querySelector("#page_content") || document.querySelector("main") || document.body;
                    var list = extractRows(root);
                    var newTop = sc ? sc.scrollTop : window.scrollY;
                    resolve({ total: extractTotal(root), tracks: list, scrolled: newTop > prevTop + 5 });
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
                  return !r.closest('#page_player, [data-testid="player"], footer, #cux-drawer');
                }) : [];
                var needle = (targetTitle || "").toLowerCase().trim();
                var chosenRow = null;
                if (needle) {
                  for (var i = 0; i < rows.length; i++) {
                    if ((rows[i].textContent || "").toLowerCase().indexOf(needle) !== -1) {
                      chosenRow = rows[i];
                      break;
                    }
                  }
                }
                if (!chosenRow && targetIdx >= 0 && targetIdx < rows.length) chosenRow = rows[targetIdx];
                if (!chosenRow) return "row-not-found";
                var btn = chosenRow.querySelector('button[data-testid*="play" i], button[aria-label*="Lire" i], button[aria-label*="Écouter" i], button[aria-label*="Play" i], button');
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
          const hashTarget = playlistId === "loved" ? "#/profile/me/loved" : "#/playlist/" + playlistId.replace(/[^0-9]/g, "");
          log("CLI play-playlist -> " + hashTarget);
          const result = await activeDeezerContents.executeJavaScript(\`
            (function(targetHash){
              try {
                if (window.__CUX_PLAY_TIMER__) { clearInterval(window.__CUX_PLAY_TIMER__); window.__CUX_PLAY_TIMER__ = null; }
                window.location.hash = targetHash;
                var attempts = 0;
                window.__CUX_PLAY_TIMER__ = setInterval(function(){
                  attempts++;
                  if (attempts > 40) { clearInterval(window.__CUX_PLAY_TIMER__); window.__CUX_PLAY_TIMER__ = null; return; }
                  var root = document.querySelector("#page_content") || document.querySelector("main") || document.body;
                  if (!root) return;
                  var btns = Array.from(root.querySelectorAll('button[data-testid*="play" i], button[aria-label*="Écouter" i], button[aria-label*="Ecouter" i], button[aria-label*="Lire" i], button[aria-label*="Play" i]'))
                    .filter(function(b){
                      if (b.closest('#page_player, [data-testid="player"], footer, #cux-drawer')) return false;
                      var lbl = (b.getAttribute("aria-label") || b.textContent || "").toLowerCase();
                      return !lbl.includes("pause");
                    });
                  if (btns.length > 0) {
                    btns[0].click();
                    clearInterval(window.__CUX_PLAY_TIMER__);
                    window.__CUX_PLAY_TIMER__ = null;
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
                if (window.dzPlayer && typeof window.dzPlayer.play === "function") {
                  window.dzPlayer.play({ type: "user", id: "flow" });
                  return "dzPlayer";
                }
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

    server.on("error", (err) => log("CLI bridge error: " + err.message));
    server.listen(CLI_BRIDGE_PORT, "127.0.0.1", () => {
      log("CLI bridge listening on http://127.0.0.1:" + CLI_BRIDGE_PORT);
    });

    global.__DEEZMOD_GET_THEME__ = () => readTheme();
    global.__DEEZMOD_SET_THEME__ = (theme) => {
      writeTheme(theme);
      log("Theme switched from menu -> " + theme);
      if (activeDeezerContents && !activeDeezerContents.isDestroyed()) {
        activeDeezerContents.executeJavaScript(
          "window.__CUX_SET_THEME__ && window.__CUX_SET_THEME__(" + JSON.stringify(theme) + ");",
          true
        ).catch((err) => log("Theme apply error: " + (err && err.message ? err.message : String(err))));
      }
    };
    global.__DEEZMOD_OPEN_CUSTOMIZER__ = () => {
      if (activeDeezerContents && !activeDeezerContents.isDestroyed()) {
        activeDeezerContents.executeJavaScript(
          "window.__CUX_OPEN_CUSTOMIZER__ && window.__CUX_OPEN_CUSTOMIZER__();",
          true
        ).catch((err) => log("Open customizer error: " + (err && err.message ? err.message : String(err))));
      }
    };
    global.__DEEZMOD_RELOAD__ = () => {
      if (activeDeezerContents && !activeDeezerContents.isDestroyed()) {
        activeDeezerContents.reload();
      }
    };
    global.__DEEZMOD_OPEN_PLUGINS__ = () => {
      try { external_electron_namespaceObject.shell.openPath(pluginsDir); } catch {}
    };

    log("DeezMod v8 loader initialized (theme=" + readTheme() + ", hidden=" + keepHidden + ")");

    external_electron_namespaceObject.app.on("browser-window-created", (_ev, win) => {
      mainBrowserWindow = win;
      if (keepHidden) {
        win.setSkipTaskbar(true);
        win.hide();
        win.on("show", () => {
          if (keepHidden && !win.isDestroyed()) {
            win.hide();
          }
        });
      }
      win.on("show", () => {
        if (!keepHidden && !win.isDestroyed()) {
          win.setSkipTaskbar(false);
        }
      });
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
      contents.on("before-input-event", (event, input) => {
        if (input.type !== "keyDown") return;
        if (input.control && input.shift && input.key.toLowerCase() === "i") {
          event.preventDefault();
          contents.toggleDevTools();
        } else if (input.control && !input.shift && !input.alt && input.key.toLowerCase() === "r") {
          const url = contents.getURL() || "";
          if (url.includes("deezer.com")) {
            event.preventDefault();
            contents.reload();
          }
        }
      });

      contents.on("dom-ready", () => {
        const url = contents.getURL() || "";
        if (!url.includes("deezer.com")) return;
        activeDeezerContents = contents;

        const initialTheme = readTheme();
        contents.executeJavaScript("window.__CUX_INITIAL_THEME__ = " + JSON.stringify(initialTheme) + ";", true).catch(() => {});

        if (pendingAutoPlay && Date.now() - pendingAutoPlay.ts < 15000) {
          const target = pendingAutoPlay;
          pendingAutoPlay = null;
          contents.executeJavaScript(\`
            (function(target){
              var attempts = 0;
              var timer = setInterval(function(){
                attempts++;
                if (attempts > 40) { clearInterval(timer); return; }
                var root = document.querySelector("#page_content") || document.querySelector("main") || document.body;
                if (!root) return;
                // 1. Chercher un bouton Play principal dans la page (hors barre du bas)
                var candidates = Array.from(root.querySelectorAll('button[data-testid*="play" i], button[aria-label*="Écouter" i], button[aria-label*="Ecouter" i], button[aria-label*="Lire" i], button[aria-label*="Play" i]'))
                  .filter(function(b){ return !b.closest('#page_player, [data-testid="player"], footer'); });
                if (candidates.length > 0) {
                  candidates[0].click();
                  clearInterval(timer);
                  return;
                }
              }, 200);
            })(\${JSON.stringify(target)});
          \`, true).catch((err) => log("Autoplay inject error: " + (err && err.message ? err.message : String(err))));
        }

        let files = [];
        try {
          files = fs.readdirSync(pluginsDir).filter((f) => f.endsWith(".js")).sort();
        } catch (err) {
          log("Failed to read pluginsDir: " + err.message);
          return;
        }
        for (const file of files) {
          const fullPath = path.join(pluginsDir, file);
          try {
            const code = fs.readFileSync(fullPath, "utf8");
            contents.executeJavaScript(code, true)
              .then(() => log("Injected plugin: " + file + " into " + url))
              .catch((err) => log("Error running plugin " + file + ": " + (err && err.message ? err.message : String(err))));
          } catch (err) {
            log("Error reading plugin " + file + ": " + err.message);
          }
        }
      });
    });
  } catch (err) {
    try { console.error("[DeezModV8] Init error:", err); } catch {}
  }
})();
`;

const THEMES_MENU_METHOD = `getThemesMenu(){const current=global.__DEEZMOD_GET_THEME__?global.__DEEZMOD_GET_THEME__():"normal";return new external_electron_namespaceObject.MenuItem({label:"Th\\u00e8mes",submenu:[{label:"Normal (Original)",type:"radio",checked:current==="normal",click:()=>global.__DEEZMOD_SET_THEME__&&global.__DEEZMOD_SET_THEME__("normal")},{label:"Hyper Light (Minimal)",type:"radio",checked:current==="hyper-light",click:()=>global.__DEEZMOD_SET_THEME__&&global.__DEEZMOD_SET_THEME__("hyper-light")},{label:"Terminal (CLI)",type:"radio",checked:current==="terminal",click:()=>global.__DEEZMOD_SET_THEME__&&global.__DEEZMOD_SET_THEME__("terminal")},{type:"separator"},{label:"Personnaliser le th\\u00e8me...",click:()=>global.__DEEZMOD_OPEN_CUSTOMIZER__&&global.__DEEZMOD_OPEN_CUSTOMIZER__()},{type:"separator"},{label:"Recharger (Ctrl+R)",click:()=>global.__DEEZMOD_RELOAD__&&global.__DEEZMOD_RELOAD__()},{label:"Ouvrir le dossier plugins",click:()=>global.__DEEZMOD_OPEN_PLUGINS__&&global.__DEEZMOD_OPEN_PLUGINS__()}]})}`;

function runNpxAsar(args) {
  execFileSync('cmd.exe', ['/c', 'npx', '--yes', '@electron/asar', ...args], {
    stdio: 'inherit'
  });
}

if (!fs.existsSync(ASAR_PATH)) {
  console.error('app.asar introuvable:', ASAR_PATH);
  process.exit(1);
}

if (!fs.existsSync(BACKUP_PATH)) {
  console.log('Creation de la sauvegarde:', BACKUP_PATH);
  fs.copyFileSync(ASAR_PATH, BACKUP_PATH);
} else {
  console.log('Sauvegarde existante conservee:', BACKUP_PATH);
}

if (fs.existsSync(TEMP_DIR)) {
  fs.rmSync(TEMP_DIR, { recursive: true, force: true });
}
fs.mkdirSync(TEMP_DIR, { recursive: true });
console.log('Extraction de app.asar.bak...');
runNpxAsar(['extract', BACKUP_PATH, TEMP_DIR]);

const mainJsPath = path.join(TEMP_DIR, 'build', 'main.js');
let mainJs = fs.readFileSync(mainJsPath, 'utf8');

if (!mainJs.includes('devTools:hasDevTools()')) {
  throw new Error('Motif devTools:hasDevTools() introuvable dans build/main.js');
}
mainJs = mainJs.replace('devTools:hasDevTools()', 'devTools:!0');

if (!mainJs.includes('"yes"===process.env.DZ_DISABLE_UPDATE')) {
  throw new Error('Motif DZ_DISABLE_UPDATE introuvable dans build/main.js');
}
mainJs = mainJs.replace('"yes"===process.env.DZ_DISABLE_UPDATE', '!0');

const helpMenuCall = 'this.getHelpMenu()';
if (!mainJs.includes(helpMenuCall)) {
  throw new Error('Motif this.getHelpMenu() introuvable dans build/main.js');
}
mainJs = mainJs.replace(helpMenuCall, 'this.getHelpMenu(),this.getThemesMenu()');

const helpMenuDefRegex = /(getHelpMenu\(\)\{return new external_electron_namespaceObject\.MenuItem\(\{label:i18n_t\("menu_help_label"\),role:"help",submenu:\[this\.menu\.getItemOptions\(MenuItemType\.Version\),this\.menu\.getItemOptions\(MenuItemType\.Features\)\]\}\)\})/;
if (!helpMenuDefRegex.test(mainJs)) {
  throw new Error('Definition getHelpMenu() introuvable dans build/main.js');
}
mainJs = mainJs.replace(helpMenuDefRegex, `$1${THEMES_MENU_METHOD}`);

const exportMarker = 'module.exports=__webpack_exports__';
const idx = mainJs.lastIndexOf(exportMarker);
if (idx === -1) {
  throw new Error('Motif module.exports=__webpack_exports__ introuvable dans build/main.js');
}
mainJs = mainJs.slice(0, idx) + LOADER_CODE + mainJs.slice(idx);

fs.writeFileSync(mainJsPath, mainJs, 'utf8');

console.log('Verification syntaxique de build/main.js...');
execFileSync(process.execPath, ['--check', mainJsPath], { stdio: 'inherit' });

const newAsarPath = path.join(RESOURCES_DIR, 'app.asar.new');
if (fs.existsSync(newAsarPath)) fs.unlinkSync(newAsarPath);

console.log('Recompilation de app.asar...');
runNpxAsar(['pack', TEMP_DIR, newAsarPath]);

fs.renameSync(newAsarPath, ASAR_PATH);
fs.mkdirSync(PLUGINS_DIR, { recursive: true });
fs.rmSync(TEMP_DIR, { recursive: true, force: true });

console.log('Patch DeezMod v8 (menu Themes + pont CLI 127.0.0.1:47321) applique avec succes.');
console.log('Dossier plugins:', PLUGINS_DIR);
