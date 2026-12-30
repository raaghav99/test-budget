// Reading the process list on Linux and macOS, and the size of the pauses.

/** one /proc/<pid>/stat: the name is in brackets and may contain anything, so count from the last bracket */
export function parseStat(text) {
  const f = text.slice(text.lastIndexOf(')') + 2).split(' ');
  return { pid: parseInt(text, 10), ppid: +f[1], pgid: +f[2], time: (+f[11] + +f[12]) / 100 };
}

/** ps -o pid=,ppid=,pgid=,time=   with times like 0:01.52, 12:03.10, 1:02:03 or 2-01:02:03 */
export function parsePs(text) {
  return text.split('\n').map(line => line.trim().split(/\s+/)).filter(f => f.length === 4).map(([pid, ppid, pgid, time]) => {
    const [clock, days = '0'] = time.split('-').reverse();
    return { pid: +pid, ppid: +ppid, pgid: +pgid, time: clock.split(':').reduce((s, x) => s * 60 + parseFloat(x), 0) + days * 86400 };
  });
}

/** the root, everything it started, and everything seen before that is still there (its parent may be gone) */
export function family(all, root, known, groups) {
  const kids = Map.groupBy ? Map.groupBy(all, p => p.ppid) : all.reduce((m, p) => m.set(p.ppid, [...(m.get(p.ppid) || []), p]), new Map());
  const out = new Map(), todo = all.filter(p => p.pid === root || known.has(p.pid) || groups.has(p.pgid));
  while (todo.length) { const p = todo.pop(); if (out.has(p.pid)) continue; out.set(p.pid, p); todo.push(...(kids.get(p.pid) || [])); }
  return [...out.values()];
}

/** The part of the time the test may run next. own: what it used (percent of the computer) while running `duty` of the time. */
export function duty(before, own, cap) {
  if (cap >= 100) return 1;
  const wants = own / before;                      // what it would use without pauses
  const goal = wants <= cap ? 1 : cap / wants;
  return Math.min(1, Math.max(0.05, before + (goal - before) * 0.7));
}
