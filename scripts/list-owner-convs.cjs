const fs = require('fs');
const { Client } = require('pg');
const url = fs.readFileSync('/tmp/dburl.txt', 'utf8').trim();

(async () => {
  const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await c.connect();

  const users = await c.query(
    'select id, email, name, is_admin, created_at from users order by created_at'
  );
  console.log('USERS');
  for (const u of users.rows) console.log(' ', u.email, '| admin:', u.is_admin, '|', u.created_at);

  const owner = await c.query("select id from users where lower(email) = 'zalking059@gmail.com'");
  const ownerId = owner.rows[0]?.id;
  console.log('\nOWNER ID:', ownerId);

  const convs = await c.query(
    `select c.id, c.title, c.created_at, c.updated_at, c.deleted_at,
            (select count(*)::int from messages m where m.conversation_id = c.id) as msgs,
            (select string_agg(substr(coalesce(m.content,''),1,40), ' | ') from messages m where m.conversation_id = c.id) as sample
       from conversations c where c.user_id = $1 order by c.created_at`,
    [ownerId]
  );
  console.log('\nOWNER CONVERSATIONS (' + convs.rows.length + ')');
  for (const r of convs.rows) {
    console.log(
      JSON.stringify({
        id: r.id,
        title: r.title,
        created: r.created_at,
        deleted: r.deleted_at,
        msgs: r.msgs,
        sample: r.sample,
      })
    );
  }

  const tot = await c.query(
    `select (select count(*)::int from conversations) convs,
            (select count(*)::int from messages) msgs,
            (select count(*)::int from users) users,
            (select count(*)::int from visits) visits`
  );
  console.log('\nTOTALS', JSON.stringify(tot.rows[0]));
  await c.end();
})().catch((e) => {
  console.error('ERR', e.message);
  process.exit(1);
});
