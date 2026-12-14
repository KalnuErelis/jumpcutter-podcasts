#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
set -euo pipefail
build=${1:-dist-chromium}
for test in detector gain volume rust-recovery; do
  node "tests/$test.cjs" "$build"
done
node tests/voice-core.cjs
# Inspect binary and manifest integrity without requiring a previous release.
node tests/check-v5.cjs --modules "$build"
