import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const LOCAL_APP_DATA = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const RESOURCES_DIR = path.join(LOCAL_APP_DATA, 'Programs', 'deezer-desktop', 'resources');
const ASAR_PATH = path.join(RESOURCES_DIR, 'app.asar');
const BACKUP_PATH = path.join(RESOURCES_DIR, 'app.asar.bak');

if (!fs.existsSync(BACKUP_PATH)) {
  console.error('Aucune sauvegarde trouvee:', BACKUP_PATH);
  process.exit(1);
}

fs.copyFileSync(BACKUP_PATH, ASAR_PATH);
console.log('Deezer Desktop restaure a son etat original depuis:', BACKUP_PATH);
