#!/usr/bin/env bash
# Usage meter, 80% warning data, and server-side enforcement of the daily limit.
set -u
cd /home/sandbox/zaya-ai
PORT=4240
BASE="http://localhost:$PORT"
pkill -f "server/index.js" 2>/dev/null
sleep 0.5
rm -rf /tmp/udata
start() {
  DATA_DIR=/tmp/udata PORT=$PORT NODE_ENV=development AI_PROVIDER=mock MAX_DAILY_MESSAGES=3 \
    ADMIN_EMAIL=admin@zaya.test node server/index.js > /tmp/u.log 2>&1 &
  for i in $(seq 1 60); do curl -sf "$BASE/api/ping" >/dev/null 2>&1 && return 0; sleep 0.3; done
  echo "server did not start"; tail -20 /tmp/u.log; exit 1
}
start
curl -s -X POST -H 'Content-Type: application/json' \
  -d '{"name":"Usage Test","email":"usage@zaya.test","password":"Passw0rd!23"}' \
  -c /tmp/u.jar "$BASE/api/auth/register" -o /dev/null -w 'register %{http_code}\n'

echo '--- /api/usage right after signup ---'
curl -s -b /tmp/u.jar "$BASE/api/usage" | python3 -c "import json,sys;d=json.load(sys.stdin);print('daily:',d['daily']);print('other caps:',d['conversation'],d['conversations'],d['input'],d['perMinute'])"

echo '--- three messages (limit is 3 for this run) ---'
for i in 1 2 3 4; do
  CODE=$(curl -s -m 60 -N -b /tmp/u.jar -X POST -H 'Content-Type: application/json' \
    -d "{\"content\":\"رسالة رقم $i\"}" "$BASE/api/chat" -o /tmp/u-$i.txt -w '%{http_code}')
  USED=$(curl -s -b /tmp/u.jar "$BASE/api/usage" | python3 -c "import json,sys;print(json.load(sys.stdin)['daily']['used'])")
  echo "  message $i -> http $CODE | used=$USED"
done

echo '--- the 4th request body (server-side refusal) ---'
cat /tmp/u-4.txt | head -c 300; echo
python3 - <<'EOF'
import json
body = json.load(open('/tmp/u-4.txt'))
print('error:', body.get('error'), '| limit in message:', '3' in body.get('message',''), '| usage included:', 'usage' in body)
print('usage daily:', body.get('usage',{}).get('daily'))
EOF

echo '--- /api/usage at the limit ---'
curl -s -b /tmp/u.jar "$BASE/api/usage" | python3 -c "import json,sys;d=json.load(sys.stdin)['daily'];print('used',d['used'],'remaining',d['remaining'],'percent',d['percent'],'resetsAt',d['resetsAt'])"

echo '--- admin usage panel ---'
node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('/tmp/udata/zaya.db');db.prepare('update users set is_admin=1 where email=?').run('usage@zaya.test')" 2>/dev/null
curl -s -c /tmp/ua.jar -X POST -H 'Content-Type: application/json' -d '{"email":"usage@zaya.test","password":"Passw0rd!23"}' "$BASE/api/auth/login" -o /dev/null
curl -s -b /tmp/ua.jar "$BASE/api/admin/usage" | python3 -c "import json,sys;d=json.load(sys.stdin);print('requests',d['usage']['requests'],'errors',d['usage']['errors'],'limitHits',d['usage']['limitHits']);print('codes',d['usage']['codes']);print('limits',d['limits'])"
curl -s -X POST -H 'Content-Type: application/json' -d '{"name":"Plain User","email":"plain@zaya.test","password":"Passw0rd!23"}' -c /tmp/up.jar "$BASE/api/auth/register" -o /dev/null
echo "non-admin /api/admin/usage: $(curl -s -o /dev/null -w '%{http_code}' -b /tmp/up.jar "$BASE/api/admin/usage") (want 404)"
pkill -f "server/index.js" 2>/dev/null
true
