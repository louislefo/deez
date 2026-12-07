#!/usr/bin/env node
import { runTui } from '../src/ui/app.mjs';
import { runOneShot } from '../src/commands/oneshot.mjs';
import { runSetup, runRestore } from '../src/commands/setup.mjs';

const args = process.argv.slice(2);
const cmd = (args[0] || '').toLowerCase();

if (cmd === 'setup') {
  try {
    runSetup(args.slice(1));
  } catch (err) {
    console.error('Setup failed:', err.message);
    process.exit(1);
  }
} else if (cmd === 'restore') {
  try {
    runRestore();
  } catch (err) {
    console.error('Restore failed:', err.message);
    process.exit(1);
  }
} else if (args.length > 0) {
  runOneShot(args);
} else {
  runTui();
}
