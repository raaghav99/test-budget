// One folder for each running test, seen by all sessions. Making a folder either works or not, so two tests never get the same place.
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { STATE } from './settings.mjs';

const DIR = path.join(STATE, 'places'), place = n => path.join(DIR, String(n)), note = n => path.join(place(n), 'who.json');

export const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

function look(n) {
  let folder;
  try { folder = statSync(place(n)); } catch { return null; }
  try { return JSON.parse(readFileSync(note(n), 'utf8')); }
  catch { return { pid: 0, since: folder.mtimeMs, beat: folder.mtimeMs, own: 0, starting: true }; }        // its test is just writing the file
}

/** the computer was started again, the program is gone, or its number belongs to another program by now */
function gone(who) {
  if (who.starting) return Date.now() - who.since > 15_000;
  return !alive(who.pid) || who.since < Date.now() - os.uptime() * 1000 - 5000 || Date.now() - who.beat > 10 * 60_000;
}

export class Place {
  constructor(count) { this.count = count; this.n = -1; this.me = { pid: process.pid, since: Date.now(), beat: Date.now(), own: 0 }; }

  take() {
    mkdirSync(DIR, { recursive: true });
    for (let n = 0; n < this.count; n++) { const who = look(n); if (who && gone(who)) rmSync(place(n), { recursive: true, force: true }); }
    for (let n = 0; n < this.count; n++) {
      try { mkdirSync(place(n)); } catch (e) { if (e.code === 'EEXIST' || e.code === 'EPERM') continue; throw e; }
      this.n = n; this.tell(0); return true;
    }
    return false;
  }

  tell(own) { this.me.own = own; this.me.beat = Date.now(); writeFileSync(note(this.n), JSON.stringify(this.me)); }

  /** still mine? (after a long sleep of the computer another test may have cleaned it up) */
  mine() { return look(this.n)?.pid === process.pid; }

  free() { if (this.n >= 0 && this.mine()) try { rmSync(place(this.n), { recursive: true, force: true }); } catch { /* the next test cleans up */ } this.n = -1; }

  static running() { const all = []; for (let n = 0; n < 32; n++) { const who = look(n); if (who && !gone(who)) all.push(who); } return all; }
}
