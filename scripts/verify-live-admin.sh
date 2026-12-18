#!/usr/bin/env bash
# Live verification of the admin panel on the deployed site.
set -u
B=https://zaya-ai-bq3x.onrender.com
chk() { if [ "$2" = "$3" ]; then echo "PASS  $1 ($3)"; else echo "FAIL  $1 expected=$2 got=$3"; fi; }
code() { curl -s -o /tmp/o.txt -w '%{http_code}' -m 60 "$@"; }

curl -s -m 60 -c /tmp/lv-admin.txt -X POST -H 'Content-Type: application/json' -d '{"email":"adminlive@zaya.test","password":"LiveTest2026!"}' $B/api/auth/login >/dev/null
curl -s -m 60 -c /tmp/lv-user.txt -X POST -H 'Content-Type: application/json' -d '{"email":"userlive@zaya.test","password":"LiveTest2026!"}' $B/api/auth/login >/dev/null

chk "anonymous /admin -> 404" 404 "$(code $B/admin)"
chk "normal user /admin -> 404" 404 "$(code -b /tmp/lv-user.txt $B/admin)"
chk "normal user /api/admin/overview -> 404" 404 "$(code -b /tmp/lv-user.txt $B/api/admin/overview)"
chk "admin /admin -> 200" 200 "$(code -b /tmp/lv-admin.txt $B/admin)"
chk "admin overview -> 200" 200 "$(code -b /tmp/lv-admin.txt $B/api/admin/overview)"
echo "   stats: $(jq -c '{users: .stats.users, convs: .stats.conversations, msgs: .stats.messages, logins: (.logins|length)}' /tmp/o.txt)"
echo "   users: $(jq -c '[.users[] | {email, isAdmin, disabled}]' /tmp/o.txt)"
echo "   settings: $(jq -c '.settings' /tmp/o.txt)"

TARGET=$(curl -s -b /tmp/lv-admin.txt $B/api/admin/users | jq -r '.users[] | select(.email=="userlive@zaya.test") | .id')
echo "   target id: $TARGET"
chk "disable normal user -> 200" 200 "$(code -b /tmp/lv-admin.txt -X POST -H 'Content-Type: application/json' -d '{"disabled":true}' $B/api/admin/users/$TARGET/disable)"
chk "disabled user login -> 403" 403 "$(code -X POST -H 'Content-Type: application/json' -d '{"email":"userlive@zaya.test","password":"LiveTest2026!"}' $B/api/auth/login)"
echo "   body: $(head -c 90 /tmp/o.txt)"
chk "disabled user session -> 401" 401 "$(code -b /tmp/lv-user.txt $B/api/auth/me)"
chk "re-enable -> 200" 200 "$(code -b /tmp/lv-admin.txt -X POST -H 'Content-Type: application/json' -d '{"disabled":false}' $B/api/admin/users/$TARGET/disable)"
chk "re-enabled login -> 200" 200 "$(code -X POST -H 'Content-Type: application/json' -d '{"email":"userlive@zaya.test","password":"LiveTest2026!"}' $B/api/auth/login)"
chk "admin cannot be disabled -> 400" 400 "$(code -b /tmp/lv-admin.txt -X POST -H 'Content-Type: application/json' -d '{"disabled":true}' $B/api/admin/users/$(curl -s -b /tmp/lv-admin.txt $B/api/admin/users | jq -r '.users[] | select(.email=="adminlive@zaya.test") | .id')/disable)"

echo "== settings round trip"
chk "registration off applies" "false" "$(curl -s -b /tmp/lv-admin.txt -X PATCH -H 'Content-Type: application/json' -d '{"registration_open":"false"}' $B/api/admin/settings >/dev/null; curl -s $B/api/config | jq -r '.site.registrationOpen')"
chk "register while closed -> 403" 403 "$(code -X POST -H 'Content-Type: application/json' -d '{"name":"Nope User","email":"nope.live@zaya.test","password":"LiveTest2026!"}' $B/api/auth/register)"
chk "registration back on" "true" "$(curl -s -b /tmp/lv-admin.txt -X PATCH -H 'Content-Type: application/json' -d '{"registration_open":"true"}' $B/api/admin/settings >/dev/null; curl -s $B/api/config | jq -r '.site.registrationOpen')"

echo "== security basics on live"
chk "cross-site POST blocked -> 403" 403 "$(code -b /tmp/lv-user.txt -X POST -H 'Content-Type: application/json' -H 'Origin: https://evil.example' -d '{"title":"x"}' $B/api/conversations)"
chk "privacy page -> 200" 200 "$(code $B/privacy.html)"
chk "unknown path falls back to the app shell" 200 "$(code $B/definitely-not-a-page)"
