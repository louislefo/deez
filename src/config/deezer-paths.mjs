import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

function getCandidateInstallDirs() {
  const candidates = [];

  if (process.env.DEEZ_DEEZER_PATH) {
    const custom = process.env.DEEZ_DEEZER_PATH.trim();
    if (custom) {
      candidates.push(custom.toLowerCase().endsWith('.exe') ? path.dirname(custom) : custom);
    }
  }

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const programFiles = process.env.PROGRAMFILES || 'C:\\Program Files';
    const programFilesX86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';

    candidates.push(
      path.join(localAppData, 'Programs', 'deezer-desktop'),
      path.join(localAppData, 'Programs', 'Deezer'),
      path.join(programFiles, 'Deezer'),
      path.join(programFiles, 'deezer-desktop'),
      path.join(programFilesX86, 'Deezer')
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Deezer.app/Contents',
      path.join(os.homedir(), 'Applications', 'Deezer.app', 'Contents')
    );
  } else {
    candidates.push('/opt/Deezer', '/usr/share/deezer', '/usr/lib/deezer');
  }

  return [...new Set(candidates)];
}

export function resolveDeezerInstallation() {
  const dirs = getCandidateInstallDirs();

  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;

    if (process.platform === 'win32') {
      const exePath = path.join(dir, 'Deezer.exe');
      const resourcesDir = path.join(dir, 'resources');
      const asarPath = path.join(resourcesDir, 'app.asar');
      if (fs.existsSync(exePath) && fs.existsSync(asarPath)) {
        return {
          installDir: dir,
          exePath,
          resourcesDir,
          asarPath,
          backupPath: path.join(resourcesDir, 'app.asar.bak')
        };
      }
    } else if (process.platform === 'darwin') {
      const exePath = path.join(dir, 'MacOS', 'Deezer');
      const resourcesDir = path.join(dir, 'Resources');
      const asarPath = path.join(resourcesDir, 'app.asar');
      if (fs.existsSync(exePath) && fs.existsSync(asarPath)) {
        return {
          installDir: dir,
          exePath,
          resourcesDir,
          asarPath,
          backupPath: path.join(resourcesDir, 'app.asar.bak')
        };
      }
    } else {
      const exePath = path.join(dir, 'deezer-desktop');
      const resourcesDir = path.join(dir, 'resources');
      const asarPath = path.join(resourcesDir, 'app.asar');
      if (fs.existsSync(asarPath)) {
        return {
          installDir: dir,
          exePath: fs.existsSync(exePath) ? exePath : path.join(dir, 'deezer'),
          resourcesDir,
          asarPath,
          backupPath: path.join(resourcesDir, 'app.asar.bak')
        };
      }
    }
  }

  return null;
}

export function getDeezDataDir() {
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'deez');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'deez');
  }
  return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'deez');
}
