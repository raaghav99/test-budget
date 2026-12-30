// The numbers a person chooses. One file for the whole computer: ~/.claude/test-budget.json
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
export const FILE = process.env.TEST_BUDGET_FILE || path.join(CONFIG_DIR, 'test-budget.json');
export const STATE = process.env.TEST_BUDGET_STATE || path.join(CONFIG_DIR, 'test-budget-state');

export const DEFAULTS = {
  laptop: { cpuPercent: 70, testsAtOnce: 3, memoryFreeGB: 1.5, waitSeconds: 90 },
  github: { minutesPerMonth: 0, stopAfterMinutes: 15, publicRepos: false },
  clouds: [],
  block: [],
  allow: [],
};

export class SettingsError extends Error {}

const isObject = x => x !== null && typeof x === 'object' && !Array.isArray(x);

function number(value, name, min, max, whole = false) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (whole && !Number.isInteger(value))) {
    throw new SettingsError(`${name} must be a ${whole ? 'whole ' : ''}number from ${min} to ${max}, not ${JSON.stringify(value)}`);
  }
}

/** Fills in what is missing and refuses what makes no sense. A misspelled name is an error too: otherwise a limit would silently not count. */
export function complete(given) {
  if (!isObject(given)) throw new SettingsError('the file must contain { … }');
  for (const key of Object.keys(given)) if (!(key in DEFAULTS)) throw new SettingsError(`unknown setting "${key}"`);
  const out = structuredClone(DEFAULTS);
  for (const part of ['laptop', 'github']) {
    if (given[part] === undefined) continue;
    if (!isObject(given[part])) throw new SettingsError(`"${part}" must be { … }`);
    for (const [key, value] of Object.entries(given[part])) {
      if (!(key in DEFAULTS[part])) throw new SettingsError(`unknown setting "${part}.${key}"`);
      out[part][key] = value;
    }
  }
  number(out.laptop.cpuPercent, 'laptop.cpuPercent', 10, 100);
  number(out.laptop.testsAtOnce, 'laptop.testsAtOnce', 1, 32, true);
  number(out.laptop.memoryFreeGB, 'laptop.memoryFreeGB', 0, 1024);
  number(out.laptop.waitSeconds, 'laptop.waitSeconds', 0, 3600);
  number(out.github.minutesPerMonth, 'github.minutesPerMonth', 0, 1_000_000);
  number(out.github.stopAfterMinutes, 'github.stopAfterMinutes', 1, 360, true);
  if (typeof out.github.publicRepos !== 'boolean') throw new SettingsError('github.publicRepos must be true or false');

  for (const list of ['block', 'allow']) {
    if (given[list] === undefined) continue;
    if (!Array.isArray(given[list]) || given[list].some(x => typeof x !== 'string' || !x.trim())) throw new SettingsError(`"${list}" must be a list of commands, like ["make test"]`);
    out[list] = given[list].map(x => x.trim());
  }
  if (given.clouds !== undefined) {
    if (!Array.isArray(given.clouds)) throw new SettingsError('"clouds" must be a list [ … ]');
    const known = ['name', 'currency', 'perMonth', 'askAbove', 'perRun', 'command'];
    out.clouds = given.clouds.map((cloud, i) => {
      const name = `clouds[${i}]`;
      if (!isObject(cloud)) throw new SettingsError(`${name} must be { … }`);
      for (const key of Object.keys(cloud)) if (!known.includes(key)) throw new SettingsError(`unknown setting "${name}.${key}"`);
      for (const key of ['name', 'command']) if (typeof cloud[key] !== 'string' || !cloud[key].trim()) throw new SettingsError(`${name}.${key} is missing`);
      const full = { currency: '$', askAbove: 0, ...cloud };
      if (typeof full.currency !== 'string') throw new SettingsError(`${name}.currency must be text`);
      number(full.perMonth, `${name}.perMonth`, 0, 1e9);
      number(full.askAbove, `${name}.askAbove`, 0, 1e9);
      number(full.perRun, `${name}.perRun`, 0, 1e9);
      return full;
    });
    const names = out.clouds.map(c => c.name.toLowerCase());
    if (new Set(names).size !== names.length) throw new SettingsError('two clouds have the same name');
  }
  return out;
}

export function read(file = FILE) {
  if (!existsSync(file)) return {};
  try { return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch (e) { throw new SettingsError(`${file} is not valid JSON: ${e.message}`); }
}

export function load(file = FILE) {
  try { return complete(read(file)); }
  catch (e) { if (e instanceof SettingsError && !e.message.includes(file)) e.message = `${file}: ${e.message}`; throw e; }
}

export function save(given, file = FILE) {
  complete(given);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(given, null, 2) + '\n');
}

/** the short names for: budget set <name> <value> */
export const NAMES = {
  cpu: ['laptop', 'cpuPercent'], tests: ['laptop', 'testsAtOnce'], memory: ['laptop', 'memoryFreeGB'], wait: ['laptop', 'waitSeconds'],
  github: ['github', 'minutesPerMonth'], 'github-stop': ['github', 'stopAfterMinutes'], 'github-public': ['github', 'publicRepos'],
};

export function change(name, text, file = FILE) {
  const where = NAMES[name];
  if (!where) throw new SettingsError(`unknown name "${name}". Known: ${Object.keys(NAMES).join(', ')}`);
  let value;
  if (name === 'github-public') {
    if (!/^(yes|no|true|false)$/i.test(text ?? '')) throw new SettingsError('github-public needs yes or no');
    value = /^(yes|true)$/i.test(text);
  } else {
    if (!/^\d+(\.\d+)?%?$/.test(text ?? '')) throw new SettingsError(`${name} needs a number`);
    value = parseFloat(text);
  }
  const given = read(file);
  if (given[where[0]] !== undefined && !isObject(given[where[0]])) throw new SettingsError(`"${where[0]}" must be { … }`);
  given[where[0]] = { ...given[where[0]], [where[1]]: value };
  save(given, file);
}
