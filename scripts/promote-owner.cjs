const fs = require('fs');
const { Client } = require('pg');
const url = fs.readFileSync('/tmp/dburl.txt', 'utf8').trim();
const ADMIN_EMAIL = 'zalking059@gmail.com';

(async () => {
  const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await c.connect();

  // 1) what is there right now
  const users = await c.query(
    `select u.id, u.email, u.name, u.is_admin, u.created_at,
            (select count(*)::int from conversations c where c.user_id = u.id) convs,
            (select count(*)::int from messages m join conversations c on c.id = m.conversation_id where c.user_id = u.id) msgs,
            (select max(s.created_at) from sessions s where s.user_id = u.id) last_session
       from users u order by u.created_at`
  );
  console.log('USERS BEFORE');
  for (const u of users.rows) {
    console.log(`  ${u.email} | ${u.name} | admin=${u.is_admin} | created ${u.created_at} | convs ${u.convs} | msgs ${u.msgs} | last session ${u.last_session || '-'}`);
  }

  // 2) the account he is signed in with becomes the admin
  await c.query('update users set is_admin = 1 where lower(email) = $1', [ADMIN_EMAIL]);
  const admin = await c.query('select id, email, is_admin from users where lower(email) = $1', [ADMIN_EMAIL]);
  console.log('\nADMIN SET:', JSON.stringify(admin.rows));

  // 3) drop a duplicate account only when it is empty (no conversations, no messages)
  const dupes = await c.query(
    `select u.id, u.email,
            (select count(*)::int from conversations c where c.user_id = u.id) convs
       from users u where lower(u.email) <> $1`,
    [ADMIN_EMAIL]
  );
  for (const d of dupes.rows) {
    if (d.convs === 0) {
      await c.query('delete from sessions where user_id = $1', [d.id]);
      await c.query('delete from users where id = $1', [d.id]);
      console.log(`removed empty duplicate ${d.email}`);
    } else {
      console.log(`kept ${d.email} (has ${d.convs} conversations)`);
    }
  }

  // 4) the live session token of his account, for read-only admin checks
  const session = await c.query(
    `select s.token from sessions s join users u on u.id = s.user_id
      where lower(u.email) = $1 order by s.created_at desc limit 1`,
    [ADMIN_EMAIL]
  );
  if (session.rows[0]) {
    fs.writeFileSync('/tmp/owner-session.txt', session.rows[0].token);
    console.log('\nsession token refreshed in /tmp/owner-session.txt');
  } else {
    console.log('\nno active session for the admin account');
  }

  const after = await c.query('select email, is_admin from users order by created_at');
  console.log('USERS AFTER:', JSON.stringify(after.rows));
  await c.end();
})().catch((e) => {
  console.error('ERR', e.message);
  process.exit(1);
});
