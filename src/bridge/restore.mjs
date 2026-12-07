import fs from 'node:fs';
import { resolveDeezerInstallation } from '../config/deezer-paths.mjs';
import { stopDeezerProcessSync } from '../api/bridge-client.mjs';

export function restoreDeezerDesktop() {
  const install = resolveDeezerInstallation();
  if (!install) {
    throw new Error('Deezer Desktop installation not found.');
  }
  if (!fs.existsSync(install.backupPath)) {
    throw new Error(`No backup found at ${install.backupPath}`);
  }

  stopDeezerProcessSync();
  fs.copyFileSync(install.backupPath, install.asarPath);
  console.log('Restored original Deezer Desktop from:', install.backupPath);
}
