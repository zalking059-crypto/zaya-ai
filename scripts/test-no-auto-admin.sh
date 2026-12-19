#!/usr/bin/env bash
# No code path may grant admin. Registers the owner's email on a fresh database
# (with ADMIN_EMAIL set), restarts, and proves the account stays a normal user.
set -u
cd /home/sandbox/zaya-ai
PORT=4230
pkill -f "server/index.js" 2>/dev/null
sleep 0.5
rm -rf /tmp/adata2
start() {
  DATA_DIR=/tmp/adata2 PORT=$PORT NODE_ENV=development AI_PROVIDER=mock ADMIN_EMAIL=zalking059@gmail.com \
    node server/index.js > /tmp/a2.log 2>&1 &
  for i in $(seq 1 60); do curl -sf "http://localhost:$PORT/api/ping" >/dev/null 2>&1 && return 0; sleep 0.3; done
  echo "server did not start"; tail -20 /tmp/a2.log; exit 1
}
start

echo "--- register with the owner email on a fresh DB (ADMIN_EMAIL is set) ---"
curl -s -X POST -H 'Content-Type: application/json' \
  -d '{"name":"Impostor","email":"zalking059@gmail.com","password":"Passw0rd!23"}' \
  "http://localhost:$PORT/api/auth/register" |
  python3 -c "import json,sys; d=json.load(sys.stdin); print('isAdmin in the response:', d['user']['isAdmin'])"

echo "--- restart the server ---"
pkill -f "server/index.js"
sleep 0.8
start

node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('/tmp/adata2/zaya.db');console.log('db rows:', JSON.stringify(db.prepare('select email,is_admin from users').all()))" 2>/dev/null

curl -s -X POST -H 'Content-Type: application/json' \
  -d '{"email":"zalking059@gmail.com","password":"Passw0rd!23"}' \
  "http://localhost:$PORT/api/auth/login" -c /tmp/imp.jar -o /dev/null -w 'login %{http_code}\n'
echo "api/admin/overview as that account: $(curl -s -o /dev/null -w '%{http_code}' -b /tmp/imp.jar "http://localhost:$PORT/api/admin/overview") (want 404)"
echo "/admin as that account:            $(curl -s -o /dev/null -w '%{http_code}' -b /tmp/imp.jar "http://localhost:$PORT/admin") (want 404)"

pkill -f "server/index.js" 2>/dev/null
true
