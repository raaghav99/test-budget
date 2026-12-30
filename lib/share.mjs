// The sums behind the limit, without any side effects. All numbers are percent of the whole computer.

/** A test that gets less than this for a minute is stopped: it would only run into its own time limits. */
export const LEAST = 5;
/** The cap never goes to zero, a program with no time at all can hang. */
export const FLOOR = 2;
/** GB that a new test probably needs. */
export const NEEDS_GB = 1;

/** What everything except the tests is using. */
export const others = (load, tests) => Math.max(0, load - tests);

/** What each of n tests may use: the rest under the limit, in equal parts. */
export const room = (limit, otherLoad, n) => (limit - otherLoad) / Math.max(1, n);

export const cap = (limit, otherLoad, n) => Math.min(limit, Math.max(FLOOR, room(limit, otherLoad, n)));

/** May a test start, n tests with this one? */
export const mayStart = (limit, otherLoad, n) => room(limit, otherLoad, n) >= Math.min(10, limit / 2);

export const enoughMemory = (freeGB, keepGB) => freeGB >= keepGB + (keepGB > 0 ? NEEDS_GB : 0);

/** The test that started last gives way, the others go on. */
export const isLast = (me, all) => all.every(t => t.pid === me.pid || t.since < me.since || (t.since === me.since && t.pid < me.pid));
