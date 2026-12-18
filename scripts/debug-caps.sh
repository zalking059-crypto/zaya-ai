#!/usr/bin/env bash
set -u
cd /home/sandbox/zaya-ai
pkill -f "server/index.js"; sleep 1
rm -rf /tmp/cap2
DATA_DIR=/tmp/cap2 PORT=4307 MAX_CONVERSATIONS_PER_USER=1 MAX_MESSAGES_PER_CONVERSATION=2 MAX_DAILY_MESSAGES=50 NODE_ENV=development node server/index.js > /tmp/cap2.log 2>&1 &
echo $! > /tmp/cap2.pid
C=http://localhost:4307
for i in $(seq 1 60); do curl -sf $C/api/ping >/dev/null 2>&1 && break; sleep 0.3; done
curl -s -c /tmp/cc.txt -X POST -H 'Content-Type: application/json' -d '{"name":"Cap User","email":"cap@zaya.test","password":"Passw0rd!23"}' $C/api/auth/register >/dev/null
echo "conv1: $(curl -s -o /dev/null -w '%{http_code}' -b /tmp/cc.txt -X POST -H 'Content-Type: application/json' -d '{"title":"one"}' $C/api/conversations)"
echo "conv2 with cap=1: $(curl -s -o /tmp/capout.txt -w '%{http_code}' -b /tmp/cc.txt -X POST -H 'Content-Type: application/json' -d '{"title":"two"}' $C/api/conversations)"
echo "  body: $(head -c 140 /tmp/capout.txt)"
kill "$(cat /tmp/cap2.pid)" 2>/dev/null
echo "--- server log:"; tail -5 /tmp/cap2.log
