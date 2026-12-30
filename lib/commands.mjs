// Which command lines start tests?
const RUNNER = String.raw`(?:\S*/)?`, OPTIONS = String.raw`(?:-\S+\s+(?:(?!run\b|t\b|test|e2e)[^-\s]\S*\s+)?)*`, REST = String.raw`[^;&|\n]*?\s`;
const VIA = String.raw`(?:(?:npx|bunx|pnpx|pnpm|yarn|bun)(?:\.cmd)?\s+(?:(?:exec|dlx|x)\s+)?(?:-\S+\s+)*)?`;
const PYTHON = String.raw`(?:(?:uv|poetry|pipenv|hatch|pdm|rye)\s+run\s+(?:-\S+\s+)*)?`;

const STARTS = [
  String.raw`(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+${OPTIONS}(?:workspace\s+\S+\s+)?(?:run(?:-script)?\s+)?(?:-\S+\s+)*(?:t|test\S*|e2e\S*)(?=\s|$|[;&|)])`,
  String.raw`${VIA}${RUNNER}(?:playwright\s+test|cypress\s+run|vitest|jest|mocha|ava|karma\s+start)(?![\w./-])`,
  String.raw`(?:node|tsx)(?:\.exe)?\s+(?:-\S+\s+)*--test(?![\w-])`,
  String.raw`deno\s+test\b`,
  String.raw`${PYTHON}(?:python[\d.]*|py)(?:\.exe)?\s+(?:-\S+\s+)*-m\s+(?:pytest|unittest|tox|nox)\b`,
  String.raw`${PYTHON}${RUNNER}(?:pytest|py\.test|tox|nox)(?![\w./-])`,
  String.raw`cargo\s+(?:\+\S+\s+)?(?:test|nextest|bench)\b`,
  String.raw`(?:go|dotnet|swift|mix|bazel|zig\s+build)\s+test\b`,
  String.raw`(?:fvm\s+)?(?:flutter|dart)(?:\.bat)?\s+test\b`,
  String.raw`${RUNNER}mvnw?(?:\.cmd)?\s(?:${REST})?(?:test|verify|integration-test)(?![\w.=-])`,
  String.raw`${RUNNER}gradlew?(?:\.bat)?\s(?:${REST})?(?::?[\w-]+:)*(?:test\w*|check|connected\w*|\w+Test)(?![\w.=-])`,
  String.raw`xcodebuild\s(?:${REST})?test\b`,
  String.raw`sbt\s(?:${REST})?["']?test\b`,
  String.raw`(?:bundle\s+exec\s+)?(?:rspec|rake\s+(?:test|spec)|${RUNNER}rails\s+test)\b`,
  String.raw`(?:php\s+)?${RUNNER}(?:phpunit|pest|paratest)(?![\w./-])`, String.raw`php\s+artisan\s+test\b`, String.raw`composer\s+(?:run\s+)?test\b`,
  String.raw`(?:make|gmake|just|task)\s+(?:-\S+\s+)*(?:test|check|e2e)\S*`, String.raw`ctest\b`,
  String.raw`${VIA}turbo\s+(?:run\s+)?test\b`, String.raw`${VIA}nx\s+(?:test|e2e|(?:run-many|affected)\s(?:${REST})?(?:test|e2e))\b`,
];

// where a command begins: at the start, after ; & | ( or a new line, also behind A=1, env, time, timeout 90, nohup
const BEGIN = String.raw`(?:^|[;&|({\n!]|\b(?:do|then|else)\b)\s*(?:(?:[A-Za-z_]\w*=\S*|\$env:\w+\s*=\s*\S+;|env|time|nohup|sudo|nice|cross-env|timeout|command|&|-?\d+[smh]?|-\w)\s+)*`;
const words = text => text.trim().split(/\s+/).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(String.raw`\s+`);
const QUOTED = String.raw`"(?:\\.|[^"\\])*"|'[^']*'`;

/** Only what is really started counts: not text written into a file, a commit message, or a command given to test-budget. */
export function started(command) {
  return command
    .replace(/<<-?\s*(['"]?)(\w+)\1[\s\S]*?\n\s*\2(?=\n|$)/g, ' ')
    .replace(new RegExp(String.raw`budget\.mjs["']?\s+(?:run|laptop|github|cloud)\s+(?:(?:${QUOTED}|--?\S+|[^\s"';&|]+)\s*)*`, 'g'), 'budget.mjs ')
    .replace(new RegExp(String.raw`\b((?:ba|z|da)?sh|powershell|pwsh)(?:\.exe)?\s+(?:-\w+\s+)*-(?:\w*c|Command)\s+(${QUOTED})`, 'gi'), (_, sh, inner) => `; ${inner.slice(1, -1)} ;`)
    .replace(new RegExp(QUOTED, 'g'), q => (/\s|[;&|\n]/.test(q) ? 'TEXT' : q.slice(1, -1) || 'TEXT'));
}

/** the test command that would start, or null */
export function findTest(command, { block = [], allow = [] } = {}) {
  const text = started(command);
  const allowed = allow.map(a => new RegExp(`^${words(a)}(?![\\w-])`));
  for (const start of [...STARTS, ...block.map(b => `${words(b)}(?![\\w-])`)]) {
    for (const m of text.matchAll(new RegExp(`(${BEGIN})(${start})`, 'g'))) {
      const from = m.index + m[1].length, line = text.slice(from).split(/[;&|\n]/)[0].trim();
      if (/(?:^|\s)(?:--help|--version|--list|--listTests|--collect-only|--dry-run)(?=\s|$)/.test(line)) continue;
      if (allowed.some(a => a.test(line))) continue;
      return line;
    }
  }
  return null;
}
