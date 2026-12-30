// The guard with real programs. The load of the computer is told by a file, so the tests do not depend on what else is running.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after, describe } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = mkdtempSync(path.join(os.tmpdir(), 'test-budget-')), BUDGET = fileURLToPath(new URL('../budget.mjs', import.meta.url));
after(() => rmSync(ROOT, { recursive: true, force: true, maxRetries: 5 }));

const sleep = ms => new Promise(r => setTimeout(r, ms));
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function until(f, what, ms = 20000) {
  const end = Date.now() + ms;
  while (!f()) { if (Date.now() > end) assert.fail(`never happened: ${what()}`); await sleep(50); }
}

/** a computer of its own for each test: own places, own settings, and a load that a file tells */
function world() {
  const DIR = mkdtempSync(path.join(ROOT, 'w-')), FAKE = path.join(DIR, 'fake.json'), PLACES = path.join(DIR, 'state/places');
  const computer = (load, memory = 8) => writeFileSync(FAKE, JSON.stringify({ load, memory }));
  const settings = (laptop = {}) => writeFileSync(path.join(DIR, 'b.json'), JSON.stringify({ laptop: { waitSeconds: 2, testsAtOnce: 2, ...laptop } }));
  function go(command, { real = false, beat = 300 } = {}) {
    const g = { out: '', code: null };
    const env = { ...process.env, TEST_BUDGET_FILE: path.join(DIR, 'b.json'), TEST_BUDGET_STATE: path.join(DIR, 'state'), TEST_BUDGET_FAKE: real ? '' : FAKE, TEST_BUDGET_BEAT: String(beat), CLAUDE_CODE_REMOTE: '', TEST_BUDGET_INSIDE: '' };
    g.p = spawn(process.execPath, [BUDGET, 'laptop', command], { cwd: DIR, env });
    for (const s of [g.p.stdout, g.p.stderr]) s.on('data', d => { g.out += d; });
    g.pids = () => [...g.out.matchAll(/ME (\d+)/g)].map(m => +m[1]);
    g.end = new Promise(r => g.p.on('close', c => { g.code = c; r(c); }));
    return g;
  }
  computer(10); settings();
  return { DIR, PLACES, computer, settings, go };
}
const live = s => `node -e "console.log('ME',process.pid);setTimeout(()=>console.log('finished'),${s * 1000})"`;

describe('the guard', { concurrency: 3 }, () => {
  test('exit code, output and folder of the command come through, and what it left running is ended', async () => {
    const { DIR, PLACES, go } = world();
    const g = go(`pwd; ${live(60)} & sleep 1; exit 7`);
    assert.equal(await g.end, 7, g.out);
    assert.ok(g.out.includes(path.basename(DIR)), g.out);
    assert.equal(g.pids().length, 1, g.out);
    await sleep(200);
    assert.ok(!alive(g.pids()[0]));
    assert.deepEqual(readdirSync(PLACES), []);
  });

  test('no more tests at once than allowed', async () => {
    const { go } = world();
    const a = go(live(8)), b = go(live(8));
    await until(() => a.pids().length && b.pids().length, () => a.out + b.out);
    const c = go(live(1));
    assert.equal(await c.end, 75, c.out);
    assert.match(c.out, /2 test\(s\) are running already/);
    assert.equal(c.pids().length, 0);
    assert.equal(await a.end, 0, a.out);
    assert.equal(await b.end, 0, b.out);
  });

  test('a busy computer or little memory: the test does not start', async () => {
    const { computer, go } = world();
    computer(66);
    const a = go(live(1));
    assert.equal(await a.end, 75, a.out);
    assert.match(a.out, /66 % busy, the limit is 70 %/);
    computer(10, 2.2);
    const b = go(live(1));
    assert.equal(await b.end, 75, b.out);
    assert.match(b.out, /only 2\.2 GB/);
    assert.equal(a.pids().length + b.pids().length, 0);
  });

  test('the person needs the computer: the test that started last is stopped with all its programs, the other goes on', async () => {
    const { computer, go } = world();
    const a = go(live(22));
    await until(() => a.pids().length, () => a.out);
    const b = go(`${live(60)} & ${live(60)}; wait`);
    await until(() => b.pids().length === 2, () => b.out);
    computer(95);
    assert.equal(await b.end, 75, b.out);
    computer(10);
    assert.match(b.out, /no room left under the limit/);
    await sleep(200);
    assert.deepEqual(b.pids().map(alive), [false, false]);
    assert.equal(await a.end, 0, a.out);
  });

  test('memory runs out: the last test is stopped', async () => {
    const { computer, go } = world();
    const a = go(live(60));
    await until(() => a.pids().length, () => a.out);
    computer(10, 1.1);
    assert.equal(await a.end, 75, a.out);
    assert.match(a.out, /less than 1\.5 GB/);
    assert.ok(!alive(a.pids()[0]));
  });

  test('the tool is killed in the middle: its test ends too, and its place is free again', async () => {
    const { PLACES, settings, go } = world();
    const a = go(live(60));
    await until(() => a.pids().length, () => a.out);
    await sleep(500);
    a.p.kill('SIGKILL');
    await until(() => !alive(a.pids()[0]), () => 'the test is still running');
    assert.ok(existsSync(path.join(PLACES, '0')));
    settings({ testsAtOnce: 1 });
    const b = go('echo ok');
    assert.equal(await b.end, 0, b.out);
  });
});

test('the cap is real: a program that wants every thread gets only its share', { timeout: 60000 }, async () => {
  const { DIR, settings, go } = world();
  // measured with the real load. The program tells how much processor time all its threads got.
  settings({ cpuPercent: 40, waitSeconds: 40 });
  const n = os.cpus().length;
  writeFileSync(path.join(DIR, 'burn.cjs'), `
    const { Worker, isMainThread } = require('worker_threads'), end = Date.now() + 9000;
    if (isMainThread) {
      for (let i = 1; i < ${n}; i++) new Worker(__filename);
      setTimeout(() => {
        const u = process.cpuUsage(), t = Date.now(); while (Date.now() - t < 6000);
        const v = process.cpuUsage(u); console.log('GOT', ((v.user + v.system) / 1e6 / ((Date.now() - t) / 1000) / ${n} * 100).toFixed(1));
      }, 2500);
    } else while (Date.now() < end);`);
  const g = go('node burn.cjs', { real: true, beat: 1000 });
  assert.equal(await g.end, 0, g.out);
  const got = +/GOT ([\d.]+)/.exec(g.out)[1];
  console.log(`# limit 40 %, the program got ${got} % of ${n} threads. ${g.out.trim().split('\n').at(-1)}`);
  assert.ok(got <= 46, `${got} %\n${g.out}`);
  assert.ok(got >= 3, `${got} %\n${g.out}`);
});
