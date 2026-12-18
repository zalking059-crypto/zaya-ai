#!/usr/bin/env bash
# bcrypt cost 12 + silent re-hash on login for accounts created under cost 10.
set -u
cd /home/sandbox/zaya-ai
pkill -f "server/index.js" 2>/dev/null
sleep 0.5
rm -rf /tmp/hdata
DATA_DIR=/tmp/hdata PORT=4220 NODE_ENV=development AI_PROVIDER=mock node server/index.js > /tmp/h.log 2>&1 &
for i in $(seq 1 60); do curl -sf http://localhost:4220/api/ping >/dev/null 2>&1 && break; sleep 0.3; done

curl -s -X POST -H 'Content-Type: application/json' \
  -d '{"name":"Hash Test","email":"hash@zaya.test","password":"Passw0rd!23"}' \
  http://localhost:4220/api/auth/register -o /dev/null -w 'register %{http_code}\n'

node -e "
const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync('/tmp/hdata/zaya.db');
const h=db.prepare('select password_hash from users').get().password_hash;
process.stdout.write('hash after register: '+h.slice(0,7)+' (len '+h.length+')\n');
// put an old cost-10 hash in place, as if the account was created before the change
const bcrypt=require('bcryptjs');
const old=bcrypt.hashSync('Passw0rd!23',10);
db.prepare('update users set password_hash=?').run(old);
process.stdout.write('replaced with legacy: '+old.slice(0,7)+'\n');
" 2>/dev/null

curl -s -X POST -H 'Content-Type: application/json' \
  -d '{"email":"hash@zaya.test","password":"Passw0rd!23"}' \
  http://localhost:4220/api/auth/login -o /dev/null -w 'login with legacy hash %{http_code}\n'
sleep 1

node -e "
const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync('/tmp/hdata/zaya.db');
const h=db.prepare('select password_hash from users').get().password_hash;
process.stdout.write('hash after login: '+h.slice(0,7)+'\n');
" 2>/dev/null

curl -s -X POST -H 'Content-Type: application/json' \
  -d '{"email":"hash@zaya.test","password":"Passw0rd!23"}' \
  http://localhost:4220/api/auth/login -o /dev/null -w 'second login (upgraded hash) %{http_code}\n'
curl -s -X POST -H 'Content-Type: application/json' \
  -d '{"email":"hash@zaya.test","password":"wrongpass1"}' \
  http://localhost:4220/api/auth/login -o /dev/null -w 'login with wrong password %{http_code} (want 401)\n'

pkill -f "server/index.js" 2>/dev/null
true
