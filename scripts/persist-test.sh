#!/usr/bin/env bash
# Persistence proof: data written through one server process must survive a
# full process restart, which is what a serverless/hosted cold start does.
set -e
DBURL=$(cat /tmp/dburl.txt)
EMAIL="persist.$(date +%s)@zaya.test"
PASS="ZayaTest2026!"

start() {
  (DATABASE_URL="$DBURL" AI_PROVIDER=mock PORT=4173 node server/index.js >> /tmp/zpersist.log 2>&1 &)
  for i in $(seq 1 40); do
    sleep 0.4
    curl -s -m 2 http://localhost:4173/api/health >/dev/null 2>&1 && return 0
  done
  echo "server did not start"; exit 1
}
stop() { pkill -f "server/index[.]js" 2>/dev/null || true; sleep 1; }

stop; start
echo "[1] register status: $(curl -s -m 10 -c /tmp/pc.txt -X POST http://localhost:4173/api/auth/register -H 'Content-Type: application/json' -d "{\"name\":\"Persist\",\"email\":\"$EMAIL\",\"password\":\"$PASS\"}" -o /dev/null -w '%{http_code}')"
curl -s -m 40 -b /tmp/pc.txt -X POST http://localhost:4173/api/chat -H 'Content-Type: application/json' -d '{"content":"رسالة قبل إعادة التشغيل"}' > /dev/null
echo "[2] conversations before restart: $(curl -s -m 10 -b /tmp/pc.txt http://localhost:4173/api/conversations | jq '.conversations | length')"

stop
echo "[3] server stopped"
start
echo "[4] login after restart: $(curl -s -m 10 -c /tmp/pc2.txt -X POST http://localhost:4173/api/auth/login -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"$PASS\"}" -o /dev/null -w '%{http_code}')"
CONVS=$(curl -s -m 10 -b /tmp/pc2.txt http://localhost:4173/api/conversations)
echo "[5] conversations after restart: $(echo "$CONVS" | jq '.conversations | length')"
CID=$(echo "$CONVS" | jq -r '.conversations[0].id')
DETAIL=$(curl -s -m 10 -b /tmp/pc2.txt http://localhost:4173/api/conversations/$CID)
echo "[6] messages after restart: $(echo "$DETAIL" | jq '.messages | length')"
echo "[7] first message text: $(echo "$DETAIL" | jq -r '.messages[0].content')"
stop
