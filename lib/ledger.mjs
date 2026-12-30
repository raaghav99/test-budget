// What was used this month. One line for each run; a later line with the same id corrects an earlier one.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { STATE } from './settings.mjs';

const FILE = path.join(STATE, 'ledger.jsonl');
export const month = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export function write(entry) {
  mkdirSync(STATE, { recursive: true });
  const full = { id: randomUUID(), month: month(), when: new Date().toISOString(), ...entry };
  appendFileSync(FILE, JSON.stringify(full) + '\n');
  return full;
}

export function entries() {
  if (!existsSync(FILE)) return [];
  const all = new Map();
  for (const line of readFileSync(FILE, 'utf8').split('\n')) try { const e = JSON.parse(line); all.set(e.id, { ...all.get(e.id), ...e }); } catch { /* an unfinished line */ }
  return [...all.values()];
}

export const used = (place, m = month()) => entries().filter(e => e.place === place && e.month === m && !e.free).reduce((s, e) => s + e.amount, 0);
