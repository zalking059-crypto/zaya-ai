#!/usr/bin/env bash
# Seed a few real visit/sign-in rows with a @zaya.test account, then shoot the tab.
set -u
cd /home/sandbox/zaya-ai
B=https://zaya-ai-bq3x.onrender.com
ANDROID='Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120 Mobile Safari/537.36'
WIN='Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/121 Safari/537.36'
IPHONE='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.0 Mobile/15E148 Safari/604.1'

curl -s -c /tmp/zt2.jar -X POST -H 'Content-Type: application/json' -H "Origin: $B" \
  -d '{"name":"Test Visitor","email":"ztest.demo@zaya.test","password":"Passw0rd!23"}' \
  -A "$ANDROID" "$B/api/auth/register" -o /dev/null -w 'register %{http_code}\n'
sleep 1
curl -s -b /tmp/zt2.jar -c /tmp/zt2.jar -X POST -H 'Content-Type: application/json' -H "Origin: $B" \
  -d '{"email":"ztest.demo@zaya.test","password":"Passw0rd!23"}' \
  -A "$WIN" "$B/api/auth/login" -o /dev/null -w 'login %{http_code}\n'
sleep 1
curl -s -o /dev/null -A "$IPHONE" "$B/privacy.html"
curl -s -o /dev/null -A "$ANDROID" "$B/"
sleep 2

SESSION_FILE=/tmp/owner-session.txt BASE_URL="$B" node scripts/shot-visits.mjs 2>&1 | tail -10
