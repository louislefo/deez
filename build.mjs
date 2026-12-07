import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ROOT = process.cwd();
const STYLES_DIR = path.join(ROOT, 'src', 'styles');
const SCRIPTS_DIR = path.join(ROOT, 'src', 'scripts');
const DIST_DIR = path.join(ROOT, 'dist');
const PLUGIN_FILENAME = 'custom-ux.js';

const DEEZMOD_PLUGINS_DIR = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'DeezMod',
  'Data',
  'plugins'
);

const SCRIPT_ORDER = ['config.js', 'dom-cleaner.js', 'theme-engine.js', 'customizer-ui.js', 'shortcuts.js', 'main.js'];

function readFileSafe(filePath) {
  if (!fs.existsSync(filePath)) return '';
  return fs.readFileSync(filePath, 'utf8');
}

function escapeTemplateLiteral(str) {
  return str
    .replace(/\\/g, '\\\\')
    .replace(/`/g, '\\`')
    .replace(/\$\{/g, '\\${');
}

function build() {
  const globalCleanupCss = readFileSafe(path.join(STYLES_DIR, 'global-cleanup.css'));
  const customizerCss = readFileSafe(path.join(STYLES_DIR, 'customizer.css'));
  const hyperLightCss = readFileSafe(path.join(STYLES_DIR, 'theme-hyper-light.css'));
  const terminalCss = readFileSafe(path.join(STYLES_DIR, 'theme-terminal.css'));

  const combinedJs = SCRIPT_ORDER
    .map((file) => {
      const fullPath = path.join(SCRIPTS_DIR, file);
      if (!fs.existsSync(fullPath)) return '';
      return `  // === ${file} ===\n${fs.readFileSync(fullPath, 'utf8').trim()}`;
    })
    .filter(Boolean)
    .join('\n\n');

  const bundle = `// ==UserScript==
// @name         Deezer Custom UX
// @namespace    local.deezer-custom-ux
// @version      0.3.0
// @description  Themes Normal, Hyper Light (minimal) et Terminal + personnalisation complete pour Deezer Desktop
// @match        https://*.deezer.com/*
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  if (window.__DEEZER_CUSTOM_UX_LOADED__) {
    return;
  }
  window.__DEEZER_CUSTOM_UX_LOADED__ = true;

  const GLOBAL_CLEANUP_CSS = \`
${escapeTemplateLiteral(globalCleanupCss.trim())}
\`;

  const CUSTOMIZER_CSS = \`
${escapeTemplateLiteral(customizerCss.trim())}
\`;

  const THEME_STYLES = {
    'normal': '',
    'hyper-light': \`
${escapeTemplateLiteral(hyperLightCss.trim())}
\`,
    'terminal': \`
${escapeTemplateLiteral(terminalCss.trim())}
\`
  };

${combinedJs}
})();
`;

  fs.mkdirSync(DIST_DIR, { recursive: true });
  const distPath = path.join(DIST_DIR, PLUGIN_FILENAME);
  fs.writeFileSync(distPath, bundle, 'utf8');

  const timestamp = new Date().toLocaleTimeString('fr-FR');
  console.log(`[${timestamp}] Build OK -> ${distPath}`);

  if (fs.existsSync(DEEZMOD_PLUGINS_DIR)) {
    const targetPath = path.join(DEEZMOD_PLUGINS_DIR, PLUGIN_FILENAME);
    fs.writeFileSync(targetPath, bundle, 'utf8');
    console.log(`[${timestamp}] Deploye -> ${targetPath}`);
  } else {
    console.log(`[${timestamp}] Dossier DeezMod introuvable (${DEEZMOD_PLUGINS_DIR}).`);
  }
}

build();

if (process.argv.includes('--watch')) {
  console.log('Mode watch actif sur src/ ... (Ctrl+C pour quitter)');
  let timeout = null;
  fs.watch(path.join(ROOT, 'src'), { recursive: true }, (_event, filename) => {
    clearTimeout(timeout);
    timeout = setTimeout(() => {
      try {
        console.log(`Modification detectee: ${filename || 'src'}`);
        build();
      } catch (err) {
        console.error('Erreur de build:', err);
      }
    }, 100);
  });
}
