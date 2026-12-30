// Waits until the holder has this process, then starts the command. Everything the command starts is then held too.
import { spawn } from 'node:child_process';
import os from 'node:os';

const [, , shell, ...args] = process.argv;
process.once('message', () => {
  process.disconnect();
  const child = spawn(shell, args, { stdio: 'inherit' });
  child.on('error', e => { console.error(String(e.message)); process.exit(127); });
  child.on('exit', (code, signal) => process.exit(code ?? 128 + (os.constants.signals[signal] || 0)));
});
