import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { resolveDeezerInstallation } from '../config/deezer-paths.mjs';
import { stopDeezerProcessSync } from '../api/bridge-client.mjs';
import { buildBridgeSnippet } from './bridge-snippet.mjs';

function runAsar(args) {
  if (process.platform === 'win32') {
    execFileSync('cmd.exe', ['/c', 'npx', '--yes', '@electron/asar', ...args], { stdio: 'inherit' });
  } else {
    execFileSync('npx', ['--yes', '@electron/asar', ...args], { stdio: 'inherit' });
  }
}

export function patchDeezerDesktop() {
  const install = resolveDeezerInstallation();
  if (!install) {
    throw new Error(
      'Deezer Desktop installation not found. Install Deezer Desktop (standalone installer) or set DEEZ_DEEZER_PATH.'
    );
  }

  console.log('Detected Deezer Desktop:', install.installDir);
  stopDeezerProcessSync();

  if (!fs.existsSync(install.backupPath)) {
    console.log('Creating original backup:', install.backupPath);
    fs.copyFileSync(install.asarPath, install.backupPath);
  } else {
    console.log('Keeping existing original backup:', install.backupPath);
  }

  const tempDir = path.join(os.tmpdir(), 'deez-bridge-patch');
  if (fs.existsSync(tempDir)) fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });

  console.log('Extracting app.asar.bak...');
  runAsar(['extract', install.backupPath, tempDir]);

  const mainJsPath = path.join(tempDir, 'build', 'main.js');
  if (!fs.existsSync(mainJsPath)) {
    throw new Error(`Unsupported Deezer Desktop layout (missing build/main.js in ${install.asarPath})`);
  }

  let mainJs = fs.readFileSync(mainJsPath, 'utf8');
  if (mainJs.includes('"yes"===process.env.DZ_DISABLE_UPDATE')) {
    mainJs = mainJs.replace('"yes"===process.env.DZ_DISABLE_UPDATE', '!0');
  }

  const exportMarker = 'module.exports=__webpack_exports__';
  const idx = mainJs.lastIndexOf(exportMarker);
  if (idx === -1) {
    throw new Error('Could not locate entry point marker in build/main.js');
  }

  mainJs = mainJs.slice(0, idx) + buildBridgeSnippet() + mainJs.slice(idx);
  fs.writeFileSync(mainJsPath, mainJs, 'utf8');

  console.log('Validating patched build/main.js syntax...');
  execFileSync(process.execPath, ['--check', mainJsPath], { stdio: 'inherit' });

  const newAsarPath = path.join(install.resourcesDir, 'app.asar.new');
  if (fs.existsSync(newAsarPath)) fs.unlinkSync(newAsarPath);

  console.log('Repacking app.asar...');
  runAsar(['pack', tempDir, newAsarPath]);

  stopDeezerProcessSync();
  fs.renameSync(newAsarPath, install.asarPath);
  fs.rmSync(tempDir, { recursive: true, force: true });

  console.log('deez_ local bridge installed successfully.');
  return install;
}
