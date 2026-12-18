#!/usr/bin/env bash
# Security + limits regression test (SQLite, local). Prints PASS/FAIL per check.
set -u
cd /home/sandbox/zaya-ai
B=http://localhost:4305
export DATA_DIR=/tmp/secdata PORT=4305 ADMIN_EMAIL=admin@zaya.test NODE_ENV=development

rm -rf /tmp/secdata /tmp/sc-*.txt
start() { node server/index.js > /tmp/sec-server.log 2>&1 & echo $! > /tmp/sec.pid
  for i in $(seq 1 60); do curl -sf $B/api/ping >/dev/null 2>&1 && return 0; sleep 0.3; done
  echo "SERVER FAILED"; tail -20 /tmp/sec-server.log; exit 1; }
stop() { kill "$(cat /tmp/sec.pid)" 2>/dev/null; sleep 0.6; }
chk() { if [ "$2" = "$3" ]; then echo "PASS  $1  ($3)"; else echo "FAIL  $1  expected=$2 got=$3"; fi; }
code() { curl -s -o /tmp/sec-out.txt -w '%{http_code}' "$@"; }
post() { curl -s -o /tmp/sec-out.txt -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d "$2" "$B$1"; }

start

echo "== validation"
chk "weak password (no digit) -> 400" 400 "$(post /api/auth/register '{"name":"A B","email":"weak1@zaya.test","password":"abcdefgh"}')"
chk "weak password (no letter) -> 400" 400 "$(post /api/auth/register '{"name":"A B","email":"weak2@zaya.test","password":"12345678"}')"
chk "invalid email -> 400" 400 "$(post /api/auth/register '{"name":"A B","email":"not-an-email","password":"Passw0rd!23"}')"

echo "== registration rate limit (5 per IP per hour)"
chk "register u1 -> 201" 201 "$(curl -s -o /tmp/u1.json -w '%{http_code}' -c /tmp/sc-a.txt -X POST -H 'Content-Type: application/json' -d '{"name":"User One","email":"u1@zaya.test","password":"Passw0rd!23"}' $B/api/auth/register)"
chk "register u2 -> 201" 201 "$(curl -s -o /tmp/u2.json -w '%{http_code}' -c /tmp/sc-b.txt -X POST -H 'Content-Type: application/json' -d '{"name":"User Two","email":"u2@zaya.test","password":"Passw0rd!23"}' $B/api/auth/register)"
chk "6th register from same IP -> 429" 429 "$(post /api/auth/register '{"name":"User Three","email":"u3@zaya.test","password":"Passw0rd!23"}')"
echo "   body: $(head -c 120 /tmp/sec-out.txt)"

echo "== session cookie flags"
grep -q 'HttpOnly' /tmp/sc-a.txt && echo "PASS  cookie HttpOnly" || echo "FAIL  cookie HttpOnly"
COOKIE_HEADER=$(curl -s -D - -o /dev/null -X POST -H 'Content-Type: application/json' -d '{"email":"u1@zaya.test","password":"Passw0rd!23"}' $B/api/auth/login | grep -i 'set-cookie')
echo "$COOKIE_HEADER" | grep -qi 'samesite=lax' && echo "PASS  cookie SameSite=Lax" || echo "FAIL  cookie SameSite=Lax ($COOKIE_HEADER)"

echo "== ownership isolation (two accounts)"
CONV=$(curl -s -b /tmp/sc-a.txt -X POST -H 'Content-Type: application/json' -d '{"title":"private chat of u1"}' $B/api/conversations | jq -r '.conversation.id')
echo "   conversation: $CONV"
chk "u2 GET u1 conversation -> 404" 404 "$(code -b /tmp/sc-b.txt $B/api/conversations/$CONV)"
chk "u2 PATCH u1 conversation -> 404" 404 "$(code -b /tmp/sc-b.txt -X PATCH -H 'Content-Type: application/json' -d '{"title":"hijack"}' $B/api/conversations/$CONV)"
chk "u2 DELETE u1 conversation -> 404" 404 "$(code -b /tmp/sc-b.txt -X DELETE $B/api/conversations/$CONV)"
chk "u1 GET own conversation -> 200" 200 "$(code -b /tmp/sc-a.txt $B/api/conversations/$CONV)"
chk "u1 list has 1, u2 list has 0" "1/0" "$(curl -s -b /tmp/sc-a.txt $B/api/conversations | jq '.conversations|length')/$(curl -s -b /tmp/sc-b.txt $B/api/conversations | jq '.conversations|length')"

echo "== CSRF origin guard"
chk "cross-site POST -> 403 csrf" 403 "$(curl -s -o /tmp/sec-out.txt -w '%{http_code}' -b /tmp/sc-a.txt -X POST -H 'Content-Type: application/json' -H 'Origin: https://evil.example' -d '{"title":"csrf"}' $B/api/conversations)"
echo "   body: $(head -c 80 /tmp/sec-out.txt)"
chk "same-origin POST -> 201" 201 "$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/sc-a.txt -X POST -H 'Content-Type: application/json' -H "Origin: $B" -d '{"title":"same origin"}' $B/api/conversations)"
chk "no Origin (curl) -> 201" 201 "$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/sc-a.txt -X POST -H 'Content-Type: application/json' -d '{"title":"no origin"}' $B/api/conversations)"

echo "== login lockout (5 failures -> 15 min)"
for i in 1 2 3 4 5; do post /api/auth/login '{"email":"u2@zaya.test","password":"WrongPass1"}' >/dev/null; done
chk "6th wrong attempt -> 429" 429 "$(post /api/auth/login '{"email":"u2@zaya.test","password":"WrongPass1"}')"
chk "correct password while locked -> 429" 429 "$(post /api/auth/login '{"email":"u2@zaya.test","password":"Passw0rd!23"}')"
echo "   retry-after header: $(curl -s -D - -o /dev/null -X POST -H 'Content-Type: application/json' -d '{"email":"u2@zaya.test","password":"Passw0rd!23"}' $B/api/auth/login | grep -i retry-after | tr -d '\r')"
chk "unknown email same answer as wrong password -> 401" 401 "$(post /api/auth/login '{"email":"nobody@zaya.test","password":"Whatever1"}')"

echo "== password hint does not leak hash"
chk "no password_hash in /api/auth/me" yes "$(curl -s -b /tmp/sc-a.txt $B/api/auth/me | grep -ci 'password_hash\|bcrypt' | awk '{print ($1==0)?"yes":"no"}')"

stop

echo "== chat caps (separate instance with small caps)"
rm -rf /tmp/capdata
DATA_DIR=/tmp/capdata PORT=4306 MAX_MESSAGES_PER_CONVERSATION=2 MAX_DAILY_MESSAGES=4 MAX_CONVERSATIONS_PER_USER=3 NODE_ENV=development node server/index.js > /tmp/cap-server.log 2>&1 & echo $! > /tmp/cap.pid
C=http://localhost:4306
for i in $(seq 1 60); do curl -sf $C/api/ping >/dev/null 2>&1 && break; sleep 0.3; done
curl -s -c /tmp/sc-c.txt -X POST -H 'Content-Type: application/json' -d '{"name":"Cap User","email":"cap@zaya.test","password":"Passw0rd!23"}' $C/api/auth/register >/dev/null
CHAT=$(curl -s -N -b /tmp/sc-c.txt -X POST -H 'Content-Type: application/json' -d '{"content":"first message here"}' $C/api/chat)
CONV2=$(echo "$CHAT" | grep -o '"conversation":{"id":"[^"]*"' | head -1 | cut -d'"' -f6)
echo "   conversation: $CONV2"
echo "$CHAT" | grep -q '"type":"start"' && echo "PASS  message 1 accepted" || echo "FAIL  message 1 accepted"
chk "message 2 in full conversation (2/2 stored) -> 400" 400 "$(curl -s -o /tmp/sec-out.txt -w '%{http_code}' -b /tmp/sc-c.txt -X POST -H 'Content-Type: application/json' -d "{\"content\":\"second message\",\"conversationId\":\"$CONV2\"}" $C/api/chat)"
echo "   body: $(head -c 140 /tmp/sec-out.txt)"
echo "   body: $(head -c 140 /tmp/sec-out.txt)"
chk "conversation 2 under cap -> 201" 201 "$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/sc-c.txt -X POST -H 'Content-Type: application/json' -d '{"title":"second"}' $C/api/conversations)"
chk "conversation 3 under cap -> 201" 201 "$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/sc-c.txt -X POST -H 'Content-Type: application/json' -d '{"title":"third"}' $C/api/conversations)"
chk "conversation 4 over cap -> 400" 400 "$(curl -s -o /tmp/sec-out.txt -w '%{http_code}' -b /tmp/sc-c.txt -X POST -H 'Content-Type: application/json' -d '{"title":"fourth"}' $C/api/conversations)"
kill "$(cat /tmp/cap.pid)" 2>/dev/null
grep -i "error" /tmp/sec-server.log /tmp/cap-server.log | grep -v ExperimentalWarning | head -5
true
