// Runs one command on this computer and keeps the whole computer under the limit.
// Gives back the command's own exit code, NOT_NOW, or TOOL_BROKEN.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';
import { THREADS, busy, clock, load, memory, shell, sleep } from './computer.mjs';
import { NOT_NOW, TOOL_BROKEN } from './codes.mjs';
import { Place } from './places.mjs';
import { LEAST, cap, enoughMemory, isLast, mayStart, others, room } from './share.mjs';

const BEAT = +(process.env.TEST_BUDGET_BEAT || 2000), here = name => fileURLToPath(new URL(name, import.meta.url));
const say = text => console.log(`LAPTOP: ${text}`), round = Math.round, gb = x => x.toFixed(1);

/** The helper that really holds the test. It ends everything when this process ends, even if this one is killed. */
class Holder {
  constructor(target) {
    this.child = process.platform === 'win32'
      ? spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', here('holder-windows.ps1'), String(target)], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
      : spawn(process.execPath, [here('holder-posix.mjs'), String(target)], { stdio: ['pipe', 'pipe', 'pipe'], detached: true });
    this.waiting = []; this.errors = ''; this.seconds = 0;
    this.child.stdin.on('error', () => {});
    this.child.stderr.on('data', d => { this.errors += d; });
    readline.createInterface({ input: this.child.stdout }).on('line', line => this.waiting.shift()?.(line));
    this.ended = new Promise(r => { this.child.on('error', e => { this.errors += e.message; r(); }); this.child.on('close', r); }).then(() => { this.over = true; for (const w of this.waiting) w(null); this.waiting = []; });
  }
  answer() { return this.over ? Promise.resolve(null) : new Promise(r => this.waiting.push(r)); }
  async ready() { if (await this.answer() !== 'ready') throw new Error(`the test could not be put under the limit: ${this.errors.trim().slice(0, 400)}`); }
  cap(percent) { this.child.stdin.write(`cap ${percent.toFixed(2)}\n`); }
  /** seconds of processor time since the last question */
  async used() {
    const answer = this.answer(); this.child.stdin.write('own\n');
    const line = await answer; if (!line) throw new Error(`the limit stopped working: ${this.errors.trim().slice(0, 400)}`);
    const all = +line.split(' ')[1], more = Math.max(0, all - this.seconds); this.seconds = all; return more;
  }
  async stop() { this.child.stdin.end(); await Promise.race([this.ended, sleep(8000)]); }
}

const testsUse = () => Place.running().reduce((sum, t) => sum + t.own, 0);

export async function onLaptop(command, cwd, settings) {
  const { cpuPercent: LIMIT, testsAtOnce, memoryFreeGB: KEEP, waitSeconds } = settings.laptop;
  const place = new Place(testsAtOnce), until = Date.now() + waitSeconds * 1000;
  let child, holder;
  const leave = async () => { if (holder) await holder.stop(); else child?.kill('SIGKILL'); place.free(); };
  const notNow = async why => { await leave(); say(why); return NOT_NOW; };
  const quit = async () => { await leave(); process.exit(130); };
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, quit);

  try {
    // ---- wait for a place, for room under the limit and for memory
    for (let told = false; !place.take(); told = true) {
      if (Date.now() >= until) return await notNow(`${testsAtOnce} test(s) are running already.`);
      if (!told) say(`${testsAtOnce} test(s) are running already, waiting for a place`);
      await sleep(BEAT);
    }
    let l, other;
    for (let told = false; ; told = true) {
      l = await load(BEAT); other = others(l, testsUse()); place.tell(0);
      const free = memory(), full = !mayStart(LIMIT, other, Place.running().length), short = !enoughMemory(free, KEEP);
      if (!full && !short) break;
      const why = full ? `the computer is ${round(l)} % busy, the limit is ${LIMIT} %` : `only ${gb(free)} GB of memory is free, ${gb(KEEP)} GB must stay free`;
      if (Date.now() >= until) return await notNow(`${why}: no room for a test.`);
      if (!told) say(`${why}, waiting`);
      await sleep(BEAT);
    }

    // ---- start it, held from its first moment
    let now = cap(LIMIT, other, Place.running().length);
    const threads = String(Math.max(1, round(THREADS * now / 100))), hint = {};
    for (const name of ['TEST_BUDGET_THREADS', 'VITEST_MAX_WORKERS', 'PYTEST_XDIST_AUTO_NUM_WORKERS', 'CARGO_BUILD_JOBS', 'GOMAXPROCS']) hint[name] = process.env[name] || threads;
    say(`${round(l)} % busy now. This test may use up to ${round(now)} % of the computer`);
    child = spawn(process.execPath, [here('start.mjs'), ...shell(command)], { cwd, stdio: ['inherit', 'inherit', 'inherit', 'ipc'], detached: process.platform !== 'win32', env: { ...process.env, ...hint, TEST_BUDGET_INSIDE: '1' } });
    let code = null; const finished = new Promise(r => { child.on('exit', (c, s) => { code = c ?? (s ? 137 : 1); r(); }); child.on('error', () => { code = 127; r(); }); });
    holder = new Holder(child.pid); await holder.ready(); holder.cap(now); child.send('go');

    // ---- look again and again: more room when others stop, less when the person needs the computer
    const seen = [other]; let a = clock(), at = Date.now(), count = 0, tight = 0, low = 0, held = 0, top = 0, sum = 0, times = 0;
    while (code === null) {
      await Promise.race([sleep(BEAT), finished]); if (code !== null) break;
      const b = clock(), t = Date.now(), before = now, own = await holder.used() / ((t - at) / 1000) / THREADS * 100;
      l = busy(a, b); a = b; at = t; top = Math.max(top, l); sum += l; times++;
      if (!place.mine()) return await notNow('stopped: another test took its place while the computer was asleep.');
      place.tell(own); const all = Place.running(), last = isLast(place.me, all);
      if (all.length !== count) { count = all.length; tight = low = 0; }                 // one was stopped or came: first see whether that helped
      seen.push(others(l, all.reduce((s, x) => s + x.own, 0))); if (seen.length > 3) seen.shift();
      other = seen.reduce((s, x) => s + x) / seen.length;
      now = cap(LIMIT, other, all.length); if (Math.abs(now - before) >= 0.5) holder.cap(now); else now = before;
      if (own > before * 0.85) held += (t - at + BEAT) / 1000;
      tight = room(LIMIT, other, all.length) < LEAST ? tight + 1 : 0; low = KEEP > 0 && memory() < KEEP ? low + 1 : 0;
      if (last && tight >= 30) return await notNow('stopped: for a minute there was no room left under the limit.');
      if (last && low >= 3) return await notNow(`stopped: less than ${gb(KEEP)} GB of memory was free.`);
    }
    await leave();
    if (held >= 5) say(`the limit slowed this test down for about ${round(held)} s. If something timed out, run it again before you look for a fault`);
    if (times) say(`finished. The whole computer was ${round(sum / times)} % busy on average, ${round(top)} % at most`);
    return code;
  } catch (e) {
    await leave(); console.log(`TOOL PROBLEM, not your test: ${e.message}\nCheck it with: budget check`); return TOOL_BROKEN;
  } finally {
    for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.off(s, quit);
  }
}
