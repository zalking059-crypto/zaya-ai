/**
 * Fake Google OAuth server for local tests.
 * /authorize -> redirects back to the app with a code (or an error)
 * /token     -> { access_token }
 * /userinfo  -> a profile
 */
import http from 'node:http';

const PORT = Number(process.env.FAKE_GOOGLE_PORT || 4420);
const PROFILE = {
  sub: process.env.FAKE_GOOGLE_SUB || 'google-sub-12345',
  email: process.env.FAKE_GOOGLE_EMAIL || 'guser@zaya.test',
  name: process.env.FAKE_GOOGLE_NAME || 'Google User',
  email_verified: process.env.FAKE_GOOGLE_VERIFIED !== 'false',
};
const DENY = process.env.FAKE_GOOGLE_DENY === '1';

http
  .createServer((req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

    if (url.pathname === '/authorize') {
      const redirect = url.searchParams.get('redirect_uri');
      const state = url.searchParams.get('state');
      if (DENY) {
        res.writeHead(302, { Location: `${redirect}?error=access_denied&state=${state}` });
        return res.end();
      }
      res.writeHead(302, { Location: `${redirect}?code=fake-code&state=${state}` });
      return res.end();
    }

    if (url.pathname === '/token') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const params = new URLSearchParams(body);
        if (params.get('code') !== 'fake-code') {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end('{"error":"invalid_grant"}');
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ access_token: 'fake-access-token', token_type: 'Bearer', expires_in: 3600 }));
      });
      return;
    }

    if (url.pathname === '/userinfo') {
      if (req.headers.authorization !== 'Bearer fake-access-token') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        return res.end('{"error":"invalid_token"}');
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(PROFILE));
    }

    res.writeHead(404).end('{}');
  })
  .listen(PORT, '127.0.0.1', () => console.log(`fake google on ${PORT}`));
