#!/usr/bin/env bash
set -euo pipefail

PORT="${PORT:-8787}"
BASE="http://127.0.0.1:${PORT}"
LOG=".wrangler-dev.log"
SUITE="${1:-all}"

cleanup() {
  if [[ -n "${DEV_PID:-}" ]]; then
    # The npx wrapper spawns cli.js + workerd children; kill the whole
    # process group (setsid makes DEV_PID its group leader).
    kill -- "-$DEV_PID" 2>/dev/null || kill "$DEV_PID" 2>/dev/null || true
    for _ in $(seq 1 20); do
      kill -0 -- "$DEV_PID" 2>/dev/null || break
      sleep 0.1
    done
    kill -9 -- "-$DEV_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

echo ">> starting wrangler dev on :$PORT (suite=$SUITE)"
setsid npx wrangler dev --port "$PORT" >"$LOG" 2>&1 &
DEV_PID=$!

for _ in $(seq 1 90); do
  if curl -sf "$BASE/" >/dev/null 2>&1; then break; fi
  if ! kill -0 "$DEV_PID" 2>/dev/null; then
    echo "!! wrangler dev exited:"; tail -40 "$LOG"; exit 1
  fi
  sleep 1
done

echo ">> running suite: $SUITE"
curl -sf "$BASE/test?suite=$SUITE" | node -e '
  let s = ""; process.stdin.on("data", (c) => (s += c)); process.stdin.on("end", () => {
    const r = JSON.parse(s);
    console.log(`summary: pass=${r.summary.pass} fail=${r.summary.fail} skip=${r.summary.skip}`);
    for (const x of r.results) console.log(`  [${x.status}] ${x.suite}/${x.name}: ${x.detail}`);
  });
'
echo ">> done"
