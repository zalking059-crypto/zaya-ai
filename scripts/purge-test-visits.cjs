const fs = require('fs');
const { Client } = require('pg');
const url = fs.readFileSync('/tmp/dburl.txt', 'utf8').trim();
(async () => {
  const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await c.connect();
  const u = await c.query("select id, email from users where email like '%@zaya.test'");
  console.log('test users:', JSON.stringify(u.rows));
  for (const row of u.rows) {
    const v = await c.query('delete from visits where user_id = $1 returning id', [row.id]);
    const d = await c.query('delete from users where id = $1 returning email', [row.id]);
    console.log('removed user', row.email, 'visits rows', v.rowCount, 'user row', d.rowCount);
  }
  const t = await c.query(`select (select count(*)::int from users) users,
      (select count(*)::int from conversations) convs, (select count(*)::int from messages) msgs,
      (select count(*)::int from visits) visits,
      (select count(*)::int from visits where kind='login') logins`);
  console.log('TOTALS', JSON.stringify(t.rows[0]));
  await c.end();
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
