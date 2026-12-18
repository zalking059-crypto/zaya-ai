#!/usr/bin/env bash
# Image generation tests against a fake provider (no key, no network).
set -u
cd /home/sandbox/zaya-ai
APP=http://localhost:4310
rm -rf /tmp/imgdata /tmp/fake-img-count.txt /tmp/img-*.log

start_app() {
  DATA_DIR=/tmp/imgdata PORT=4310 NODE_ENV=development AI_PROVIDER=mock \
    IMAGE_BASE_URL=http://127.0.0.1:4410/prompt IMAGE_RETRY_DELAY_MS=120 \
    MAX_IMAGES_PER_DAY=${1:-10} node server/index.js > /tmp/img-app.log 2>&1 &
  echo $! > /tmp/img-app.pid
  for i in $(seq 1 60); do curl -sf $APP/api/ping >/dev/null 2>&1 && return 0; sleep 0.3; done
  echo "APP FAILED"; tail -10 /tmp/img-app.log; exit 1
}
stop_app() { kill "$(cat /tmp/img-app.pid)" 2>/dev/null; sleep 0.7; }
chk() { if [ "$2" = "$3" ]; then echo "PASS  $1 ($3)"; else echo "FAIL  $1 expected=$2 got=$3"; fi; }

pkill -f "fake-image.mjs" 2>/dev/null
MODE=busy-twice node scripts/fake-image.mjs > /tmp/fake-img.log 2>&1 &
sleep 1
start_app 3

curl -s -c /tmp/im-a.txt -X POST -H 'Content-Type: application/json' \
  -d '{"name":"Image User","email":"img1@zaya.test","password":"Passw0rd!23"}' $APP/api/auth/register >/dev/null
curl -s -c /tmp/im-b.txt -X POST -H 'Content-Type: application/json' \
  -d '{"name":"Other User","email":"img2@zaya.test","password":"Passw0rd!23"}' $APP/api/auth/register >/dev/null

echo "== retry on 503 then success"
OUT=$(curl -s -N -b /tmp/im-a.txt -X POST -H 'Content-Type: application/json' \
  -d '{"content":"ارسم قطة بتشرب قهوة في القاهرة القديمة","intent":"image"}' $APP/api/chat)
echo "$OUT" | grep -q '"type":"delta"' && echo "PASS  image streamed as delta" || echo "FAIL  image streamed as delta"
echo "$OUT" | grep -q '/api/images/img_' && echo "PASS  message contains stored image url" || echo "FAIL  message contains stored image url"
chk "provider attempts (2 busy + 1 ok)" 3 "$(cat /tmp/fake-img-count.txt 2>/dev/null || echo 0)"
IMG_URL=$(echo "$OUT" | grep -o '/api/images/img_[A-Za-z0-9_-]*' | head -1)
CONV=$(echo "$OUT" | grep -o '"conversation":{"id":"[^"]*"' | head -1 | cut -d'"' -f6)
echo "   image: $IMG_URL  conversation: $CONV"

echo "== serving and ownership"
chk "owner GET image -> 200" 200 "$(curl -s -o /tmp/img.bin -w '%{http_code}' -b /tmp/im-a.txt $APP$IMG_URL)"
chk "content-type is image/jpeg" "image/jpeg" "$(curl -s -o /dev/null -D - -b /tmp/im-a.txt $APP$IMG_URL | grep -i '^content-type' | tr -d '\r' | cut -d' ' -f2)"
chk "other user GET image -> 404" 404 "$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/im-b.txt $APP$IMG_URL)"
chk "anonymous GET image -> 401" 401 "$(curl -s -o /dev/null -w '%{http_code}' $APP$IMG_URL)"
chk "bytes are a real jpeg" "yes" "$(file -b /tmp/img.bin | grep -qi jpeg && echo yes || echo no)"

echo "== message persisted with the image markdown"
curl -s -b /tmp/im-a.txt $APP/api/conversations/$CONV | jq -r '.messages[-1].content' | head -c 80; echo
chk "stored message references the image" "yes" "$(curl -s -b /tmp/im-a.txt $APP/api/conversations/$CONV | grep -c "$IMG_URL" | awk '{print ($1>0)?"yes":"no"}')"

echo "== persistence across a restart"
stop_app
start_app 3
chk "image survives restart -> 200" 200 "$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/im-a.txt $APP$IMG_URL)"
chk "message survives restart" "yes" "$(curl -s -b /tmp/im-a.txt $APP/api/conversations/$CONV | grep -c "$IMG_URL" | awk '{print ($1>0)?"yes":"no"}')"

echo "== daily limit (3/day)"
for n in 1 2; do
  curl -s -N -b /tmp/im-a.txt -X POST -H 'Content-Type: application/json' -d "{\"content\":\"ارسم شجرة رقم $n\",\"intent\":\"image\"}" $APP/api/chat >/dev/null
done
chk "4th image over the daily cap -> 429" 429 "$(curl -s -o /tmp/o.txt -w '%{http_code}' -b /tmp/im-a.txt -X POST -H 'Content-Type: application/json' -d '{"content":"ارسم بحر","intent":"image"}' $APP/api/chat)"
echo "   body: $(head -c 120 /tmp/o.txt)"

echo "== text chat still works"
TXT=$(curl -s -N -b /tmp/im-a.txt -X POST -H 'Content-Type: application/json' -d '{"content":"what is two plus two?"}' $APP/api/chat)
echo "$TXT" | grep -q '"type":"done"' && echo "PASS  normal text reply unaffected" || echo "FAIL  normal text reply unaffected"
echo "$TXT" | grep -q '/api/images/' && echo "FAIL  text reply turned into an image" || echo "PASS  text reply has no image"

echo "== provider stays busy -> friendly error"
pkill -f "fake-image.mjs"; sleep 0.5
rm -f /tmp/fake-img-count.txt
MODE=always-busy node scripts/fake-image.mjs > /tmp/fake-img.log 2>&1 &
sleep 1
stop_app; start_app 10
BUSY=$(curl -s -N -b /tmp/im-a.txt -X POST -H 'Content-Type: application/json' -d '{"content":"ارسم جبل","intent":"image"}' $APP/api/chat)
echo "$BUSY" | grep -q '"code":"IMAGE_BUSY"' && echo "PASS  busy provider -> IMAGE_BUSY" || { echo "FAIL  busy provider -> IMAGE_BUSY"; echo "$BUSY" | head -c 300; }
chk "gave up after 3 attempts" 3 "$(cat /tmp/fake-img-count.txt 2>/dev/null || echo 0)"

pkill -f "fake-image.mjs"; stop_app
echo "--- server errors:"; grep -i "image failed" /tmp/img-app.log | tail -3
true
