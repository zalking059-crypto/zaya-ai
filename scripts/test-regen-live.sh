#!/usr/bin/env bash
# Does regenerate work on the live site? Uses a throwaway @zaya.test account.
set -u
B=https://zaya-ai-bq3x.onrender.com
EMAIL="ztest.regen@zaya.test"
JAR=/tmp/zregen.jar
rm -f "$JAR"

curl -s -c "$JAR" -X POST -H 'Content-Type: application/json' -H "Origin: $B" \
  -d "{\"name\":\"Test Regen\",\"email\":\"$EMAIL\",\"password\":\"Passw0rd!23\"}" \
  "$B/api/auth/register" -o /dev/null -w 'register %{http_code}\n'

OUT=$(curl -s -m 90 -N -b "$JAR" -X POST -H 'Content-Type: application/json' -H "Origin: $B" \
  -d '{"content":"قول كلمة واحدة: تمام"}' "$B/api/chat")
CONV=$(printf '%s' "$OUT" | grep -o '"conversation":{"id":"[^"]*"' | head -1 | sed 's/.*id":"//;s/"//')
echo "conversation: $CONV"
printf '%s' "$OUT" | grep -c '"type":"done"' | sed 's/^/first reply done events: /'

REG=$(curl -s -m 90 -N -b "$JAR" -X POST -H 'Content-Type: application/json' -H "Origin: $B" \
  -d "{\"regenerate\":true,\"conversationId\":\"$CONV\"}" "$B/api/chat")
echo "$REG" | grep -o '"type":"[a-z]*"' | sort | uniq -c
echo "$REG" | tail -3

# clean up
curl -s -b "$JAR" -X DELETE -H "Origin: $B" "$B/api/account" -o /dev/null -w 'account deleted %{http_code}\n'
