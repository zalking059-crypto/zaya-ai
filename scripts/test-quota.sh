#!/usr/bin/env bash
# Quota / 429 handling test against a fake provider. Prints PASS/FAIL per check.
set -u
cd /home/sandbox/zaya-ai
APP=http://localhost:4308

rm -rf /tmp/qdata /tmp/fake-count.txt
DATA_DIR=/tmp/qdata PORT=4308 NODE_ENV=development AI_PROVIDER=gemini \
  GEMINI_API_KEY=fake-key GEMINI_BASE_URL=http://127.0.0.1:4400/v1 \
  node server/index.js > /tmp/q-app.log 2>&1 &
echo $! > /tmp/q.pid
for i in $(seq 1 60); do curl -sf $APP/api/ping >/dev/null 2>&1 && break; sleep 0.3; done
curl -s -c /tmp/q.txt -X POST -H 'Content-Type: application/json' \
  -d '{"name":"Quota User","email":"quota@zaya.test","password":"Passw0rd!23"}' $APP/api/auth/register >/dev/null

run_case() { # mode expected_grep label
  pkill -f "fake-provider.mjs" 2>/dev/null; sleep 0.3
  rm -f /tmp/fake-count.txt
  MODE=$1 node scripts/fake-provider.mjs > /tmp/fake.log 2>&1 &
  sleep 0.7
  OUT=$(curl -s -N -b /tmp/q.txt -X POST -H 'Content-Type: application/json' \
    -d '{"content":"hello there, quick question"}' $APP/api/chat)
  ATTEMPTS=$(cat /tmp/fake-count.txt 2>/dev/null || echo 0)
  echo "--- $3 (provider attempts: $ATTEMPTS)"
  echo "$OUT" | grep -q "$2" && echo "PASS  $3: matched $2" || { echo "FAIL  $3: missing $2"; echo "$OUT" | head -c 400; echo; }
}

echo "== case 1: daily quota exhausted"
run_case day '"code":"QUOTA_DAY"' "daily quota -> QUOTA_DAY"
pkill -f "fake-provider.mjs"; sleep 0.3
MODE=day node scripts/fake-provider.mjs > /tmp/fake.log 2>&1 &
sleep 0.7
RESET=$(curl -s -N -b /tmp/q.txt -X POST -H 'Content-Type: application/json' -d '{"content":"hello there, quick question"}' $APP/api/chat | grep -o '"resetAt":"[^"]*"' | head -1)
echo "   $RESET"
echo "   cairoTime: $(curl -s -N -b /tmp/q.txt -X POST -H 'Content-Type: application/json' -d '{"content":"hello again, quick"}' $APP/api/chat | grep -o '"cairoTime":"[^"]*"' | head -1)"

echo "== case 2: per-minute 429 then success (auto retry)"
run_case minute-then-ok '"type":"done"' "per-minute 429 retried"
[ "${ATTEMPTS:-0}" -ge 3 ] && echo "PASS  retried twice before answering ($ATTEMPTS attempts)" || echo "FAIL  expected 3 attempts, saw ${ATTEMPTS:-0}"

echo "== case 3: per-minute 429 keeps failing"
run_case minute-fail '"code":"RATE_LIMIT"' "busy provider -> RATE_LIMIT"
[ "${ATTEMPTS:-0}" -ge 3 ] && echo "PASS  gave up after $ATTEMPTS attempts" || echo "FAIL  expected 3 attempts, saw ${ATTEMPTS:-0}"

pkill -f "fake-provider.mjs"; kill "$(cat /tmp/q.pid)" 2>/dev/null
echo "--- app errors (codes only):"; grep "chat failed" /tmp/q-app.log | tail -4
true
