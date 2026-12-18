const fs = require('fs');
const { Client } = require('pg');
const url = fs.readFileSync('/tmp/dburl.txt', 'utf8').trim();
(async () => {
  const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await c.connect();
  const before = await c.query("select email,is_admin from users where email like '%@zaya.test' order by email");
  console.log('before:', JSON.stringify(before.rows));
  const r = await c.query("update users set is_admin=1 where email='adminlive@zaya.test' returning email,is_admin");
  console.log('updated:', JSON.stringify(r.rows));
  const all = await c.query('select count(*)::int as n from users');
  console.log('users total:', all.rows[0].n);
  await c.end();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
