#!/usr/bin/env bash
set -u
cd /home/sandbox/zaya-ai
B=https://zaya-ai-bq3x.onrender.com
IMG=$(cat /tmp/live-img-url.txt)
echo "ping: $(curl -s -m 90 $B/api/ping)"
echo "image after restart: $(curl -s -o /tmp/after.bin -w '%{http_code} %{content_type} %{size_download}' -m 60 -b /tmp/live-img.txt $B$IMG)"
file /tmp/after.bin | cut -c1-70
cat > scripts/promote-live.cjs <<'EOF'
const fs = require('fs');
const { Client } = require('pg');
const url = fs.readFileSync('/tmp/dburl.txt', 'utf8').trim();
(async () => {
  const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await c.connect();
  const r = await c.query("update users set is_admin=1 where email='imagelive@zaya.test' returning email,is_admin");
  console.log('promoted:', JSON.stringify(r.rows));
  await c.end();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
EOF
node scripts/promote-live.cjs 2>&1 | grep -E "promoted|ERR"
