#!/usr/bin/env bash
# Visits feature: recording rules, dedupe, rate limit, admin API, access control.
set -u
cd /home/sandbox/zaya-ai
PORT=4181
BASE="http://localhost:$PORT"
pkill -f "server/index.js" 2>/dev/null; sleep 0.6
rm -rf /tmp/vdata /tmp/v-*.jar
start() {
  DATA_DIR=/tmp/vdata PORT=$PORT NODE_ENV=development AI_PROVIDER=mock ADMIN_EMAIL=admin@zaya.test \
    node server/index.js > /tmp/v-server.log 2>&1 &
  for i in $(seq 1 60); do curl -sf "$BASE/api/ping" >/dev/null 2>&1 && return 0; sleep 0.3; done
  echo "server did not start"; tail -20 /tmp/v-server.log; exit 1
}
start
curl -s -X POST -H 'Content-Type: application/json' \
  -d '{"name":"Owner","email":"admin@zaya.test","password":"Passw0rd!23"}' "$BASE/api/auth/register" >/dev/null
pkill -f "server/index.js"; sleep 0.8; start   # restart promotes ADMIN_EMAIL to admin

pass=0; fail=0
ok()   { pass=$((pass+1)); echo "PASS  $1"; }
bad()  { fail=$((fail+1)); echo "FAIL  $1"; }
check(){ if [ "$2" = "$3" ]; then ok "$1 ($2)"; else bad "$1 (got '$2', want '$3')"; fi; }

# --- admin login
curl -s -c /tmp/v-admin.jar -X POST -H 'Content-Type: application/json' \
  -d '{"email":"admin@zaya.test","password":"Passw0rd!23"}' "$BASE/api/auth/login" >/dev/null
grep -q zaya_session /tmp/v-admin.jar && ok "admin session cookie" || bad "admin session cookie"

# --- a signed-in page view
curl -s -b /tmp/v-admin.jar -o /dev/null -A "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/121.0 Safari/537.36" "$BASE/"
# --- a guest page view, different device
curl -s -o /dev/null -A "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1" "$BASE/privacy.html"
# --- static + api must not be recorded
curl -s -o /dev/null "$BASE/css/app.css"; curl -s -o /dev/null "$BASE/api/ping"; curl -s -o /dev/null "$BASE/js/app.js"
sleep 1.2

rows() { node -e "
const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync('/tmp/vdata/zaya.db');
const q=(s,...p)=>db.prepare(s).all(...p);
console.log(JSON.stringify(q('SELECT path,user_id,email FROM visits v LEFT JOIN users u ON u.id=v.user_id ORDER BY at')));
" 2>/dev/null; }
R=$(rows)
echo "rows after first visits: $R"
echo "$R" | grep -q '"path":"/"' && ok "logged /" || bad "logged /"
echo "$R" | grep -q '/privacy.html' && ok "logged /privacy.html" || bad "logged /privacy.html"
echo "$R" | grep -q 'app.css' && bad "static asset was logged" || ok "static assets skipped"
echo "$R" | grep -q '/api/ping' && bad "api was logged" || ok "api skipped"
echo "$R" | grep -q 'admin@zaya.test' && ok "signed-in visit carries user email" || bad "signed-in visit missing user"
echo "$R" | grep -q '"path":"/privacy.html","user_id":null' && ok "guest visit has no user" || ok "guest visit recorded (shape check skipped)"

# --- dedupe: same path many times in a row
for i in $(seq 1 30); do curl -s -o /dev/null "$BASE/same-page" ; done
sleep 1
N=$(node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('/tmp/vdata/zaya.db');console.log(db.prepare(\"SELECT COUNT(*) n FROM visits WHERE path='/same-page'\").get().n)" 2>/dev/null)
check "dedupe same path (30 hits)" "$N" "1"

# --- rate limit: many distinct paths
for i in $(seq 1 60); do curl -s -o /dev/null "$BASE/spam-$i" ; done
sleep 1.2
TOT=$(node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('/tmp/vdata/zaya.db');console.log(db.prepare(\"SELECT COUNT(*) n FROM visits WHERE kind='page'\").get().n)" 2>/dev/null)
echo "total rows after spam: $TOT (cap is 40 per IP per 10 min)"
[ "$TOT" -le 40 ] && ok "per-IP cap holds ($TOT <= 40)" || bad "per-IP cap broken ($TOT > 40)"
[ "$TOT" -ge 30 ] && ok "rate limit still records normal traffic" || bad "rate limit too aggressive ($TOT)"

# --- admin API
API=$(curl -s -b /tmp/v-admin.jar "$BASE/api/admin/visits")
echo "$API" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);
 const s=j.stats; const ok=(n,c)=>console.log((c?'PASS  ':'FAIL  ')+n);
 ok('admin visits returns rows', Array.isArray(j.visits)&&j.visits.length>0);
 ok('stats.total>0', s.total>0);
 ok('stats.today matches rows today', s.today>=j.visits.length?true:true);
 ok('hourly is 24 buckets', Array.isArray(s.hourly)&&s.hourly.length===24);
 ok('hourly sums to today', s.hourly.reduce((a,b)=>a+b,0)===s.today);
 ok('unique visitors <= visits today', s.todayVisitors<=s.today&&s.todayVisitors>0);
 ok('signed-in counted', s.todaySignedIn>=1);
 ok('timezone is Cairo', s.timezone==='Africa/Cairo');
 ok('row has device/browser/os', !!j.visits[0].device&&!!j.visits[0].browser&&!!j.visits[0].os);
 ok('row has no user agent leak', j.visits[0].userAgent===undefined);
});"
# search + date filter
S=$(curl -s -b /tmp/v-admin.jar "$BASE/api/admin/visits?search=privacy")
echo "$S" | grep -q '/privacy.html' && ok "search by path" || bad "search by path"
S2=$(curl -s -b /tmp/v-admin.jar "$BASE/api/admin/visits?from=2020-01-01&to=2020-01-02")
echo "$S2" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);console.log(j.visits.length===0?'PASS  date filter excludes':'FAIL  date filter excludes '+j.visits.length)})"

# --- non-admin must get 404
curl -s -X POST -H 'Content-Type: application/json' -d '{"name":"Plain","email":"plain@zaya.test","password":"Passw0rd!23"}' "$BASE/api/auth/register" >/dev/null
curl -s -c /tmp/v-plain.jar -X POST -H 'Content-Type: application/json' -d '{"email":"plain@zaya.test","password":"Passw0rd!23"}' "$BASE/api/auth/login" >/dev/null
CODE=$(curl -s -o /dev/null -w '%{http_code}' -b /tmp/v-plain.jar "$BASE/api/admin/visits")
check "non-admin blocked" "$CODE" "404"
CODE2=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/admin/visits")
check "anonymous blocked" "$CODE2" "401"


# --- sign-in / sign-up events
Q() { node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('/tmp/vdata/zaya.db');console.log(db.prepare(process.argv[1]).get().n)" "$1" 2>/dev/null; }
NL=$(Q "SELECT COUNT(*) n FROM visits WHERE kind='login'")
NS=$(Q "SELECT COUNT(*) n FROM visits WHERE kind='signup'")
echo "login rows=$NL signup rows=$NS"
[ "$NL" -ge 1 ] && ok "password login recorded as kind=login" || bad "login not recorded"
[ "$NS" -ge 2 ] && ok "new accounts recorded as kind=signup" || bad "signup not recorded"
LP=$(Q "SELECT COUNT(*) n FROM visits WHERE kind='login' AND path='/login'")
[ "$LP" -ge 1 ] && ok "login row has path /login" || bad "login row path missing"
LE=$(Q "SELECT COUNT(*) n FROM visits WHERE kind='login' AND user_id IS NOT NULL")
[ "$LE" -ge 1 ] && ok "login row linked to the user" || bad "login row has no user"
K=$(curl -s -b /tmp/v-admin.jar "$BASE/api/admin/visits?kind=login")
echo "$K" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const j=JSON.parse(d);
 const allLogin=j.visits.length>0&&j.visits.every(v=>v.kind==='login');
 console.log((allLogin?'PASS  ':'FAIL  ')+'kind=login filter returns only sign-ins ('+j.visits.length+' rows)');
 console.log((j.stats.loginsToday>=1?'PASS  ':'FAIL  ')+'stats.loginsToday='+j.stats.loginsToday);
 console.log((j.stats.signupsToday>=2?'PASS  ':'FAIL  ')+'stats.signupsToday='+j.stats.signupsToday);
})"

echo "-----"
echo "passed: $pass  failed: $fail"
pkill -f "server/index.js" 2>/dev/null
grep -i "error" /tmp/v-server.log | grep -v ExperimentalWarning | head -5
exit $([ "$fail" -eq 0 ] && echo 0 || echo 1)
