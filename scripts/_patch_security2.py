import re

# ---------- auth.js: cost 12 + rehash detection
p = 'server/auth.js'
s = open(p).read()
old = """export const hashPassword = (plain) => bcrypt.hashSync(plain, 10);
export const verifyPassword = (plain, hash) => bcrypt.compareSync(plain, hash);"""
new = """// Cost 12: ~4x the work of 10 for an attacker, still under ~250ms here.
const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS || 12);

export const hashPassword = (plain) => bcrypt.hashSync(plain, BCRYPT_ROUNDS);
export const verifyPassword = (plain, hash) => bcrypt.compareSync(plain, hash);

/**
 * True when a stored hash was made with a weaker cost than we use now.
 * The login route re-hashes on the spot, so old accounts get upgraded on their
 * next sign-in without anyone being asked to change a password.
 */
export const needsRehash = (hash) => {
  try {
    return bcrypt.getRounds(String(hash)) < BCRYPT_ROUNDS;
  } catch {
    return true;
  }
};"""
assert old in s
s = s.replace(old, new, 1)
open(p, 'w').write(s)
print('auth.js rounds 12:', 'BCRYPT_ROUNDS' in s)

# ---------- login route: upgrade the hash after a successful password check
p = 'server/routes/auth.js'
s = open(p).read()
s = s.replace(
    "import { hashPassword, verifyPassword, issueSession, clearSession, requireAuth, publicUser, COOKIE_NAME } from '../auth.js';",
    "import { hashPassword, verifyPassword, needsRehash, issueSession, clearSession, requireAuth, publicUser, COOKIE_NAME } from '../auth.js';",
    1,
)
old = """    resetLimit(`login:fail:${email}:${ip}`);
    resetLimit(lockKey);"""
new = """    resetLimit(`login:fail:${email}:${ip}`);
    resetLimit(lockKey);

    // Silent upgrade: an account created under the old cost is re-hashed with
    // the current one the first time it signs in. Never blocks the response.
    if (needsRehash(user.password_hash)) {
      store.setPasswordHash(user.id, hashPassword(password)).catch(() => {});
    }"""
assert old in s
s = s.replace(old, new, 1)
open(p, 'w').write(s)
print('login rehash wired:', 'needsRehash' in s)

# ---------- stores: setPasswordHash
p = 'server/store/postgres.js'
s = open(p).read()
anchor = "    async deleteUser(id) {"
assert anchor in s
s = s.replace(anchor, """    async setPasswordHash(id, hash) {
      await q('UPDATE users SET password_hash = ? WHERE id = ?', [String(hash), id]);
    },
""" + anchor, 1)
open(p, 'w').write(s)
print('postgres setPasswordHash:', 'setPasswordHash' in s)

p = 'server/store/sqlite.js'
s = open(p).read()
anchor = "    async deleteUser(id) {"
assert anchor in s
s = s.replace(anchor, """    async setPasswordHash(id, hash) {
      db.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(String(hash), id);
    },
""" + anchor, 1)
open(p, 'w').write(s)
print('sqlite setPasswordHash:', 'setPasswordHash' in s)

# ---------- Neon: verify the server certificate
p = 'server/store/postgres.js'
s = open(p).read()
old = "      ssl: /localhost|127\\.0\\.0\\.1/.test(connectionString) ? false : { rejectUnauthorized: false },"
new = """      // TLS with full certificate verification against Node's root CAs.
      // PG_NO_VERIFY=1 is the escape hatch for a provider with a private CA.
      ssl: /localhost|127\\.0\\.0\\.1/.test(connectionString)
        ? false
        : { rejectUnauthorized: process.env.PG_NO_VERIFY !== '1' },"""
assert old in s
s = s.replace(old, new, 1)
open(p, 'w').write(s)
print('neon verify-full:', 'PG_NO_VERIFY' in s)
