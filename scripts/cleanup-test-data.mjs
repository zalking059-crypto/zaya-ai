/**
 * Removes test accounts and their data from the production database.
 * Deletes only known test identities: the probe account the user asked about
 * and any address under the @zaya.test domain used by automated checks.
 */
import fs from 'node:fs';
import pg from 'pg';

const url = fs.readFileSync('/tmp/dburl.txt', 'utf8').trim();
const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });

await client.connect();

const before = await client.query(`
  SELECT
    (SELECT count(*) FROM users) AS users,
    (SELECT count(*) FROM conversations) AS conversations,
    (SELECT count(*) FROM messages) AS messages
`);
console.log('before:', before.rows[0]);

const targets = await client.query(`
  SELECT id, email FROM users
   WHERE email LIKE '%@zaya.test'
      OR id = 'usr_znzb3gxgmymxt7zcy9'
`);
console.log('deleting', targets.rowCount, 'test accounts:');
for (const row of targets.rows) console.log('  -', row.id, row.email);

const del = await client.query(`
  DELETE FROM users
   WHERE email LIKE '%@zaya.test'
      OR id = 'usr_znzb3gxgmymxt7zcy9'
`);
console.log('deleted rows:', del.rowCount);

const after = await client.query(`
  SELECT
    (SELECT count(*) FROM users) AS users,
    (SELECT count(*) FROM conversations) AS conversations,
    (SELECT count(*) FROM messages) AS messages,
    (SELECT count(*) FROM sessions) AS sessions
`);
console.log('after:', after.rows[0]);

const probeConv = await client.query('SELECT id FROM conversations WHERE id = $1', ['cnv_j16derd1dmmxt7zd7t']);
console.log('probe conversation still present:', probeConv.rowCount > 0);

await client.end();
