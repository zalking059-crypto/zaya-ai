#!/usr/bin/env bash
# Security checks before publishing: secret scan + cross-account isolation.
set -u
cd "$(dirname "$0")/.."
DBURL=$(cat /tmp/dburl.txt)

echo "=== 1. secret scan of the files that will be uploaded ==="
PATTERNS='AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|postgres(ql)?://[^" ]*:[^" ]*@'
FOUND=0
if grep -rInE "$PATTERNS" hf-space --exclude-dir=node_modules 2>/dev/null; then FOUND=1; fi
echo "secret-like matches: $FOUND (0 = none)"
echo
echo "=== 2. forbidden file types present? ==="
find hf-space \( -name ".env" -o -name "*.db" -o -name "*.db-wal" -o -name "*.db-shm" -o -name "*.pem" -o -name "*.key" \) -print | sed 's/^/  /'
echo "(nothing listed above = clean)"
echo
echo "=== 3. ignore files ==="
grep -E "env|data|node_modules" hf-space/.gitignore | sed 's/^/  gitignore: /'
grep -E "env|data|node_modules" hf-space/.dockerignore | sed 's/^/  dockerignore: /'
echo
echo "=== 4. no key material in the browser bundle ==="
grep -c "AIza\|GEMINI_API_KEY" hf-space/public/vendor/vendor.js 2>/dev/null | sed 's/^/  vendor.js matches: /'
grep -rn "GEMINI_API_KEY" hf-space/public 2>/dev/null | head -3
echo "(only server-side references should appear, none under public/)"
echo
echo "=== 5. cross-account isolation (two real accounts) ==="
pkill -f "server/index[.]js" 2>/dev/null || true
sleep 1
(DATABASE_URL="$DBURL" AI_PROVIDER=mock PORT=4173 node server/index.js > /tmp/zsec.log 2>&1 &)
for i in $(seq 1 40); do sleep 0.4; curl -s -m 2 http://localhost:4173/api/health >/dev/null 2>&1 && break; done

A="iso.a.$(date +%s)@zaya.test"
B="iso.b.$(date +%s)@zaya.test"
curl -s -m 10 -c /tmp/a.txt -X POST http://localhost:4173/api/auth/register -H 'Content-Type: application/json' -d "{\"name\":\"User A\",\"email\":\"$A\",\"password\":\"ZayaTest2026!\"}" >/dev/null
curl -s -m 40 -b /tmp/a.txt -X POST http://localhost:4173/api/chat -H 'Content-Type: application/json' -d '{"content":"سرّي جدًا لمستخدم أ"}' >/dev/null
CID=$(curl -s -m 10 -b /tmp/a.txt http://localhost:4173/api/conversations | jq -r '.conversations[0].id')
echo "  A conversation id: $CID"

curl -s -m 10 -c /tmp/b.txt -X POST http://localhost:4173/api/auth/register -H 'Content-Type: application/json' -d "{\"name\":\"User B\",\"email\":\"$B\",\"password\":\"ZayaTest2026!\"}" >/dev/null
echo "  B GET  A's conversation : $(curl -s -m 10 -b /tmp/b.txt -o /dev/null -w '%{http_code}' http://localhost:4173/api/conversations/$CID)  (expect 404)"
echo "  B PATCH A's conversation: $(curl -s -m 10 -b /tmp/b.txt -X PATCH -H 'Content-Type: application/json' -d '{"title":"hacked"}' -o /dev/null -w '%{http_code}' http://localhost:4173/api/conversations/$CID)  (expect 404)"
echo "  B DELETE A's conversation: $(curl -s -m 10 -b /tmp/b.txt -X DELETE -o /dev/null -w '%{http_code}' http://localhost:4173/api/conversations/$CID)  (expect 404)"
echo "  B chat into A's conv     : $(curl -s -m 10 -b /tmp/b.txt -X POST -H 'Content-Type: application/json' -d "{\"conversationId\":\"$CID\",\"content\":\"hi\"}" -o /dev/null -w '%{http_code}' http://localhost:4173/api/chat)  (expect 404)"
echo "  B sees own conv count    : $(curl -s -m 10 -b /tmp/b.txt http://localhost:4173/api/conversations | jq '.conversations | length')  (expect 0)"
echo "  A still owns it          : $(curl -s -m 10 -b /tmp/a.txt http://localhost:4173/api/conversations/$CID | jq '.messages | length') messages (expect 2)"
echo
echo "=== 6. anonymous access ==="
echo "  GET /api/conversations   : $(curl -s -m 10 -o /dev/null -w '%{http_code}' http://localhost:4173/api/conversations)  (expect 401)"
echo "  GET /api/auth/me         : $(curl -s -m 10 -o /dev/null -w '%{http_code}' http://localhost:4173/api/auth/me)  (expect 401)"
echo "  GET /api/config leaks key: $(curl -s -m 10 http://localhost:4173/api/config | grep -c 'AIza\|apiKey\|api_key')  (expect 0)"
echo "  GET / (shell only)       : $(curl -s -m 10 http://localhost:4173/ | grep -c 'iso.a\|persist\.')  (expect 0 user data)"
pkill -f "server/index[.]js" 2>/dev/null || true
