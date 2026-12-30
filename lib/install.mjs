// Puts the hook into Claude Code's own settings, and takes it out again. Everything else in that file stays as it is.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG_DIR } from './settings.mjs';

export const CLAUDE_SETTINGS = path.join(CONFIG_DIR, 'settings.json');
const HOOK = fileURLToPath(new URL('../hook.mjs', import.meta.url)).replaceAll('\\', '/');
const ours = h => typeof h?.command === 'string' && /test-budget[^"]*\/hook\.mjs/.test(h.command.replaceAll('\\', '/')) || h?.command === `node "${HOOK}"`;

function read() {
  if (!existsSync(CLAUDE_SETTINGS)) return {};
  try { return JSON.parse(readFileSync(CLAUDE_SETTINGS, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { throw new Error(`${CLAUDE_SETTINGS} is not valid JSON, nothing was changed: ${e.message}`); }
}

function without(settings) {
  const groups = settings.hooks?.PreToolUse; if (!Array.isArray(groups)) return settings;
  const rest = groups.map(g => ({ ...g, hooks: (g.hooks || []).filter(h => !ours(h)) })).filter((g, i) => g.hooks.length || !(groups[i].hooks || []).length);
  const hooks = { ...settings.hooks, PreToolUse: rest }; if (!rest.length) delete hooks.PreToolUse;
  const out = { ...settings, hooks }; if (!Object.keys(hooks).length) delete out.hooks;
  return out;
}

function write(settings) {
  mkdirSync(CONFIG_DIR, { recursive: true });
  if (existsSync(CLAUDE_SETTINGS)) copyFileSync(CLAUDE_SETTINGS, CLAUDE_SETTINGS + '.before-test-budget');
  writeFileSync(CLAUDE_SETTINGS, JSON.stringify(settings, null, 2) + '\n');
}

export const installed = () => (read().hooks?.PreToolUse || []).some(g => (g.hooks || []).some(ours));

export function install() {
  const s = without(read()); s.hooks = { ...s.hooks };
  s.hooks.PreToolUse = [...(s.hooks.PreToolUse || []), { matcher: 'Bash|PowerShell', hooks: [{ type: 'command', command: `node "${HOOK}"`, timeout: 10 }] }];
  write(s);
}

export function uninstall() { if (!installed()) return false; write(without(read())); return true; }
