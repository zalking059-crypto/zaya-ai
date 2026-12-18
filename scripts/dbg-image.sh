#!/usr/bin/env bash
set -u
cd /home/sandbox/zaya-ai
pkill -f "server/index.js"; pkill -f fake-image; sleep 1
rm -rf /tmp/imgdbg
(DATA_DIR=/tmp/imgdbg PORT=4311 NODE_ENV=development AI_PROVIDER=mock \
  IMAGE_BASE_URL=http://127.0.0.1:4411/prompt IMAGE_RETRY_DELAY_MS=100 \
  node server/index.js > /tmp/imgdbg.log 2>&1 &)
(MODE=busy-twice FAKE_IMG_PORT=4411 node scripts/fake-image.mjs > /tmp/fake2.log 2>&1 &)
sleep 3
curl -s -c /tmp/d1.txt -X POST -H 'Content-Type: application/json' \
  -d '{"name":"Img Dbg","email":"imgdbg@zaya.test","password":"Passw0rd!23"}' http://localhost:4311/api/auth/register >/dev/null
echo "--- chat output:"
curl -s -N -b /tmp/d1.txt -X POST -H 'Content-Type: application/json' \
  -d '{"content":"ارسم قطة","intent":"image"}' http://localhost:4311/api/chat | head -c 1500
echo
echo "--- log:"; tail -6 /tmp/imgdbg.log
pkill -f "server/index.js"; pkill -f fake-image
true
