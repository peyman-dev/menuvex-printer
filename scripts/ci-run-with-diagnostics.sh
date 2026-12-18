#!/usr/bin/env bash
# Run a CI command normally, but mirror its last output lines into a GitHub annotation on failure.
# This keeps the useful compiler/test context available via the Checks API when the hosted log
# archive cannot be fetched by the build reviewer. Do not echo environment variables or secrets.
set -u

label="$1"
shift
safe_label="${label//[^A-Za-z0-9_.-]/_}"
log_file="${TMPDIR:-/tmp}/menuvex-${safe_label}.log"

set +e
"$@" 2>&1 | tee "$log_file"
status=${PIPESTATUS[0]}
set -e

if [[ "$status" -ne 0 ]]; then
  message="$(tail -n 60 "$log_file" | sed -e 's/%/%25/g' -e 's/\r/%0D/g' | sed ':a;N;$!ba;s/\n/%0A/g')"
  # Keep the workflow command below GitHub's annotation size limit while preserving the tail.
  if (( ${#message} > 12000 )); then
    message="${message: -12000}"
  fi
  printf '::error title=%s failed::%s\n' "$label" "$message"
fi

exit "$status"
