const fs = require('fs');
const { Client } = require('pg');
const url = fs.readFileSync('/tmp/dburl.txt', 'utf8').trim();

(async () => {
  const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await c.connect();

  const tests = await c.query(
    "select id, email, name, created_at from users where email like '%@zaya.test' or email <> 'zalking059@gmail.com'"
  );
  console.log('accounts to remove:', tests.rowCount);
  for (const u of tests.rows) {
    const convs = await c.query('delete from conversations where user_id = $1 returning id', [u.id]);
    const msgs = await c.query('delete from messages where conversation_id = any($1::text[]) returning id', [
      convs.rows.map((r) => r.id),
    ]);
    const vis = await c.query('delete from visits where user_id = $1 returning id', [u.id]);
    await c.query('delete from sessions where user_id = $1', [u.id]);
    await c.query('delete from users where id = $1', [u.id]);
    console.log(
      `  removed ${u.email} ("${u.name}", created ${u.created_at}): conversations ${convs.rowCount}, messages ${msgs.rowCount}, visit rows ${vis.rowCount}`
    );
  }

  const users = await c.query('select id, email, name, is_admin, created_at from users order by created_at');
  console.log('\nUSERS LEFT:', users.rowCount);
  for (const u of users.rows) console.log(`  ${u.email} | ${u.name} | admin=${u.is_admin} | ${u.created_at}`);

  const sessions = await c.query('select user_id, created_at from sessions');
  console.log('sessions left:', sessions.rowCount);

  const convs = await c.query('select id, title, user_id from conversations');
  console.log('conversations left:', JSON.stringify(convs.rows));

  const totals = await c.query(
    `select (select count(*)::int from users) users, (select count(*)::int from conversations) convs,
            (select count(*)::int from messages) msgs, (select count(*)::int from visits) visits`
  );
  console.log('TOTALS', JSON.stringify(totals.rows[0]));
  await c.end();
})().catch((e) => {
  console.error('ERR', e.message);
  process.exit(1);
});
