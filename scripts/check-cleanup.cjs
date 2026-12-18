const fs = require('fs');
const { Client } = require('pg');
const url = fs.readFileSync('/tmp/dburl.txt', 'utf8').trim();
(async () => {
  const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await c.connect();
  const imgs = await c.query('select id, user_id, mime, width, height, byte_size, created_at from images');
  console.log('images rows:', JSON.stringify(imgs.rows));
  const del = await c.query("delete from users where email like '%@zaya.test' returning email");
  console.log('deleted:', JSON.stringify(del.rows));
  const left = await c.query('select email, is_admin from users');
  const counts = await c.query(
    'select (select count(*)::int from images) as images, (select count(*)::int from conversations) as convs'
  );
  console.log('remaining:', JSON.stringify(left.rows), JSON.stringify(counts.rows[0]));
  await c.end();
})().catch((e) => {
  console.error('ERR', e.message);
  process.exit(1);
});
