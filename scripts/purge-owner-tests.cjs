const fs = require('fs');
const { Client } = require('pg');
const url = fs.readFileSync('/tmp/dburl.txt', 'utf8').trim();

// Hard delete: the owner's account had only test conversations created by our
// own runs today. Messages are removed by the ON DELETE CASCADE on
// messages.conversation_id, so we verify the message count afterwards.
const IDS = ['cnv_v9kqiepuv4mxt7ulm7', 'cnv_rm2i4supunmxt7zolp', 'cnv_r7wsbygfu4mxtbm440'];

(async () => {
  const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await c.connect();

  const before = await c.query('select count(*)::int n from messages');
  const del = await c.query(
    'delete from conversations where id = any($1::text[]) returning id, title, user_id',
    [IDS]
  );
  console.log('deleted conversations:', JSON.stringify(del.rows));
  const after = await c.query('select count(*)::int n from messages');
  console.log('messages before/after:', before.rows[0].n, '/', after.rows[0].n);

  const left = await c.query(
    `select c.id, c.title, c.deleted_at from conversations c
       join users u on u.id = c.user_id
      where lower(u.email) = 'zalking059@gmail.com'`
  );
  console.log('owner conversations left:', JSON.stringify(left.rows));

  const orphans = await c.query(
    'select count(*)::int n from messages m left join conversations c on c.id = m.conversation_id where c.id is null'
  );
  console.log('orphan messages:', orphans.rows[0].n);

  const totals = await c.query(
    `select (select count(*)::int from conversations) convs,
            (select count(*)::int from messages) msgs,
            (select count(*)::int from users) users,
            (select count(*)::int from users where email like '%@zaya.test') test_users`
  );
  console.log('TOTALS', JSON.stringify(totals.rows[0]));
  await c.end();
})().catch((e) => {
  console.error('ERR', e.message);
  process.exit(1);
});
