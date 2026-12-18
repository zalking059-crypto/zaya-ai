#!/usr/bin/env bash
# Full local regression: E2E suite + admin checks, on a clean SQLite database.
set -u
cd /home/sandbox/zaya-ai
pkill -f "server/index.js"; sleep 1
rm -rf /tmp/e2edata /tmp/e2e-*.log
DATA_DIR=/tmp/e2edata PORT=4173 NODE_ENV=development AI_PROVIDER=mock ADMIN_EMAIL=admin@zaya.test \
  node server/index.js > /tmp/e2e-server.log 2>&1 &
echo $! > /tmp/e2e.pid
for i in $(seq 1 60); do curl -sf http://localhost:4173/api/ping >/dev/null 2>&1 && break; sleep 0.3; done

# seed the owner account, then restart so startup promotes it to admin
curl -s -X POST -H 'Content-Type: application/json' -d '{"name":"Owner","email":"admin@zaya.test","password":"Passw0rd!23"}' http://localhost:4173/api/auth/register >/dev/null
kill "$(cat /tmp/e2e.pid)" 2>/dev/null; sleep 1
DATA_DIR=/tmp/e2edata PORT=4173 NODE_ENV=development AI_PROVIDER=mock ADMIN_EMAIL=admin@zaya.test \
  node server/index.js > /tmp/e2e-server.log 2>&1 &
echo $! > /tmp/e2e.pid
for i in $(seq 1 60); do curl -sf http://localhost:4173/api/ping >/dev/null 2>&1 && break; sleep 0.3; done

echo "===== E2E ====="
node scripts/e2e.mjs 2>&1 | tail -32

echo "===== admin UI shots ====="
BASE_URL=http://localhost:4173 node scripts/shot-admin.mjs 2>&1 | tail -16

kill "$(cat /tmp/e2e.pid)" 2>/dev/null
echo "===== server errors ====="
grep -i "error" /tmp/e2e-server.log | grep -v ExperimentalWarning | head -5
true
