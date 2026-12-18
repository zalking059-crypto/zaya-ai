const fs = require('fs');
const { Client } = require('pg');
const url = fs.readFileSync('/tmp/dburl.txt', 'utf8').trim();

(async () => {
  const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await c.connect();

  console.log('=== USERS (all) ===');
  const users = await c.query(
    'select id, name, email, is_admin, disabled, created_at from users order by created_at'
  );
  for (const u of users.rows) {
    console.log(
      `  ${u.email} | name="${u.name}" | admin=${u.is_admin} disabled=${u.disabled} | created ${u.created_at} | ${u.id}`
    );
  }
  console.log('  count:', users.rowCount);

  console.log('\n=== SESSIONS (who is signed in) ===');
  const sessions = await c.query(
    `select s.user_id, u.email, s.created_at, s.expires_at
       from sessions s join users u on u.id = s.user_id order by s.created_at`
  );
  for (const s of sessions.rows) {
    console.log(`  ${s.email} | session created ${s.created_at} | expires ${s.expires_at}`);
  }
  console.log('  count:', sessions.rowCount);

  console.log('\n=== VISITS with any zyad / zalking match ===');
  const v = await c.query(
    `select v.at, v.path, v.kind, v.ip, v.country, v.device, v.browser, coalesce(u.email,'guest') who
       from visits v left join users u on u.id = v.user_id
      where lower(coalesce(u.email,'')) like '%zalking%' or lower(coalesce(u.email,'')) like '%zyad%'
         or lower(coalesce(u.name,'')) like '%زياد%' or lower(coalesce(u.name,'')) like '%zyad%'
      order by v.at desc`
  );
  for (const r of v.rows) console.log(`  ${r.at} | ${r.kind} | ${r.path} | ${r.ip} | ${r.country} | ${r.device}/${r.browser} | ${r.who}`);
  console.log('  count:', v.rowCount);

  console.log('\n=== ALL VISITS (every row) ===');
  const all = await c.query(
    `select v.at, v.path, v.kind, v.ip, v.country, v.device, coalesce(u.email,'guest') who
       from visits v left join users u on u.id = v.user_id order by v.at desc limit 50`
  );
  for (const r of all.rows) console.log(`  ${r.at} | ${r.kind} | ${r.path} | ${r.ip} | ${r.country} | ${r.device} | ${r.who}`);
  console.log('  shown:', all.rowCount);

  console.log('\n=== CONVERSATIONS ===');
  const cv = await c.query(
    `select c.id, c.title, c.created_at, u.email, (select count(*)::int from messages m where m.conversation_id=c.id) msgs
       from conversations c join users u on u.id=c.user_id order by c.created_at`
  );
  for (const r of cv.rows) console.log(`  ${r.created_at} | ${r.email} | "${r.title}" | ${r.msgs} msgs | ${r.id}`);
  console.log('  count:', cv.rowCount);

  await c.end();
})().catch((e) => {
  console.error('ERR', e.message);
  process.exit(1);
});
