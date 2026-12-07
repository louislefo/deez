import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PROJECT_ROOT, DEFAULT_LOGO_ICO } from '../config/constants.mjs';
import { patchDeezerDesktop } from '../bridge/patcher.mjs';
import { restoreDeezerDesktop } from '../bridge/restore.mjs';

function createWindowsShortcuts() {
  if (process.platform !== 'win32') return;
  const binScript = path.join(PROJECT_ROOT, 'bin', 'deez.mjs');
  const psScript = `
    $wt = (Get-Command wt.exe -ErrorAction SilentlyContinue).Source;
    $nodeExe = ${JSON.stringify(process.execPath)};
    $cliScript = ${JSON.stringify(binScript)};
    $workDir = ${JSON.stringify(PROJECT_ROOT)};
    $iconPath = ${JSON.stringify(DEFAULT_LOGO_ICO + ',0')};
    $wsh = New-Object -ComObject WScript.Shell;
    $desktopDir = [Environment]::GetFolderPath('Desktop');
    $startDir = "$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs";
    foreach ($lnkPath in @((Join-Path $desktopDir "deez_.lnk"), (Join-Path $startDir "deez_.lnk"))) {
      $s = $wsh.CreateShortcut($lnkPath);
      if ($wt) {
        $s.TargetPath = $wt;
        $s.Arguments = "-M --title \`"deez_\`" --tabColor \`"#8f00ff\`" \`"$nodeExe\`" \`"$cliScript\`"";
      } else {
        $s.TargetPath = $nodeExe;
        $s.Arguments = "\`"$cliScript\`"";
      }
      $s.WorkingDirectory = $workDir;
      $s.IconLocation = $iconPath;
      $s.Description = "deez_ - Terminal Client for Deezer";
      $s.Save();
      Write-Output "Shortcut created: $lnkPath";
    }
  `;
  execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript], {
    stdio: 'inherit'
  });
}

export function runSetup(args = []) {
  patchDeezerDesktop();
  if (!args.includes('--no-shortcuts')) {
    try {
      createWindowsShortcuts();
    } catch (err) {
      console.warn('Could not create Windows shortcuts:', err.message);
    }
  }
  console.log('\nSetup complete. Run "deez" from any terminal to launch deez_.');
}

export function runRestore() {
  restoreDeezerDesktop();
}
