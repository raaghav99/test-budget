// What this computer is doing now: load, free memory, and which shell to use.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const THREADS = os.cpus().length;
export const sleep = ms => new Promise(r => setTimeout(r, ms));

const FAKE = process.env.TEST_BUDGET_FAKE;            // only for the tool's own tests: a file with {"load": 20, "memory": 8}
const fake = () => JSON.parse(readFileSync(FAKE, 'utf8'));

export function clock() {
  return os.cpus().reduce((sum, c) => {
    const all = Object.values(c.times).reduce((x, y) => x + y);
    return { all: sum.all + all, idle: sum.idle + c.times.idle };
  }, { all: 0, idle: 0 });
}

/** percent of the whole computer between two clocks */
export function busy(a, b) {
  if (FAKE) return fake().load;
  return b.all > a.all ? Math.min(100, Math.max(0, 100 - (b.idle - a.idle) / (b.all - a.all) * 100)) : 0;
}

export async function load(ms = 2000) { const a = clock(); await sleep(ms); return busy(a, clock()); }

/** GB a program could still get. The plain "free" number is far too small on Linux and macOS, because they use spare memory as a cache. */
export function memory() {
  if (FAKE) return fake().memory;
  try {
    if (process.platform === 'linux') return +/MemAvailable:\s+(\d+)/.exec(readFileSync('/proc/meminfo', 'utf8'))[1] / 2 ** 20;
    if (process.platform === 'darwin') return vmStat(execFileSync('vm_stat', { encoding: 'utf8' }));
  } catch { /* use the plain number */ }
  return os.freemem() / 2 ** 30;
}

export function vmStat(text) {
  const page = +/page size of (\d+)/.exec(text)[1], pages = name => +(new RegExp(`Pages ${name}:\\s+(\\d+)`).exec(text)?.[1] || 0);
  return (pages('free') + pages('inactive') + pages('speculative') + pages('purgeable')) * page / 2 ** 30;
}

/** [program, ...arguments] that runs a command line. On Windows Git Bash, as Claude Code does; `bash` alone could be the one of WSL. */
export function shell(command) {
  if (process.platform !== 'win32') return [existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh', '-c', command];
  const from = [process.env.CLAUDE_CODE_GIT_BASH_PATH, process.env.SHELL?.endsWith('bash.exe') ? process.env.SHELL : null];
  try { for (const git of execFileSync('where', ['git'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split(/\r?\n/)) if (git) from.push(path.join(path.dirname(git), '..', 'bin', 'bash.exe'), path.join(path.dirname(git), '..', '..', 'bin', 'bash.exe')); } catch { /* git is not in the PATH */ }
  from.push('C:\\Program Files\\Git\\bin\\bash.exe');
  const bash = from.find(f => f && path.isAbsolute(f) && existsSync(f));
  return bash ? [bash, '-c', command] : ['powershell.exe', '-NoProfile', '-Command', `${command}; exit $LASTEXITCODE`];
}
