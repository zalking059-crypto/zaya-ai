#!/usr/bin/env bash
# Local mobile pass: fresh SQLite db, promoted admin, then the mobile checks.
set -u
cd /home/sandbox/zaya-ai
pkill -f "server/index.js" 2>/dev/null
sleep 0.6
rm -rf /tmp/mdata
start() {
  DATA_DIR=/tmp/mdata PORT=4190 NODE_ENV=development AI_PROVIDER=mock ADMIN_EMAIL=admin@zaya.test \
    node server/index.js > /tmp/m-server.log 2>&1 &
  for i in $(seq 1 60); do curl -sf http://localhost:4190/api/ping >/dev/null 2>&1 && return 0; sleep 0.4; done
  echo "server did not start"; tail -20 /tmp/m-server.log; exit 1
}
start
curl -s -X POST -H 'Content-Type: application/json' \
  -d '{"name":"Owner","email":"admin@zaya.test","password":"Passw0rd!23"}' \
  http://localhost:4190/api/auth/register >/dev/null
pkill -f "server/index.js"; sleep 0.8
start
BASE_URL=http://localhost:4190 node scripts/test-mobile.mjs 2>&1 | grep -E '^(PASS|FAIL|auth |shell |drawer |admin |problems)'
pkill -f "server/index.js" 2>/dev/null
true
