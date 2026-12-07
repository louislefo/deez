import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

function collectMjs(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectMjs(full, out);
    else if (entry.name.endsWith('.mjs')) out.push(full);
  }
  return out;
}

const files = [...collectMjs('bin'), ...collectMjs('src'), ...collectMjs('scripts')];
for (const file of files) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
}
console.log(`Syntax check passed for ${files.length} files.`);
