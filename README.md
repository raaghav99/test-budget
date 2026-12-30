# test-budget

**Tests only get what you leave free.** A hook for [Claude Code](https://code.claude.com/docs).

<a href="https://raaghav99.github.io/test-budget/"><img src="assets/how-it-works.svg" width="840" alt="Animation: a tank stands for your computer, with a line at 70 percent. Blue is your own work, red is tests. Red fills only what is free under the line. You start a video call, blue rises and red gives way. When there is no room, the test runs through a pipe to GitHub. The pipe to a paid cloud opens only after you say yes."></a>

**[Try it on the page and choose your limits](https://raaghav99.github.io/test-budget/)**

## The idea

Claude Code runs a lot of tests, often in several sessions at once, and your computer freezes while you work on it. Here you say what tests may use:

- **your computer:** for example 70 % of the processor, all sessions together, and 1.5 GB of memory always free
- **GitHub:** for example 2000 minutes a month
- **a cloud or server you pay for:** for example $5 a month, and ask me from $2

When you need the computer, the tests get slower. When there is no room, they go to the next place you allowed.

## Install

You need [Node](https://nodejs.org) 18.17 or newer and git. In PowerShell, Git Bash or the terminal of Mac and Linux:

```sh
git clone https://github.com/raaghav99/test-budget "$HOME/.claude/test-budget"
node "$HOME/.claude/test-budget/budget.mjs" install --cpu 70 --github 0
```

Start a new Claude Code session and say "run the tests". `check` instead of `install …` looks whether everything is all right.

To update: `git -C "$HOME/.claude/test-budget" pull`. To remove it: `uninstall`, then delete the folder.

## Your limits

Each command below comes after `node "$HOME/.claude/test-budget/budget.mjs"`. Or tell Claude: "set my test budget to 50 percent".

| Command | What it does |
|---|---|
| `status` | how busy the computer is, what is used this month |
| `set cpu 50` | tests may fill the computer up to 50 % |
| `set tests 2` | at most 2 tests at once |
| `set memory 2` | 2 GB of memory always stay free |
| `set github 2000` | GitHub minutes a month, `0` switches it off |
| `run "npm test"` | run a test under the budget |
| `github "npm test" "npm run lint"` | several commands side by side on GitHub |

They are written in `~/.claude/test-budget.json`. There you can also add a cloud and your own words, see [the example](examples/test-budget.json):

- `block`: more commands that must go through the budget, like `docker build`
- `allow`: tests that may start directly

A project cannot change your limits.

## GitHub

Needs the program [`gh`](https://cli.github.com), signed in. The files that git knows are sent to a branch of its own, tested on a Linux machine and the branch is deleted. New files that were never added to git, such as `.env`, stay with you.

- **Public repository?** Others could read your unfinished changes and the log. So it is off until you say `set github-public yes`.
- **Preparation:** `npm ci`, `pnpm`, `yarn` and `requirements.txt` are found by themselves. For anything else put a file `test-budget.json` into your project: `{ "setup": "your command" }`

## A cloud or your own server

You write one command that runs a test there; it gets the test as `$TEST_COMMAND`. An [example for a server over ssh](examples/server-over-ssh.sh) is included. In your settings:

```json
"clouds": [{ "name": "My server", "currency": "$", "perMonth": 5, "askAbove": 2, "perRun": 0.05, "command": "bash ~/server-over-ssh.sh" }]
```

Under $2 it starts by itself, from there Claude has to ask you, at $5 it ends. It counts with the price you enter and does not see the real bill, so set a limit at your provider too.

## How the limit works

- **Windows** puts the test and everything it starts into a [job object](https://learn.microsoft.com/windows/win32/procthread/job-objects) with a hard processor cap.
- **Mac and Linux** have no such switch for everybody. There the test is paused for parts of every tenth of a second.
- Every 2 seconds each test looks at the whole computer and takes an equal part of what is free under your limit.
- No room for a minute, or too little memory: the test that started last is stopped, with everything it started. The others go on.

Measured twice with a program that wants every thread, limit 40 %:

| | Whole computer, average | Highest moment |
|---|---|---|
| Windows on GitHub, 2 threads | 42 to 49 % | 76 to 78 % |
| Mac on GitHub, 5 threads | 40 to 47 % | 60 to 74 % |
| Linux on GitHub, 2 threads | 40 to 45 % | 56 to 67 % |

## Good to know

- **It limits tests, not your other programs.** If those need more than your limit, the computer goes over it. Short peaks happen too, as the table shows.
- **It is a rule for Claude, not a lock.** The usual test commands of JavaScript, Python, Java, Go, Rust, .NET, Ruby, PHP, Swift and Flutter are known. A script with another name that starts tests inside is not noticed until you add it to `block`.
- **Slower tests can time out.** When the limit slowed a test down, it says so at the end.
- Claude Code asks for your permission for the new command as for any other. Do not allow it once and for all: it can start whatever is written behind `run`.
- Exit codes: `75` no room or no budget now, `90` this tool failed, anything else comes from your test.

Tests of the tool itself: `npm test`, about 45 seconds. MIT license.
