const fs = require('fs');
const { Client } = require('pg');
const url = fs.readFileSync('/tmp/dburl.txt', 'utf8').trim();

// Remove our own automation traffic (headless Chrome from the sandbox) and the
// @zaya.test demo account, so the panel only shows real visits.
const SANDBOX_IPS = ['34.222.184.178', '35.227.183.65', '34.83.207.104', '127.0.0.1'];

(async () => {
  const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await c.connect();

  const bot = await c.query(
    "delete from visits where device = 'bot' and ip = any($1::text[]) returning id",
    [SANDBOX_IPS]
  );
  console.log('automation rows removed:', bot.rowCount);

  const sandbox = await c.query('delete from visits where ip = any($1::text[]) returning id', [SANDBOX_IPS]);
  console.log('sandbox guest rows removed:', sandbox.rowCount);

  const tests = await c.query("select id, email from users where email like '%@zaya.test'");
  for (const row of tests.rows) {
    const v = await c.query('delete from visits where user_id = $1 returning id', [row.id]);
    await c.query('delete from users where id = $1', [row.id]);
    console.log('removed test account', row.email, 'with', v.rowCount, 'visit rows');
  }

  const left = await c.query(
    `select v.at, v.path, v.kind, v.ip, v.device, v.country, coalesce(u.email, 'guest') who
       from visits v left join users u on u.id = v.user_id order by v.at desc limit 20`
  );
  console.log('REMAINING VISITS');
  for (const r of left.rows) console.log(' ', r.at, r.kind, r.path, r.device, r.country, r.ip, r.who);

  const t = await c.query(`select (select count(*)::int from users) users,
      (select count(*)::int from conversations) convs, (select count(*)::int from messages) msgs,
      (select count(*)::int from visits) visits`);
  console.log('TOTALS', JSON.stringify(t.rows[0]));
  await c.end();
})().catch((e) => {
  console.error('ERR', e.message);
  process.exit(1);
});
