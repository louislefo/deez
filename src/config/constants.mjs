import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
export const ASSETS_DIR = path.join(PROJECT_ROOT, 'assets');
export const DEFAULT_LOGO_PNG = path.join(ASSETS_DIR, 'deez_.png');
export const DEFAULT_LOGO_JPG = path.join(ASSETS_DIR, 'deez_.jpg');
export const DEFAULT_LOGO_ICO = path.join(ASSETS_DIR, 'deez_.ico');

export const BRIDGE_HOST = '127.0.0.1';
export const BRIDGE_PORT = Number(process.env.DEEZ_PORT || 47321);
export const HIDDEN_FLAG = '--deez-hidden';
export const BRIDGE_MARKER = 'initDeezCliBridge';
