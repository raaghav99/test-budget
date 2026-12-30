#!/usr/bin/env bash
# Runs one test on your own server. test-budget starts this file in your project and gives it the test as $TEST_COMMAND.
# Change the two lines below. Your server needs ssh with a key, tar, and whatever your tests need.
SERVER="${SERVER:-me@my-server.example}"
SETUP="${SETUP:-npm ci}"

set -euo pipefail
# a folder of its own for each run; only files that git knows, so no .env and no node_modules
git ls-files -z | tar --null -T - -cz | ssh "$SERVER" "
  D=\$(mktemp -d); trap 'rm -rf \"\$D\"' EXIT; cd \"\$D\"; tar xz
  ( $SETUP ) || exit 1
  $TEST_COMMAND"

# If you know what the run really cost, print it. Otherwise the price from your settings counts:
# echo "TEST_BUDGET_COST 0.04"
