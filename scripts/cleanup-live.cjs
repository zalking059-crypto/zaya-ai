const fs = require('fs');
const { Client } = require('pg');
const url = fs.readFileSync('/tmp/dburl.txt', 'utf8').trim();
(async () => {
  const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await c.connect();
  const del = await c.query("delete from users where email like '%@zaya.test' returning email");
  console.log('deleted users:', JSON.stringify(del.rows));
  await c.query("delete from admin_logins where email like '%@zaya.test'");
  const left = await c.query('select email, is_admin from users order by email');
  console.log('remaining users:', JSON.stringify(left.rows));
  const counts = await c.query("select (select count(*)::int from conversations) as convs, (select count(*)::int from messages) as msgs, (select count(*)::int from admin_logins) as logins");
  console.log('counts:', JSON.stringify(counts.rows[0]));
  await c.end();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
