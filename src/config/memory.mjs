import { execFile } from 'node:child_process';

let cachedEngineMb = 0;
let lastQueryTs = 0;
let queryInFlight = false;

function refreshEngineMemory() {
  const now = Date.now();
  if (queryInFlight || now - lastQueryTs < 3000) return;
  queryInFlight = true;
  lastQueryTs = now;

  if (process.platform === 'win32') {
    execFile(
      'tasklist.exe',
      ['/FI', 'IMAGENAME eq Deezer.exe', '/FO', 'CSV', '/NH'],
      { windowsHide: true, timeout: 2000 },
      (err, stdout) => {
        queryInFlight = false;
        if (err || !stdout) return;
        let totalKb = 0;
        const lines = stdout.trim().split(/\r?\n/);
        for (const line of lines) {
          // CSV format: "Deezer.exe","1234","Console","1","45 120 K"
          const match = line.match(/"([^"]+)"\s*$/);
          if (!match) continue;
          const digits = match[1].replace(/[^0-9]/g, '');
          const kb = parseInt(digits, 10);
          if (!Number.isNaN(kb)) totalKb += kb;
        }
        cachedEngineMb = Math.round(totalKb / 1024);
      }
    );
  } else {
    execFile(
      'ps',
      ['-eo', 'rss,comm'],
      { timeout: 2000 },
      (err, stdout) => {
        queryInFlight = false;
        if (err || !stdout) return;
        let totalKb = 0;
        for (const line of stdout.split('\n')) {
          if (line.toLowerCase().includes('deezer')) {
            const kb = parseInt(line.trim().split(/\s+/)[0], 10);
            if (!Number.isNaN(kb)) totalKb += kb;
          }
        }
        cachedEngineMb = Math.round(totalKb / 1024);
      }
    );
  }
}

export function getMemoryStats() {
  refreshEngineMemory();
  const cliMb = Math.max(1, Math.round(process.memoryUsage().rss / (1024 * 1024)));
  const engineMb = cachedEngineMb;
  return {
    cliMb,
    engineMb,
    totalMb: cliMb + engineMb
  };
}
