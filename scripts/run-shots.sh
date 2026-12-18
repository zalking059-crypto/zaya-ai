#!/usr/bin/env bash
set -u
cd /home/sandbox/zaya-ai
pkill -f "server/index.js"; sleep 1
rm -rf /tmp/shotdata /tmp/shot-*.log
B=http://localhost:4300
(DATA_DIR=/tmp/shotdata PORT=4300 ADMIN_EMAIL=admin@zaya.test NODE_ENV=development node server/index.js > /tmp/shot-1.log 2>&1 &)
sleep 3
curl -s -X POST $B/api/auth/register -H 'Content-Type: application/json' -d '{"name":"Owner","email":"admin@zaya.test","password":"Passw0rd!23"}' >/dev/null
curl -s -c /tmp/su.txt -X POST $B/api/auth/register -H 'Content-Type: application/json' -d '{"name":"Test User","email":"tester@zaya.test","password":"Passw0rd!23"}' >/dev/null
curl -s -N -b /tmp/su.txt -X POST $B/api/chat -H 'Content-Type: application/json' -d '{"content":"اشرح بالتفصيل ايه هو الذكاء الاصطناعي في سطرين"}' | tail -2
curl -s -N -b /tmp/su.txt -X POST $B/api/chat -H 'Content-Type: application/json' -d '{"content":"what is a neural network? short answer"}' | tail -2
pkill -f "server/index.js"; sleep 1
(DATA_DIR=/tmp/shotdata PORT=4300 ADMIN_EMAIL=admin@zaya.test NODE_ENV=development node server/index.js > /tmp/shot-2.log 2>&1 &)
sleep 3
node scripts/shot-admin.mjs 2>&1 | tail -25
pkill -f "server/index.js"
true
