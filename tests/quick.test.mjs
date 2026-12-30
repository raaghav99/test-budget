// Everything that needs no running tests: which commands are tests, the settings, the sums, the money, the installer, the commit for GitHub.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';

const DIR = mkdtempSync(path.join(os.tmpdir(), 'test-budget-'));
after(() => rmSync(DIR, { recursive: true, force: true }));
Object.assign(process.env, { CLAUDE_CONFIG_DIR: DIR, TEST_BUDGET_FILE: path.join(DIR, 'test-budget.json'), TEST_BUDGET_STATE: path.join(DIR, 'state'), CLAUDE_CODE_REMOTE: '', TEST_BUDGET_INSIDE: '' });

const { findTest } = await import('../lib/commands.mjs');
const S = await import('../lib/settings.mjs');
const share = await import('../lib/share.mjs');
const P = await import('../lib/processes.mjs');
const { onCloud, refuse } = await import('../lib/cloud.mjs');
const ledger = await import('../lib/ledger.mjs');
const I = await import('../lib/install.mjs');
const G = await import('../lib/github.mjs');
const { vmStat } = await import('../lib/computer.mjs');

const root = fileURLToPath(new URL('..', import.meta.url));
const clear = () => rmSync(S.FILE, { force: true });
const hook = (command, env = {}) => spawnSync(process.execPath, [path.join(root, 'hook.mjs')], { input: typeof command === 'string' ? JSON.stringify({ tool_input: { command } }) : command.raw, encoding: 'utf8', env: { ...process.env, ...env } });
const budget = (...args) => spawnSync(process.execPath, [path.join(root, 'budget.mjs'), ...args], { encoding: 'utf8', env: process.env });

const TESTS = [
  'npm test', 'npm t', 'npm run test', 'npm run test:e2e:light', 'npm --prefix web test', 'npm -w api run test', 'pnpm test', 'pnpm --filter web test', 'yarn test --watch=false', 'yarn workspace web test', 'bun test', 'npm.cmd test',
  'npx vitest run', 'vitest', 'npx jest --coverage', 'npx --yes jest', './node_modules/.bin/jest', 'npx playwright test --workers=1', 'pnpm exec playwright test', 'npx cypress run', 'npx mocha',
  'node --test', 'node --test a.test.mjs', 'node --no-warnings --test x', 'deno test', 'pytest -q', 'python -m pytest', 'python3.12 -m unittest', 'uv run pytest', 'poetry run python -m pytest', 'tox', '.venv/bin/pytest',
  'cargo test', 'cargo nextest run', 'go test ./...', 'dotnet test', 'swift test', 'flutter test', 'mvn -q verify', './mvnw test', './gradlew test', './gradlew :app:testDebugUnitTest', 'gradlew.bat connectedAndroidTest', 'xcodebuild -scheme A test',
  'bundle exec rspec', 'bin/rails test', 'vendor/bin/phpunit', 'php artisan test', 'mix test', 'make test', 'make -j4 check', 'ctest', 'npx turbo run test', 'npx nx run-many -t test',
  'cd x && npm test', 'A=1 npm test', 'export A=1; timeout 90 npm test | tail', 'for f in a b; do node --test $f; done', '(npm test) &', 'A="x y" node --test', 'bash -c "npm test"', "bash -lc 'cd a && pytest'", 'powershell -Command "npm test"', 'echo a\nnpm test', 'if true; then npm test; fi',
];
const OTHER = [
  'npm install', 'npm run build', 'npm run typecheck', 'npm i -D vitest', 'npm install jest', 'git log --test', 'git commit -m "fix; npm test later"', 'git commit -m "npm test"', "cat > a.md <<'E'\nnpm test\nE\necho ok", 'grep -rn "npm test" .', 'cat vitest.config.ts', 'ls tests', 'node build.mjs',
  'npx tsc --noEmit', 'flutter build apk', 'cargo build', 'go build ./...', './gradlew assembleDebug', './gradlew build && cat test.txt', 'make', 'make clean', 'npx playwright test --list', 'npx jest --version', 'pytest --help', 'python manage.py runserver', 'python test.py', 'mvn package -Dmaven.test.skip=true',
  'node "/x/budget.mjs" run "npm test"', 'node "/x/budget.mjs" run "cd web && npm test"', "node /x/budget.mjs github 'npm test' 'pytest; echo x'", 'echo done; node "C:/x/budget.mjs" run "npm test" | tail -5',
];

test('test commands are found', () => { for (const c of TESTS) assert.ok(findTest(c), c); });
test('everything else passes', () => { for (const c of OTHER) assert.equal(findTest(c), null, c); });
test('a test after a budget command is still found', () => assert.ok(findTest('node /x/budget.mjs run "npm test" && npm test')));
test('own words: block and allow', () => {
  assert.ok(findTest('cd a; docker  build .', { block: ['docker build'] }));
  assert.equal(findTest('docker ps', { block: ['docker build'] }), null);
  assert.equal(findTest('npm test', { allow: ['npm test'] }), null);
  assert.ok(findTest('npm test && pytest', { allow: ['npm test'] }));
  assert.ok(findTest('npm test-all', { allow: ['npm test'] }));
});

test('the hook refuses and says what to do instead', () => {
  clear();
  const r = JSON.parse(hook('npm test').stdout).hookSpecificOutput;
  assert.equal(r.permissionDecision, 'deny');
  assert.match(r.permissionDecisionReason, /over 70 %[\s\S]*budget\.mjs" run/);
  assert.doesNotMatch(r.permissionDecisionReason, /GitHub/);
  S.save({ laptop: { cpuPercent: 45 }, github: { minutesPerMonth: 2000 } });
  assert.match(JSON.parse(hook('npm test').stdout).hookSpecificOutput.permissionDecisionReason, /over 45 %[\s\S]*GitHub/);
  assert.equal(hook('git status').stdout, '');
  assert.equal(hook('npm test', { CLAUDE_CODE_REMOTE: 'true' }).stdout, '');
});

test('the hook never blocks by accident, and a broken settings file does not open it', () => {
  for (const raw of ['', 'nonsense', '{}', '{"tool_input":null}']) { const r = hook({ raw }); assert.equal(r.stdout, ''); assert.equal(r.status, 0); }
  writeFileSync(S.FILE, '{ broken');
  assert.match(hook('npm test').stdout, /deny/);
  clear();
});

test('settings: standard values, own values, and mistakes are named', () => {
  assert.equal(S.load().laptop.cpuPercent, 70);
  assert.equal(S.load().github.minutesPerMonth, 0, 'nothing leaves the computer until a person says so');
  S.change('cpu', '80'); S.change('github', '2000'); S.change('github-public', 'yes');
  assert.deepEqual([S.load().laptop.cpuPercent, S.load().laptop.testsAtOnce, S.load().github.minutesPerMonth, S.load().github.publicRepos], [80, 3, 2000, true]);
  const cloud = { name: 'AWS', perMonth: 5, perRun: 1, command: 'x' };
  const bad = [
    [{ laptop: { cpuPercent: 5 } }, /cpuPercent/], [{ laptop: { cpuPercent: '70' } }, /cpuPercent/], [{ laptop: { cpu: 70 } }, /unknown setting "laptop.cpu"/], [{ labtop: {} }, /labtop/], [{ laptop: { testsAtOnce: 1.5 } }, /testsAtOnce/],
    [{ clouds: [{ name: 'A' }] }, /command/], [{ clouds: [cloud, { ...cloud, name: 'aws' }] }, /same name/], [{ clouds: [{ ...cloud, perMonth: -1 }] }, /perMonth/], [{ block: 'make' }, /block/], [[], /\{/],
  ];
  for (const [given, why] of bad) assert.throws(() => S.complete(given), why);
  assert.throws(() => S.change('cpu', 'fast'), /number/);
  assert.throws(() => S.change('cpu', '900'), /cpuPercent/);
  assert.equal(S.load().laptop.cpuPercent, 80, 'a refused change changes nothing');
  assert.throws(() => S.change('gpu', '1'), /unknown name/);
  clear();
});

test('all tests together stay under the limit, whatever the numbers', () => {
  for (const limit of [10, 30, 50, 70, 100]) for (let other = 0; other <= limit - 10; other += 5) for (let n = 1; n <= 5; n++) {
    const one = share.cap(limit, other, n);
    if (one > share.FLOOR) assert.ok(one * n + other <= limit + 1e-9, `${limit} ${other} ${n}`);
  }
  assert.equal(share.cap(70, 20, 2), 25);
  assert.equal(share.cap(70, 90, 1), share.FLOOR);
  assert.ok(share.mayStart(70, 40, 3)); assert.ok(!share.mayStart(70, 45, 3)); assert.ok(!share.mayStart(70, 65, 1));
  assert.ok(share.mayStart(10, 4, 1), 'a small limit is possible too');
  assert.ok(share.enoughMemory(2.5, 1.5)); assert.ok(!share.enoughMemory(2.4, 1.5)); assert.ok(share.enoughMemory(0.1, 0), '0 switches it off');
  const a = { pid: 1, since: 10 }, b = { pid: 2, since: 20 }, c = { pid: 3, since: 20 };
  assert.deepEqual([a, b, c].map(x => share.isLast(x, [a, b, c])), [false, false, true]);
});

test('Linux and macOS: process lists, the family of a test, the pauses, free memory', () => {
  assert.deepEqual(P.parseStat('42 (a) b (x) S 7 40 40 0 -1 4194304 1 2 3 4 150 50 9 9 20 0 1 0 5'), { pid: 42, ppid: 7, pgid: 40, time: 2 });
  assert.deepEqual(P.parsePs('  1  0  1  0:01.50\n 22  1 20 1:02:03\n 9 1 9 2-00:00:01\n').map(p => p.time), [1.5, 3723, 172801]);
  const p = (pid, ppid, pgid = pid) => ({ pid, ppid, pgid, time: 0 }), all = [p(1, 0), p(10, 1), p(11, 10, 10), p(12, 11), p(50, 1), p(60, 1), p(61, 60)];
  assert.deepEqual(P.family(all, 10, new Map([[60, 0]]), new Set([10])).map(x => x.pid).sort((a, b) => a - b), [10, 11, 12, 60, 61], 'also one whose parent is gone, never a stranger');
  assert.equal(P.duty(1, 10, 20), 1);
  assert.ok(P.duty(1, 80, 20) < 0.5);
  let d = 1; for (let i = 0; i < 12; i++) d = P.duty(d, 80 * d, 20);
  assert.ok(Math.abs(d - 0.25) < 0.01, 'settles at the cap');
  assert.ok(P.duty(0.25, 1, 20) > 0.7, 'and lets go again');
  assert.equal(vmStat('Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free:   65536.\nPages active: 9.\nPages inactive:  65536.\nPages speculative: 0.\n'), 2);
});

test('a cloud: asks before the limit, refuses at the end, and counts what was used', async () => {
  const c = { name: 'My cloud', currency: '$', perMonth: 5, askAbove: 2, perRun: 1, command: 'echo "got $TEST_COMMAND"; exit 3' };
  assert.equal(refuse(c, 1, false), null);
  assert.match(refuse(c, 1.5, false), /must say yes/);
  assert.equal(refuse(c, 1.5, true), null);
  assert.match(refuse(c, 4.5, true), /Not started/);
  assert.equal(await onCloud(c, ['npm test'], DIR), 3);
  assert.equal(ledger.used('cloud:my cloud'), 1);
  assert.equal(await onCloud({ ...c, command: 'echo TEST_BUDGET_COST 0.25' }, ['x'], DIR), 0);
  assert.equal(ledger.used('cloud:my cloud'), 1.25, 'the real price replaces the guess');
  assert.equal(await onCloud(c, ['x'], DIR), 75, 'now it asks');
  assert.equal(ledger.used('cloud:my cloud'), 1.25);
  assert.equal(ledger.used('cloud:my cloud', '2020-01'), 0, 'every month starts at zero');
});

test('the installer keeps everything else in the settings of Claude Code', () => {
  const other = { model: 'x', hooks: { PreToolUse: [{ matcher: 'Edit', hooks: [{ type: 'command', command: 'mine' }] }], Stop: [{ hooks: [] }] } };
  writeFileSync(I.CLAUDE_SETTINGS, JSON.stringify(other));
  const now = () => JSON.parse(readFileSync(I.CLAUDE_SETTINGS, 'utf8'));
  const r = budget('install', '--cpu', '60', '--github', '2000');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(I.installed());
  assert.equal(S.load().laptop.cpuPercent, 60);
  I.install();
  assert.equal(now().hooks.PreToolUse.length, 2, 'twice is not double');
  assert.equal(now().model, 'x');
  const cmd = now().hooks.PreToolUse[1].hooks[0].command;
  assert.match(spawnSync(cmd, { shell: true, input: JSON.stringify({ tool_input: { command: 'npm test' } }), encoding: 'utf8', env: process.env }).stdout, /deny/, 'the written command works');
  assert.ok(I.uninstall());
  assert.deepEqual(now(), other);
  assert.ok(!I.uninstall());
  assert.ok(existsSync(S.FILE), 'the limits stay');
  writeFileSync(I.CLAUDE_SETTINGS, '{ broken');
  assert.equal(budget('install').status, 90);
  assert.equal(readFileSync(I.CLAUDE_SETTINGS, 'utf8'), '{ broken', 'a broken file is not touched');
  rmSync(I.CLAUDE_SETTINGS); clear();
});

test('GitHub: only tracked files are sent, without the past and without other workflows', () => {
  const R = path.join(DIR, 'project');
  mkdirSync(path.join(R, 'web'), { recursive: true }); mkdirSync(path.join(R, '.github/workflows'), { recursive: true });
  const git = (...a) => execFileSync('git', a, { cwd: R, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(), put = (f, t) => writeFileSync(path.join(R, f), t);
  git('init', '-q'); git('config', 'user.name', 'a'); git('config', 'user.email', 'a@b');
  put('web/package.json', '{}'); put('a.txt', 'old'); put('.github/workflows/ci.yml', 'x'); git('add', '-A'); git('commit', '-qm', 'one');
  put('a.txt', 'new'); put('.env', 'SECRET'); put('added.txt', 'x'); git('add', 'added.txt');
  const status = git('status', '--porcelain'), c = G.makeCommit(R, 'web/', ['echo hi; exit 4'], {}, 9);
  assert.deepEqual(git('ls-tree', '-r', '--name-only', c).split('\n').sort(), ['.github/test-budget-job.json', '.github/test-budget-run.mjs', '.github/workflows/test-budget.yml', 'a.txt', 'added.txt', 'web/package.json']);
  assert.equal(git('show', `${c}:a.txt`), 'new');
  assert.equal(git('rev-list', '--count', c), '1');
  assert.equal(git('status', '--porcelain'), status, 'your own folder and index are untouched');
  const y = git('show', `${c}:.github/workflows/test-budget.yml`);
  assert.match(y, /timeout-minutes: 9/); assert.match(y, /setup-node/);
  assert.deepEqual(JSON.parse(git('show', `${c}:.github/test-budget-job.json`)), { commands: ['echo hi; exit 4'], dir: 'web/', setup: 'npm install' });

  const T = path.join(DIR, 'there'); mkdirSync(path.join(T, '.github'), { recursive: true }); mkdirSync(path.join(T, 'web'));
  writeFileSync(path.join(T, '.github/test-budget-job.json'), JSON.stringify({ commands: ['exit 4'], dir: 'web/', setup: '' })); writeFileSync(path.join(T, 'r.mjs'), G.RUNNER);
  const r = spawnSync(process.execPath, ['r.mjs', '0'], { cwd: T, encoding: 'utf8' });
  assert.equal(r.status, 4, r.stderr); assert.match(r.stdout, /TEST_BUDGET_EXIT 0 4/);

  assert.deepEqual(G.ownOutput(['noise', 'TEST_BUDGET_BEGIN', 'installing', 'TEST_BUDGET_BEGIN', 'a', 'b', 'TEST_BUDGET_EXIT 0 0', 'noise', 'TEST_BUDGET_BEGIN', 'npm error', 'TEST_BUDGET_SETUP_FAILED', 'noise']), [['a', 'b'], ['npm error']]);
  assert.equal(G.guessSetup(['package-lock.json', 'package.json', 'requirements.txt']), 'npm ci && python -m pip install -r requirements.txt');
  assert.equal(G.guessSetup(['go.mod']), '');
  put('test-budget.json', '{"github":{"minutesPerMonth":9999}}');
  assert.throws(() => G.projectFile(R), /only "setup"/, 'a project cannot raise your limits');
});

test('the command line explains itself', () => {
  assert.equal(budget().status, 0); assert.equal(budget('nonsense').status, 2); assert.equal(budget('run').status, 2); assert.equal(budget('cloud', 'x', 'y').status, 2);
  assert.match(budget('settings').stdout, /70 % busy/);
  const g = budget('github', 'npm test'); assert.equal(g.status, 75); assert.match(g.stdout, /switched off/);
  assert.equal(budget('set', 'cpu', '50%').status, 0); assert.match(budget('settings').stdout, /50 % busy/);
  writeFileSync(S.FILE, '{"labtop":1}');
  const b = budget('laptop', 'exit 0'); assert.equal(b.status, 90); assert.match(b.stdout, /labtop/); clear();
});
