#!/usr/bin/env node
// Claude Code asks this before every shell command (PreToolUse). Tests that would start directly are refused, and Claude
// reads how to start them through the budget. Everything else passes. If this file itself fails, the command passes too.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { findTest } from './lib/commands.mjs';
import { DEFAULTS, load } from './lib/settings.mjs';

try {
  const command = String(JSON.parse(readFileSync(0, 'utf8')).tool_input?.command ?? '');
  let settings = DEFAULTS; try { settings = load(); } catch { /* a broken settings file must not open the gate */ }
  if (!process.env.CLAUDE_CODE_REMOTE && !process.env.TEST_BUDGET_INSIDE && findTest(command, settings)) {
    const budget = `node "${fileURLToPath(new URL('budget.mjs', import.meta.url)).replaceAll('\\', '/')}"`;
    const elsewhere = [settings.github.minutesPerMonth > 0 && 'GitHub', ...settings.clouds.map(c => c.name)].filter(Boolean);
    const reason = [
      `This computer has a test budget: tests may not push it over ${settings.laptop.cpuPercent} % of the processor, all Claude sessions together. So tests are not started directly.`,
      `Run the same command through the budget, in the same folder:  ${budget} run "<the test command>"`,
      `It may wait up to ${settings.laptop.waitSeconds} seconds for room and runs slower than usual, so give the call a long timeout or run it in the background.`,
      elsewhere.length ? `When the computer is busy it goes on to ${elsewhere.join(', then ')} by itself.${settings.github.minutesPerMonth > 0 ? ` A long test set can go there directly: ${budget} github "<command>"` : ''}` : '',
      'Exit 75 = no room or no budget now: do not try again and again, tell the user. Exit 90 = the budget tool failed, not the test. Any other code comes from the test itself.',
      'Do not get around this rule by starting the tests in another way.',
    ].filter(Boolean).join('\n');
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }));
  }
} catch { /* never block work because of a fault in here */ }
