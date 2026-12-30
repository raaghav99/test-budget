// Any other computer that costs money: a cloud machine, a rented server. The person writes the script that runs the tests there;
// this file only watches the money. It counts itself (perRun, or what the script prints), it does not read the provider's bill.
import { spawn } from 'node:child_process';
import { shell } from './computer.mjs';
import { NOT_NOW } from './codes.mjs';
import { used, write } from './ledger.mjs';

export const place = cloud => `cloud:${cloud.name.toLowerCase()}`;
export const money = (cloud, x) => `${cloud.currency}${Number.isInteger(x) ? x : x.toFixed(2)}`;

/** may it start? null = yes, otherwise the reason */
export function refuse(cloud, spent, yes) {
  const after = spent + cloud.perRun, m = x => money(cloud, x);
  if (after > cloud.perMonth + 1e-9) return `${m(spent)} of ${m(cloud.perMonth)} is used this month and one run costs about ${m(cloud.perRun)}. Not started.`;
  if (after > cloud.askAbove + 1e-9 && !yes) return `this run costs about ${m(cloud.perRun)} and brings the month to ${m(after)}. From ${m(cloud.askAbove)} on a person must say yes first. After their yes, add --person-said-yes`;
  return null;
}

export async function onCloud(cloud, commands, cwd, { yes = false } = {}) {
  const say = text => console.log(`${cloud.name.toUpperCase()}: ${text}`), no = refuse(cloud, used(place(cloud)), yes);
  if (no) { say(no); return NOT_NOW; }
  const entry = write({ place: place(cloud), amount: cloud.perRun });                  // before the start: a run that breaks off costs money too
  say(`starting, about ${money(cloud, cloud.perRun)}`);
  const [program, ...args] = shell(cloud.command);
  let text = '';
  const code = await new Promise(r => {
    const child = spawn(program, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, TEST_COMMAND: commands.join(' && '), TEST_BUDGET_INSIDE: '1' } });
    child.stdout.on('data', d => { process.stdout.write(d); text = (text + d).slice(-20_000); });
    child.on('error', e => { console.error(e.message); r(127); }); child.on('close', (c, s) => r(c ?? (s ? 137 : 1)));
  });
  const real = [...text.matchAll(/^TEST_BUDGET_COST\s+(\d+(?:\.\d+)?)\s*$/gm)].at(-1);
  if (real) write({ ...entry, amount: +real[1] });
  say(`finished. ${money(cloud, used(place(cloud)))} of ${money(cloud, cloud.perMonth)} used this month`);
  return code;
}
