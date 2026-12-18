#!/usr/bin/env bash
# Google sign-in flow against a fake Google server (no real credentials).
set -u
cd /home/sandbox/zaya-ai
APP=http://localhost:4320
chk() { if [ "$2" = "$3" ]; then echo "PASS  $1 ($3)"; else echo "FAIL  $1 expected=$2 got=$3"; fi; }

rm -rf /tmp/gdata
pkill -f "server/index.js" 2>/dev/null; pkill -f fake-google 2>/dev/null; sleep 0.7
FAKE_GOOGLE_EMAIL=guser@zaya.test node scripts/fake-google.mjs > /tmp/fake-google.log 2>&1 &
sleep 0.8

start() {
  DATA_DIR=/tmp/gdata PORT=4320 NODE_ENV=development AI_PROVIDER=mock \
    GOOGLE_CLIENT_ID=test-client-id GOOGLE_CLIENT_SECRET=test-secret \
    GOOGLE_AUTH_URL=http://127.0.0.1:4420/authorize GOOGLE_TOKEN_URL=http://127.0.0.1:4420/token \
    GOOGLE_USERINFO_URL=http://127.0.0.1:4420/userinfo PUBLIC_URL=http://localhost:4320 \
    node server/index.js > /tmp/google-app.log 2>&1 &
  echo $! > /tmp/google.pid
  for i in $(seq 1 60); do curl -sf $APP/api/ping >/dev/null 2>&1 && return 0; sleep 0.3; done
  echo "APP FAILED"; tail -10 /tmp/google-app.log; exit 1
}
stop() { kill "$(cat /tmp/google.pid)" 2>/dev/null; sleep 0.6; }

start
echo "== status flag"
chk "google status enabled" "true" "$(curl -s $APP/api/auth/google/status | jq -r '.enabled')"

echo "== full sign-in (new account)"
curl -s -c /tmp/g.txt -o /dev/null -D /tmp/g-headers.txt "$APP/auth/google"
grep -qi 'location: http://127.0.0.1:4420/authorize' /tmp/g-headers.txt && echo "PASS  redirects to Google authorize" || { echo "FAIL  redirects to Google authorize"; head -5 /tmp/g-headers.txt; }
grep -q 'scope=openid+email+profile\|scope=openid%20email%20profile' /tmp/g-headers.txt && echo "PASS  scope is openid email profile" || echo "FAIL  scope"
STATE=$(grep -o 'state=[a-f0-9]*' /tmp/g-headers.txt | head -1 | cut -d= -f2)
echo "   state: ${STATE:0:8}…"
# follow the whole browser flow
FINAL=$(curl -s -L -b /tmp/g.txt -c /tmp/g.txt -o /tmp/g-final.txt -w '%{http_code} %{url_effective}' "$APP/auth/google")
echo "   final: $FINAL"
chk "signed in after callback" "guser@zaya.test" "$(curl -s -b /tmp/g.txt $APP/api/auth/me | jq -r '.user.email')"
UID1=$(curl -s -b /tmp/g.txt $APP/api/auth/me | jq -r '.user.id')
echo "   user id: $UID1"

echo "== sign out, then sign in again (no duplicate account)"
curl -s -b /tmp/g.txt -c /tmp/g.txt -X POST $APP/api/auth/logout >/dev/null
chk "session cleared" 401 "$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/g.txt $APP/api/auth/me)"
curl -s -L -b /tmp/g.txt -c /tmp/g.txt -o /dev/null "$APP/auth/google"
chk "same account on second sign-in" "$UID1" "$(curl -s -b /tmp/g.txt $APP/api/auth/me | jq -r '.user.id')"
chk "only one user row" 1 "$(curl -s -b /tmp/g.txt $APP/api/auth/me >/dev/null; node -e "
const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('/tmp/gdata/zaya.db');
console.log(db.prepare('select count(*) as n from users').get().n)" 2>/dev/null || echo 0)"

echo "== state check"
chk "missing state -> login_error" "oauth_state" "$(curl -s -o /dev/null -w '%{redirect_url}' "$APP/auth/google/callback?code=fake-code&state=wrong" | sed 's/.*login_error=//')"
chk "bad state does not sign anyone in" 401 "$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/g.txt $APP/api/auth/me)"

echo "== denied consent"
pkill -f fake-google; sleep 0.4
FAKE_GOOGLE_DENY=1 node scripts/fake-google.mjs > /tmp/fake-google.log 2>&1 &
sleep 0.8
chk "denied -> login_error=oauth_denied" "oauth_denied" "$(curl -s -L -b /tmp/g.txt -o /dev/null -w '%{url_effective}' "$APP/auth/google" | sed 's/.*login_error=//')"
pkill -f fake-google; sleep 0.4
FAKE_GOOGLE_EMAIL=guser@zaya.test node scripts/fake-google.mjs > /tmp/fake-google.log 2>&1 &
sleep 0.8

echo "== disabled account cannot sign in"
node -e "
const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('/tmp/gdata/zaya.db');
db.prepare(\"update users set disabled=1 where email='guser@zaya.test'\").run();
console.log('disabled');"
chk "disabled -> login_error=account_disabled" "account_disabled" "$(curl -s -L -b /tmp/g.txt -c /tmp/g.txt -o /dev/null -w '%{url_effective}' "$APP/auth/google" | sed 's/.*login_error=//')"
node -e "
const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('/tmp/gdata/zaya.db');
db.prepare(\"update users set disabled=0 where email='guser@zaya.test'\").run();"

echo "== callback rate limit"
CODES=""
for i in $(seq 1 22); do C=$(curl -s -o /dev/null -w '%{http_code}' "$APP/auth/google/callback?code=fake-code&state=x"); CODES="$CODES $C"; done
echo "   codes: $CODES" | cut -c1-120
echo "$CODES" | grep -q 429 && echo "PASS  callback is rate limited" || echo "FAIL  callback is rate limited"

echo "== unconfigured server keeps the button hidden"
stop
DATA_DIR=/tmp/gdata PORT=4321 NODE_ENV=development AI_PROVIDER=mock node server/index.js > /tmp/google-off.log 2>&1 &
echo $! > /tmp/google-off.pid
for i in $(seq 1 60); do curl -sf http://localhost:4321/api/ping >/dev/null 2>&1 && break; sleep 0.3; done
chk "status disabled without credentials" "false" "$(curl -s http://localhost:4321/api/auth/google/status | jq -r '.enabled')"
chk "/auth/google -> 503 when unconfigured" 503 "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:4321/auth/google)"
kill "$(cat /tmp/google-off.pid)" 2>/dev/null
pkill -f fake-google
echo "--- app errors:"; grep -i "google" /tmp/google-app.log | tail -4
true
