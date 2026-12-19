const fs = require('fs');
const { Client } = require('pg');
const url = fs.readFileSync('/tmp/dburl.txt', 'utf8').trim();
(async () => {
  const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await c.connect();
  const t = await c.query("select id, email from users where email like '%@zaya.test'");
  console.log('test accounts:', t.rowCount, t.rows.map(r => r.email).join(', '));
  for (const u of t.rows) {
    const convs = await c.query('delete from conversations where user_id = $1 returning id', [u.id]);
    await c.query('delete from messages where conversation_id = any($1::text[])', [convs.rows.map(r => r.id)]);
    await c.query('delete from pdf_docs where user_id = $1', [u.id]);
    await c.query('delete from visits where user_id = $1', [u.id]);
    await c.query('delete from sessions where user_id = $1', [u.id]);
    await c.query('delete from users where id = $1', [u.id]);
  }
  const left = await c.query("select count(*)::int n from users");
  console.log('users left:', left.rows[0].n);
  const leftT = await c.query("select count(*)::int n from users where email like '%@zaya.test'");
  console.log('test accounts left:', leftT.rows[0].n);
  const pdfs = await c.query('select count(*)::int n from pdf_docs');
  console.log('pdf docs left:', pdfs.rows[0].n);
  await c.end();
})();
