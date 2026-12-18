#!/usr/bin/env bash
# Local admin-panel test (SQLite). Prints PASS/FAIL per check.
set -u
cd /home/sandbox/zaya-ai
B=http://localhost:4300
export DATA_DIR=/tmp/admdata PORT=4300 ADMIN_EMAIL=admin@zaya.test NODE_ENV=development

rm -rf /tmp/admdata /tmp/c-*.txt /tmp/adm-server*.log
start() { node server/index.js > /tmp/adm-server$1.log 2>&1 & echo $! > /tmp/adm.pid
  for i in $(seq 1 60); do curl -sf $B/api/config >/dev/null 2>&1 && return 0; sleep 0.3; done
  echo "SERVER FAILED TO START"; tail -20 /tmp/adm-server$1.log; exit 1; }
stop() { kill "$(cat /tmp/adm.pid)" 2>/dev/null; sleep 0.7; }

chk() { # name expected actual
  if [ "$2" = "$3" ]; then echo "PASS  $1  ($3)"; else echo "FAIL  $1  expected=$2 got=$3"; fi
}
code() { curl -s -o /tmp/out.txt -w '%{http_code}' "$@"; }

start 1
echo "== boot log"; head -6 /tmp/adm-server1.log

curl -s -c /tmp/c-user.txt -X POST $B/api/auth/register -H 'Content-Type: application/json' \
  -d '{"name":"Test User","email":"tester@zaya.test","password":"Passw0rd!23"}' >/dev/null
curl -s -c /tmp/c-admin.txt -X POST $B/api/auth/register -H 'Content-Type: application/json' \
  -d '{"name":"Owner","email":"admin@zaya.test","password":"Passw0rd!23"}' >/dev/null

chk "normal user /admin -> 404" 404 "$(code -b /tmp/c-user.txt $B/admin)"
chk "normal user /api/admin/overview -> 404" 404 "$(code -b /tmp/c-user.txt $B/api/admin/overview)"
chk "logged out /admin -> 404" 404 "$(code $B/admin)"
chk "normal user /api/admin/settings -> 404" 404 "$(code -b /tmp/c-user.txt -X PATCH -H 'Content-Type: application/json' -d '{"site_name":"x"}' $B/api/admin/settings)"

stop; start 2
echo "== restart log"; head -6 /tmp/adm-server2.log

curl -s -c /tmp/c-admin.txt -X POST $B/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@zaya.test","password":"Passw0rd!23"}' >/dev/null
chk "admin /admin -> 200" 200 "$(code -b /tmp/c-admin.txt $B/admin)"
chk "admin /admin serves admin.html" yes "$(grep -c 'adm-tabs' /tmp/out.txt >/dev/null && echo yes || echo no)"
chk "admin overview -> 200" 200 "$(code -b /tmp/c-admin.txt $B/api/admin/overview)"
echo "   overview:"; jq -c '{stats: .stats, users: [.users[] | {email, isAdmin, disabled}], logins: (.logins|length), settings}' /tmp/out.txt

echo "== admin login audit row present"
chk "admin_logins rows >=1" yes "$(jq -r '.logins|length' /tmp/out.txt | awk '{print ($1>=1)?"yes":"no"}')"

echo "== settings: site name + registration closed + model"
curl -s -b /tmp/c-admin.txt -X PATCH -H 'Content-Type: application/json' \
  -d '{"site_name":"ZAYA Admin Test","registration_open":"false","default_model":"gemini-3.5-flash-lite"}' $B/api/admin/settings >/dev/null
curl -s $B/api/config | jq -c '{site, model}' 
chk "config site.name applied" "ZAYA Admin Test" "$(curl -s $B/api/config | jq -r '.site.name')"
chk "config registrationOpen false" "false" "$(curl -s $B/api/config | jq -r '.site.registrationOpen')"
chk "register while closed -> 403" 403 "$(code -X POST -H 'Content-Type: application/json' -d '{"name":"Nope User","email":"nope@zaya.test","password":"Passw0rd!23"}' $B/api/auth/register)"
curl -s -b /tmp/c-admin.txt -X PATCH -H 'Content-Type: application/json' -d '{"registration_open":"true"}' $B/api/admin/settings >/dev/null
chk "register reopened -> 201" 201 "$(code -X POST -H 'Content-Type: application/json' -d '{"name":"Nope User","email":"nope@zaya.test","password":"Passw0rd!23"}' $B/api/auth/register)"

echo "== disable user"
UID_T=$(curl -s -b /tmp/c-admin.txt $B/api/admin/users | jq -r '.users[] | select(.email=="tester@zaya.test") | .id')
chk "disable -> 200" 200 "$(code -b /tmp/c-admin.txt -X POST -H 'Content-Type: application/json' -d '{"disabled":true}' $B/api/admin/users/$UID_T/disable)"
chk "disabled user old session /api/auth/me -> 401" 401 "$(code -b /tmp/c-user.txt $B/api/auth/me)"
chk "disabled user login -> 403" 403 "$(code -X POST -H 'Content-Type: application/json' -d '{"email":"tester@zaya.test","password":"Passw0rd!23"}' $B/api/auth/login)"
chk "disabled user /api/conversations -> 401" 401 "$(code -b /tmp/c-user.txt $B/api/conversations)"
chk "re-enable -> 200" 200 "$(code -b /tmp/c-admin.txt -X POST -H 'Content-Type: application/json' -d '{"disabled":false}' $B/api/admin/users/$UID_T/disable)"
chk "re-enabled login -> 200" 200 "$(code -X POST -H 'Content-Type: application/json' -d '{"email":"tester@zaya.test","password":"Passw0rd!23"}' $B/api/auth/login)"

echo "== cannot modify admin / no password exposure"
UID_A=$(curl -s -b /tmp/c-admin.txt $B/api/admin/users | jq -r '.users[] | select(.email=="admin@zaya.test") | .id')
chk "disable admin -> 400" 400 "$(code -b /tmp/c-admin.txt -X POST -H 'Content-Type: application/json' -d '{"disabled":true}' $B/api/admin/users/$UID_A/disable)"
chk "users payload has no password fields" yes "$(curl -s -b /tmp/c-admin.txt $B/api/admin/users | grep -ci 'password\|hash\|api_key' | awk '{print ($1==0)?"yes":"no"}')"

echo "== conversations"
chk "admin conversations -> 200" 200 "$(code -b /tmp/c-admin.txt $B/api/admin/conversations)"
curl -s -b /tmp/c-admin.txt "$B/api/admin/conversations?search=tester" | jq -c '{n: (.conversations|length)}'

echo "== delete user"
chk "delete tester -> 200" 200 "$(code -b /tmp/c-admin.txt -X DELETE $B/api/admin/users/$UID_T)"
chk "tester gone" 0 "$(curl -s -b /tmp/c-admin.txt $B/api/admin/users | jq '[.users[] | select(.email=="tester@zaya.test")] | length')"
chk "deleted user login -> 401" 401 "$(code -X POST -H 'Content-Type: application/json' -d '{"email":"tester@zaya.test","password":"Passw0rd!23"}' $B/api/auth/login)"

echo "== static pages"
chk "/privacy.html -> 200" 200 "$(code $B/privacy.html)"
chk "/js/admin.js -> 200" 200 "$(code $B/js/admin.js)"
chk "/css/admin.css -> 200" 200 "$(code $B/css/admin.css)"

stop
echo "== server errors (if any)"; grep -i "error\|unhandled" /tmp/adm-server1.log /tmp/adm-server2.log | head -10
