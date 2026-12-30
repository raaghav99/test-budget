// Holds one test on Linux and macOS. There is no simple switch for "at most 20 %" there, so the test's programs are
// paused for a small part of every tenth of a second, just enough to stay under the cap (cpulimit works the same way).
// Reads one command per line:  cap <percent>  |  own  |  stop        The end of the input ends the test.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import readline from 'node:readline';
import { duty as nextDuty, family, parsePs, parseStat } from './processes.mjs';

const root = +process.argv[2], me = process.pid, threads = os.cpus().length, SCAN = 500, PERIOD = 100;
let known = new Map(), groups = new Set([root]), seconds = 0, cap = 100, duty = 1, last = Date.now(), paused = false, ending = false;

function list() {
  if (process.platform !== 'linux') return parsePs(execFileSync('ps', ['-A', '-o', 'pid=,ppid=,pgid=,time='], { encoding: 'utf8' }));
  const all = [];
  for (const name of readdirSync('/proc')) if (/^\d+$/.test(name)) try { all.push(parseStat(readFileSync(`/proc/${name}/stat`, 'utf8'))); } catch { /* ended meanwhile */ }
  return all;
}

const signal = name => { for (const g of groups) try { process.kill(-g, name); } catch { /* no such group any more */ } };

function scan() {
  const mine = family(list(), root, known, groups).filter(p => p.pid !== me);
  let used = 0;
  for (const p of mine) used += Math.max(0, p.time - (known.get(p.pid) ?? 0));
  known = new Map(mine.map(p => [p.pid, p.time]));
  groups = new Set([root, ...mine.map(p => p.pgid)]);
  seconds += used;
  return used;
}

function end() {
  if (ending) return;
  ending = true;
  for (let i = 0; i < 3; i++) { try { scan(); } catch { /* end what is known */ } signal('SIGKILL'); }
  process.exit(0);
}

try { os.setPriority(root, 10); } catch { /* not allowed here: the pauses still work */ }
scan();
setInterval(() => {
  const now = Date.now(), wall = (now - last) / 1000;
  if (wall <= 0) return;
  last = now;
  try { duty = nextDuty(duty, scan() / wall / threads * 100, cap); } catch { /* try again next time */ }
}, SCAN);
setInterval(() => {
  if (duty >= 1 || ending) return;
  signal('SIGSTOP'); paused = true;
  setTimeout(() => { if (!ending) signal('SIGCONT'); paused = false; }, PERIOD * (1 - duty));
}, PERIOD);
process.on('exit', () => { if (paused) signal('SIGCONT'); });
for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(s, end);

console.log('ready');
readline.createInterface({ input: process.stdin }).on('line', line => {
  const [word, value] = line.trim().split(' ');
  if (word === 'cap') { cap = +value; if (cap < 100 && duty === 1) duty = Math.max(0.05, cap / 100); }
  else if (word === 'own') console.log('own ' + seconds.toFixed(3));
  else if (word === 'stop') end();
}).on('close', end);
