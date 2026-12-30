#!/usr/bin/env node
// test-budget: how much your tests may use of this computer, of GitHub and of a cloud.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NOT_NOW, TOOL_BROKEN } from './lib/codes.mjs';
import { onCloud, money, place } from './lib/cloud.mjs';
import { load as busy, memory, shell } from './lib/computer.mjs';
import { catchUp, onGitHub } from './lib/github.mjs';
import { CLAUDE_SETTINGS, install, installed, uninstall } from './lib/install.mjs';
import { onLaptop } from './lib/laptop.mjs';
import { used } from './lib/ledger.mjs';
import { Place } from './lib/places.mjs';
import { FILE, NAMES, change, load, save } from './lib/settings.mjs';

const HELP = `test-budget

  run "<command>"          run a test: on this computer, and if there is no room, on GitHub or a cloud you allowed
  laptop "<command>"       only on this computer
  github "<command>" …     only on GitHub; several commands run side by side on several machines
  cloud <name> "<command>" only on that cloud
  status                   what is used now and this month
  set <name> <number>      change a limit: ${Object.keys(NAMES).join(', ')}
  settings                 show the limits and where they are written
  install | uninstall      switch the hook in Claude Code on or off
  check                    is this tool itself all right?

Exit codes: 75 = no room or no budget now, 90 = this tool failed, anything else comes from your test.`;

const [, , word = 'help', ...rest] = process.argv, yes = rest.includes('--person-said-yes'), args = rest.filter(a => a !== '--person-said-yes'), cwd = process.cwd();
const need = list => { if (!list.length || list.some(c => !c.trim())) { console.log('Which command? Put it in quotes, for example: budget run "npm test"'); process.exit(2); } return list; };

function show(s) {
  const L = s.laptop, G = s.github;
  console.log(`This computer   at most ${L.cpuPercent} % busy, ${L.testsAtOnce} test(s) at once, ${L.memoryFreeGB} GB of memory stays free`);
  console.log(`GitHub          ${G.minutesPerMonth > 0 ? `${G.minutesPerMonth} minutes a month, one run stops after ${G.stopAfterMinutes}` : 'switched off'}`);
  for (const c of s.clouds) console.log(`${c.name.padEnd(15)} ${money(c, c.perMonth)} a month, asks a person from ${money(c, c.askAbove)}`);
  if (!s.clouds.length) console.log('Cloud           none');
}

async function main() {
  // inside a run that already has its limit, or on a computer in the cloud: just do it
  if (['run', 'laptop'].includes(word) && (process.env.TEST_BUDGET_INSIDE || process.env.CLAUDE_CODE_REMOTE)) { const [p, ...a] = shell(need(args).join(' ')); return spawnSync(p, a, { stdio: 'inherit' }).status ?? 1; }
  switch (word) {
    case 'run': {
      const s = load(), c = need(args).join(' '); let code = await onLaptop(c, cwd, s);
      if (code === NOT_NOW && s.github.minutesPerMonth > 0) code = await onGitHub([c], cwd, s);
      for (const cloud of s.clouds) if (code === NOT_NOW) code = await onCloud(cloud, [c], cwd, { yes });
      if (code === NOT_NOW) console.log('NOT STARTED: no room or no budget now. Try again later.');
      return code;
    }
    case 'laptop': return onLaptop(need(args).join(' '), cwd, load());
    case 'github': return onGitHub(need(args), cwd, load());
    case 'cloud': {
      const s = load(), cloud = s.clouds.find(c => c.name.toLowerCase() === args[0]?.toLowerCase());
      if (!cloud) { console.log(s.clouds.length ? `Which cloud? ${s.clouds.map(c => c.name).join(', ')}` : `No cloud is set up. See "clouds" in the README; the settings are in ${FILE}`); return 2; }
      return onCloud(cloud, need(args.slice(1)), cwd, { yes });
    }
    case 'status': {
      const s = load(); catchUp(); const l = await busy(1500);
      console.log(`This computer   ${Math.round(l)} % busy (limit ${s.laptop.cpuPercent} %), ${Place.running().length} test(s) running, ${memory().toFixed(1)} GB of memory free`);
      console.log(`GitHub          ${s.github.minutesPerMonth > 0 ? `${used('github')} of ${s.github.minutesPerMonth} minutes used this month` : 'switched off'}`);
      for (const c of s.clouds) console.log(`${c.name.padEnd(15)} ${money(c, used(place(c)))} of ${money(c, c.perMonth)} used this month`);
      return 0;
    }
    case 'set': change(args[0], args[1]); show(load()); return 0;
    case 'settings': show(load()); console.log(`\nWritten in ${FILE}${existsSync(FILE) ? '' : ' (not there yet, these are the standard values)'}`); return 0;
    case 'install': {
      for (let i = 0; i < args.length; i += 2) { if (!args[i].startsWith('--')) throw new Error(`I do not understand "${args[i]}". Example: install --cpu 60 --github 2000`); change(args[i].slice(2), args[i + 1]); }
      if (!existsSync(FILE)) save({ laptop: load().laptop, github: load().github, clouds: [] });
      install(); console.log(`Installed. Claude Code now asks the budget before it starts tests.\n`); show(load());
      console.log(`\nYour limits: ${FILE}\nClaude Code's settings: ${CLAUDE_SETTINGS} (the version before is next to it)\nStart a new Claude Code session, then try: "run the tests"`); return 0;
    }
    case 'uninstall': console.log(uninstall() ? `Removed from Claude Code. Your limits stay in ${FILE}; delete that file if you do not need them.` : 'It was not installed.'); return 0;
    case 'check': return check();
    case 'help': case '--help': case '-h': console.log(HELP); return 0;
    default: console.log(`I do not know "${word}".\n\n${HELP}`); return 2;
  }
}

async function check() {
  let bad = 0; const line = (ok, text) => { console.log(`${ok ? 'ok     ' : 'PROBLEM'}  ${text}`); if (!ok) bad++; };
  let s; try { s = load(); line(true, 'the limits can be read'); } catch (e) { line(false, e.message); return TOOL_BROKEN; }
  line(installed(), installed() ? 'the hook is in Claude Code' : 'the hook is not in Claude Code. Repair: budget install');
  const ask = command => spawnSync(process.execPath, [fileURLToPath(new URL('hook.mjs', import.meta.url))], { input: JSON.stringify({ tool_input: { command } }), encoding: 'utf8', env: { ...process.env, CLAUDE_CODE_REMOTE: '', TEST_BUDGET_INSIDE: '' } }).stdout;
  line(ask('npm test').includes('"deny"') && ask('git status') === '', 'the hook stops tests and lets the rest pass');
  const code = await onLaptop('exit 7', cwd, s);
  if (code === NOT_NOW) console.log('ok       this computer is too busy for a trial run now, which is the limit at work'); else line(code === 7, 'a trial run comes back with its own exit code');
  if (s.github.minutesPerMonth > 0) line(spawnSync('gh', ['auth', 'status'], { stdio: 'ignore' }).status === 0, 'GitHub: the program gh is there and signed in');
  return bad ? TOOL_BROKEN : 0;
}

try { process.exitCode = await main(); } catch (e) { console.log(`TOOL PROBLEM: ${e.message}`); process.exitCode = TOOL_BROKEN; }
process.exit();
