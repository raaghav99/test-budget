// Runs commands on GitHub's computers: sends the tracked files to a branch of its own, waits, shows the result, deletes the branch.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NOT_NOW, TOOL_BROKEN } from './codes.mjs';
import { sleep } from './computer.mjs';
import { entries, used, write } from './ledger.mjs';
import { STATE } from './settings.mjs';

const say = text => console.log(`GITHUB: ${text}`);
const run = (program, args, cwd, more = {}) => execFileSync(program, args, { cwd, encoding: 'utf8', maxBuffer: 2 ** 28, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, ...more }).trim();
const reason = e => String(e.stderr || e.message).trim().split('\n').slice(0, 4).join(' ');

/** the steps before the test, when the project does not say it itself */
export function guessSetup(files) {
  const has = f => files.includes(f), out = [];
  if (has('package-lock.json')) out.push('npm ci'); else if (has('pnpm-lock.yaml')) out.push('corepack enable && pnpm install --frozen-lockfile'); else if (has('yarn.lock')) out.push('corepack enable && yarn install'); else if (has('package.json')) out.push('npm install');
  if (has('requirements.txt')) out.push('python -m pip install -r requirements.txt');
  return out.join(' && ');
}

export function workflow({ count, minutes, node, python }) {
  const L = [
    '# Made by test-budget for one run. It is not part of your project.', 'name: test-budget', "on: { push: { branches: ['test-budget/**'] } }", 'permissions: { contents: read }', 'jobs:', '  test:',
    '    runs-on: ubuntu-latest', `    timeout-minutes: ${minutes}`, `    strategy: { fail-fast: false, matrix: { n: [${[...Array(count).keys()].join(', ')}] } }`, '    steps:', '      - uses: actions/checkout@v7',
  ];
  if (node) L.push('      - uses: actions/setup-node@v7', `        with: { node-version: '${node}' }`);
  if (python) L.push('      - uses: actions/setup-python@v7', "        with: { python-version: '3.x' }");
  L.push('      - name: test', '        run: node .github/test-budget-run.mjs ${{ matrix.n }}');
  return L.join('\n') + '\n';
}

/** runs on GitHub's machine; its last line tells the exit code, so a red test and a failed preparation are never mixed up */
export const RUNNER = `import { spawnSync } from 'node:child_process'; import { readFileSync } from 'node:fs';
const job = JSON.parse(readFileSync('.github/test-budget-job.json', 'utf8')), n = +process.argv[2];
const sh = c => { const r = spawnSync('bash', ['-c', c], { cwd: job.dir || '.', stdio: 'inherit', env: { ...process.env, TEST_BUDGET_INSIDE: '1' } }); return r.status ?? 137; };
console.log('TEST_BUDGET_BEGIN'); if (job.setup && sh(job.setup) !== 0) { console.log('TEST_BUDGET_SETUP_FAILED'); process.exit(1); }
console.log('TEST_BUDGET_BEGIN'); const code = sh(job.commands[n]); console.log('TEST_BUDGET_EXIT ' + n + ' ' + code); process.exit(code);
`;

/** A commit without a past: only the present files are sent, no commits that were never pushed. */
export function makeCommit(root, dir, commands, project, minutes) {
  const index = path.join(os.tmpdir(), `test-budget-${process.pid}.index`), env = { ...process.env, GIT_INDEX_FILE: index, GIT_AUTHOR_NAME: 'test-budget', GIT_AUTHOR_EMAIL: 'test-budget@localhost', GIT_COMMITTER_NAME: 'test-budget', GIT_COMMITTER_EMAIL: 'test-budget@localhost' };
  const git = (args, input) => run('git', args, root, { env, input }), plain = args => run('git', args, root);
  try {
    const added = plain(['diff', '--cached', '--name-only', '--diff-filter=A', '-z']).split('\0').filter(f => f && existsSync(path.join(root, f)));
    git(['read-tree', 'HEAD']); git(['add', '-u', '.']); if (added.length) git(['add', '-f', '--', ...added]);
    const tracked = git(['ls-files', '-z']).split('\0'), other = tracked.filter(f => f.startsWith('.github/workflows/'));     // the project's own workflows would start too and cost minutes
    if (other.length) git(['rm', '-q', '-f', '--cached', '--', ...other]);
    const inside = tracked.filter(f => f.startsWith(dir)).map(f => f.slice(dir.length)), setup = project.setup ?? guessSetup(inside);
    const put = (name, text) => git(['update-index', '--add', '--cacheinfo', `100644,${git(['hash-object', '-w', '--stdin'], text)},${name}`]);
    put('.github/workflows/test-budget.yml', workflow({ count: commands.length, minutes, node: inside.includes('package.json') ? process.versions.node.split('.')[0] : '', python: inside.includes('requirements.txt') }));
    put('.github/test-budget-run.mjs', RUNNER); put('.github/test-budget-job.json', JSON.stringify({ commands, dir, setup }));
    return git(['commit-tree', git(['write-tree']), '-m', 'Test run by test-budget, deleted afterwards']);
  } finally { rmSync(index, { force: true }); }
}

export function projectFile(root) {
  const file = path.join(root, 'test-budget.json'); if (!existsSync(file)) return {};
  const given = JSON.parse(readFileSync(file, 'utf8'));
  for (const key of Object.keys(given)) if (key !== 'setup') throw new Error(`${file}: only "setup" belongs here. Limits are in your own settings`);
  if (given.setup !== undefined && typeof given.setup !== 'string') throw new Error(`${file}: "setup" must be a command`);
  return given;
}

/** What each command itself wrote, its last lines, without what GitHub writes around it. */
export function ownOutput(lines, most = 60) {
  const parts = []; let part = null;
  for (const line of lines) {
    if (/^TEST_BUDGET_BEGIN/.test(line)) part = [];                                   // (the preparation is dropped when the test begins)
    else if (/^TEST_BUDGET_(EXIT|SETUP_FAILED)/.test(line)) { if (part) parts.push(part.slice(-most)); part = null; }
    else part?.push(line);
  }
  if (part) parts.push(part.slice(-most));
  return parts;
}

const jobMinutes = jobs => jobs.reduce((s, j) => s + (j.startedAt && Date.parse(j.completedAt) > 0 ? Math.max(1, Math.ceil((Date.parse(j.completedAt) - Date.parse(j.startedAt)) / 60_000)) : 0), 0);

/** runs whose end was not seen (computer switched off): ask GitHub how long they took */
export function catchUp() {
  for (const e of entries()) if (e.place === 'github' && e.open && e.run && Date.now() - Date.parse(e.when) > 60_000) try {
    const r = JSON.parse(run('gh', ['run', 'view', String(e.run), '-R', e.repo, '--json', 'status,jobs']));
    if (r.status === 'completed') write({ ...e, open: false, amount: jobMinutes(r.jobs) });
  } catch { /* it keeps the highest number it could have cost */ }
}

export async function onGitHub(commands, cwd, settings) {
  const G = settings.github; let root, repo, dir, open, project;
  if (!(G.minutesPerMonth > 0)) { say('switched off. To use it: budget set github 2000'); return NOT_NOW; }
  try { root = run('git', ['rev-parse', '--show-toplevel'], cwd); dir = run('git', ['rev-parse', '--show-prefix'], cwd); run('git', ['rev-parse', 'HEAD'], cwd); } catch { say('this folder is not a git repository with a commit'); return NOT_NOW; }
  try { repo = run('git', ['remote', 'get-url', 'origin'], cwd); } catch { say('this project has no "origin" on GitHub'); return NOT_NOW; }
  try { ({ nameWithOwner: repo, isPrivate: open } = JSON.parse(run('gh', ['repo', 'view', repo, '--json', 'nameWithOwner,isPrivate']))); open = !open; } catch (e) { say(`the program gh is needed and must be signed in (gh auth login). ${reason(e)}`); return NOT_NOW; }
  if (open && !G.publicRepos) { say(`${repo} is public: everybody could read your unfinished changes during the run and its log afterwards. If that is fine: budget set github-public yes`); return NOT_NOW; }
  catchUp();
  const before = used('github'), left = Math.floor((G.minutesPerMonth - before) / commands.length), minutes = open ? G.stopAfterMinutes : Math.min(G.stopAfterMinutes, left);
  if (minutes < 1) { say(`${before} of ${G.minutesPerMonth} minutes used this month: nothing left`); return NOT_NOW; }
  try { project = projectFile(root); } catch (e) { say(e.message); return NOT_NOW; }

  const branch = `test-budget/${new Date().toISOString().replace(/\D/g, '').slice(2, 14)}-${process.pid}`; let id, entry, pushed = false, done = false;
  const clean = () => { if (id && !done) try { run('gh', ['run', 'cancel', String(id), '-R', repo]); } catch { /* it has ended */ } if (pushed) try { run('git', ['push', '-q', '--no-verify', 'origin', '--delete', branch], root); pushed = false; } catch { say(`could not delete the branch ${branch}, please delete it yourself`); } };
  const quit = () => { clean(); process.exit(130); }; for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, quit);
  try {
    const news = run('git', ['ls-files', '--others', '--exclude-standard', '--full-name'], root).split('\n').filter(Boolean);
    if (news.length) say(`${news.length} new file(s) are not sent, for example ${news[0]}. If the test needs them: git add them first`);
    const commit = makeCommit(root, dir, commands, project, minutes);
    try { run('git', ['push', '-q', '--no-verify', 'origin', `${commit}:refs/heads/${branch}`], root); pushed = true; } catch (e) { say(`could not send the files. ${reason(e)}${/workflow/.test(reason(e)) ? '  Repair: gh auth refresh -s workflow' : ''}`); return NOT_NOW; }
    entry = write({ place: 'github', amount: minutes * commands.length, repo, free: open, open: true });
    for (let i = 0; i < 20 && !id; i++) { await sleep(3000); id = JSON.parse(run('gh', ['run', 'list', '-R', repo, '--branch', branch, '-L', '1', '--json', 'databaseId']))[0]?.databaseId; }
    if (!id) { write({ ...entry, amount: 0, open: false }); say('the run did not start. Are Actions switched on for this repository?'); return NOT_NOW; }
    entry = write({ ...entry, run: id }); say(`running: https://github.com/${repo}/actions/runs/${id}  (${open ? 'free, public repository' : `${before} of ${G.minutesPerMonth} minutes used before`})`);
    let r; for (const end = Date.now() + (minutes + 20) * 60_000; ;) { await sleep(5000); try { r = JSON.parse(run('gh', ['run', 'view', String(id), '-R', repo, '--json', 'status,conclusion,jobs'])); } catch { /* no network for a moment */ } if (r?.status === 'completed') break; if (Date.now() > end) { say('still not finished, cancelled'); return TOOL_BROKEN; } }
    done = true; entry = write({ ...entry, amount: jobMinutes(r.jobs), open: false });
    let log = ''; for (let i = 0; i < 5 && !/TEST_BUDGET_/.test(log); i++) { if (i) await sleep(3000); try { log = run('gh', ['run', 'view', String(id), '-R', repo, '--log']); } catch { /* the log comes a little later */ } }
    const lines = log.split('\n').map(l => l.replace(/^[^\t]*\t[^\t]*\t\uFEFF?\S+Z ?/, '')), file = path.join(STATE, 'last-github-log.txt'); mkdirSync(STATE, { recursive: true }); writeFileSync(file, log);
    const codes = new Map(lines.map(l => /^TEST_BUDGET_EXIT (\d+) (\d+)$/.exec(l.trim())).filter(Boolean).map(m => [+m[1], +m[2]]));
    for (const part of ownOutput(lines)) console.log(part.join('\n'));
    commands.forEach((c, n) => say(`${codes.has(n) ? (codes.get(n) ? `exit ${codes.get(n)}` : 'passed') : 'did not finish'}: ${c}`));
    say(`the whole log is in ${file}`); if (!open) say(`${used('github')} of ${G.minutesPerMonth} minutes used this month`);
    if (codes.size === commands.length) return [...codes.values()].find(c => c !== 0) ?? 0;
    say(lines.some(l => /^TEST_BUDGET_SETUP_FAILED/.test(l)) ? 'the preparation failed, so the test did not run. Put the right command into test-budget.json in the project: { "setup": "…" }' : `no result: ${r.conclusion}${r.jobs.some(j => j.conclusion === 'cancelled') ? `, probably stopped after ${minutes} minutes` : ''}`);
    return TOOL_BROKEN;
  } catch (e) { say(`TOOL PROBLEM, not your test: ${reason(e)}`); return TOOL_BROKEN; }
  finally { clean(); for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.off(s, quit); }
}
