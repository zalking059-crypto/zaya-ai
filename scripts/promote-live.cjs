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
