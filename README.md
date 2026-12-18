# ZAYA AI — Your Ideas. Your Intelligence.

Bilingual (Arabic / English) AI assistant: real streaming chat, saved conversations,
accounts, settings, dark/light themes, RTL/LTR, and an installable PWA.

- **Frontend:** vanilla ES modules + hand-written CSS (no framework, no runtime CDN)
- **Backend:** Node.js + Express, SQLite (`node:sqlite`, no native build)
- **AI layer:** provider adapters with automatic fallback; API keys stay server-side

---

## 1. Requirements

- Node.js **22.5+** (uses the built-in `node:sqlite`)
- npm 9+
- No database server, no Docker, no paid service

## 2. Run locally

```bash
cd zaya-ai
npm install

# optional but recommended: create your environment file
cp .env.example .env
# then edit .env (see section 3)

npm start
```

Open **http://localhost:4173**.

First run creates `data/zaya.db` automatically.

Other scripts:

```bash
npm run dev          # start with --watch
npm run build:vendor # rebuild public/vendor/vendor.js (marked + DOMPurify + highlight.js)
npm run icons        # regenerate PWA icons from public/assets/logo-512.svg
npm run e2e          # full browser test + screenshots (server must be running)
```

## 3. Environment (`.env`)

| Variable | Meaning | Default |
| --- | --- | --- |
| `PORT` | HTTP port | `4173` |
| `DATA_DIR` | SQLite location | `./data` |
| `AI_PROVIDER` | `gemini` \| `openai` \| `mock` | auto |
| `GEMINI_API_KEY` | Google AI Studio key | empty → demo lane |
| `GEMINI_MODEL` | default Gemini model | `gemini-3.5-flash-lite` |
| `GEMINI_ESCALATE_MODEL` | stronger model for heavy prompts | `gemini-3.8-flash` |
| `GEMINI_ESCALATE_DAILY_LIMIT` | escalations per day | `20` |
| `GROQ_API_KEY` | fallback provider key | empty |
| `GROQ_MODEL` | fallback model | `qwen3.8-27b` |
| `AI_MAX_TOKENS` | max reply tokens | `2048` |
| `COOKIE_SECURE` | `1` when served over HTTPS (auto in production) | `0` |
| `SESSION_DAYS` | session lifetime, sliding | `30` |
| `ADMIN_EMAIL` | the account promoted to admin at startup | `zalking059@gmail.com` |
| `DATABASE_URL` | Postgres (Neon) connection string | empty → SQLite |
| `PG_POOL_MAX` | Postgres pool size | `5` |
| `MAX_CONTEXT_MESSAGES` | messages sent to the model per request | `24` |
| `MAX_MESSAGES_PER_CONVERSATION` | stored messages per chat | `400` |
| `MAX_CONVERSATIONS_PER_USER` | chats per account | `200` |
| `MAX_DAILY_MESSAGES` | user messages per account per 24h | `300` |

**Provider order**

1. Gemini through its OpenAI-compatible endpoint
   `https://generativelanguage.googleapis.com/v1beta/openai` (free tier).
   `gemini-3.5-flash-lite` handles everything; `gemini-3.8-flash` is used only for
   "heavy" prompts (long input, code, explicit deep-analysis requests) and is capped
   at 20/day.
2. Groq (`https://api.groq.com/openai/v1`, `qwen3.8-27b`) is tried automatically when
   Gemini answers 429 / quota / auth errors, as long as `GROQ_API_KEY` is set.
3. No key at all → Pollinations public lane (`https://text.pollinations.ai/openai`),
   best-effort, 20s timeout, clearly labelled "demo" in the UI.
4. `AI_PROVIDER=mock` → fully offline demo replies (used for automated tests).

Switching provider is one line: set `AI_PROVIDER=openai` plus `AI_BASE_URL` /
`AI_MODEL` (works with OpenAI, OpenRouter, Together, Ollama, vLLM ...).

**The key is never exposed.** It is read from `process.env` in `server/providers/index.js`,
used only in an upstream `Authorization` header, never returned by any endpoint,
never rendered in the browser bundle, and never written to logs. Chat failures log
only a code and an HTTP status (`[zaya] chat failed code=RATE_LIMIT status=429`).

## 4. Privacy

- The free Gemini tier may use submitted content to improve Google products.
  The app shows this warning before the first message and permanently in Settings.
- Message content is **not logged** by the server. Chats are stored only in the local
  SQLite database.
- Deleting an account (`Settings → Delete account`) removes the user, sessions,
  conversations and messages (foreign-key cascade).

## 5. Install as a PWA on Android

1. Start the server and make it reachable from the phone
   (same Wi-Fi: `http://<your-computer-ip>:4173`).
2. Open the address in **Chrome**.
3. Menu (⋮) → **Add to Home screen** / **Install app**.
   If Chrome offers it, the in-app button appears too: `Settings → Install the app`.
4. The app opens standalone with its own icon; the shell is cached by the service worker.

> Service workers require a secure context. `localhost` works; for a LAN IP use HTTPS
> (for example a Caddy/nginx reverse proxy) or Chrome will not register the worker.

## 6. Project layout

```
zaya-ai/
├── server/
│   ├── index.js                 Express app, security headers, static + SPA fallback
│   ├── env.js                   tiny .env loader (no dependency)
│   ├── db.js                    SQLite schema, queries, usage counters
│   ├── auth.js                  bcrypt hashing, cookie sessions
│   ├── providers/
│   │   ├── index.js             provider chain wiring + safe status
│   │   ├── chain.js             primary → fallback, only before the first token
│   │   ├── openai-compatible.js generic adapter (Gemini/Groq/OpenAI/…)
│   │   ├── pollinations.js      no-key best-effort lane
│   │   └── mock.js              offline demo replies
│   └── routes/
│       ├── auth.js              register / login / logout / me / settings / delete
│       ├── conversations.js     list / create / read / rename / delete
│       └── chat.js              SSE streaming, regenerate, stop, escalation
├── public/
│   ├── index.html               app shell + inline SVG icon sprite
│   ├── manifest.webmanifest     PWA manifest
│   ├── sw.js                    service worker (offline shell, never caches /api)
│   ├── css/app.css              design system (dark/light, RTL-aware, responsive)
│   ├── css/hljs.css             code theme
│   ├── js/app.js                UI state, rendering, events
│   ├── js/api.js                backend client + SSE reader
│   ├── js/i18n.js               AR/EN dictionary
│   ├── js/markdown.js           marked → DOMPurify → highlight.js + copy buttons
│   ├── vendor/vendor.js         built bundle (marked, DOMPurify, highlight.js)
│   └── assets/                  original SVG logo + generated PNG icons
├── scripts/
│   ├── build-vendor.mjs         esbuild bundle
│   ├── gen-icons.mjs            sharp icon generation
│   └── e2e.mjs                  Playwright end-to-end test + screenshots
└── data/zaya.db                 created at runtime
```

## 7. HTTP API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | liveness |
| `GET` | `/api/config` | provider status (no secrets) |
| `POST` | `/api/auth/register` | create account + session |
| `POST` | `/api/auth/login` | sign in |
| `POST` | `/api/auth/logout` | destroy session |
| `GET` | `/api/auth/me` | current user |
| `PATCH` | `/api/settings` | name, lang, theme, system prompt, privacy ack |
| `DELETE` | `/api/account` | delete account (email confirmation) |
| `GET` | `/api/conversations` | list |
| `POST` | `/api/conversations` | create |
| `GET` | `/api/conversations/:id` | conversation + messages |
| `PATCH` | `/api/conversations/:id` | rename |
| `DELETE` | `/api/conversations/:id` | delete |
| `POST` | `/api/chat` | stream a reply (SSE: `user`, `start`, `delta`, `done`, `error`) |

## 8. Security

What the server enforces (all of it server-side; the browser copy is only a hint):

| Area | Rule |
| --- | --- |
| Passwords | bcrypt hash (cost 10). Minimum 8 characters with a letter and a digit. Never returned by any endpoint, never logged, not visible to the admin panel. |
| Sessions | 256-bit random token in an `httpOnly`, `SameSite=Lax` cookie, `Secure` in production. Stored server-side, so logout and account disabling revoke them. Sliding 30-day expiry, renewed at most once an hour. A new token is issued on every sign-in (no session fixation). |
| CSRF | `SameSite=Lax` plus an Origin/Referer/`Sec-Fetch-Site` check on every non-GET request. Cross-site writes get `403 csrf`. |
| Rate limits | Register: 5/hour per IP, 3/hour per email. Sign-in: 30/15min per IP, 10/15min per email. Chat: 20/minute per account. Admin API: 60/minute. |
| Lockout | 5 failed sign-ins for the same email + IP locks that pair for 15 minutes (`429` + `Retry-After`). Wrong password and unknown email return the same message, so accounts cannot be enumerated. |
| Ownership | Every conversation route looks the conversation up **by id and user id**. Another account gets `404`, never someone else's chat. |
| Admin | `/admin` and `/api/admin/*` answer `404` to anyone who is not an admin. Admin sign-ins are recorded (email, IP, time). Admin accounts cannot be disabled or deleted from the panel. |
| Input | Message length cap (8000), JSON body cap (1 MB), email format and length validation, `X-Content-Type-Options`, `X-Frame-Options: DENY`, a strict CSP, and no secrets in any response. |

Rate-limit state lives in process memory: correct for the current single-instance
deployment, and the keys are the same if it ever moves to Redis.

## 9. Scaling without a rewrite

The app was built so growth changes configuration, not structure.

1. **Storage is already a layer.** `server/store/index.js` picks SQLite or Postgres
   from `DATABASE_URL`; both engines expose the same async interface
   (`listUsers`, `addMessage`, `adminStats`, ...). Adding a third engine means one
   more file, no route changes.
2. **Indexes.** Postgres ships with indexes for the hot paths:
   `messages(conversation_id, seq)`, `conversations(user_id, updated_at DESC)`,
   `conversations(updated_at DESC)`, `sessions(user_id)`, `sessions(expires_at)`,
   `messages(role, created_at)`, `messages(created_at)`, `admin_logins(at DESC)`,
   plus the unique index on `users(email)`.
3. **Caps per account.** Context (`MAX_CONTEXT_MESSAGES`), messages per chat,
   chats per account, and messages per day are all environment variables, so load
   can be turned down without a deploy of new code.
4. **Connection pooling for Neon.** One small pool (`PG_POOL_MAX`, default 5) with
   10s idle timeout and a 15s connect timeout, pointed at the pooled connection
   string (`...-pooler...`). Neon's pooler multiplexes; the app does not need its own.
5. **Second provider.** `server/providers/index.js` builds a chain from environment
   variables. Set `GROQ_API_KEY` and Groq becomes the automatic fallback; any
   OpenAI-compatible endpoint is one entry in `buildLinks()`. Every provider speaks
   the same stream shape, so routes never learn provider names.
6. **Cheaper model.** `GEMINI_MODEL` / `GEMINI_ESCALATE_MODEL`, or the admin panel's
   default model, switch models with no code change.
7. **Migration path.** SQLite → Postgres is a copy of rows in FK order
   (users → conversations → messages → sessions). Nothing in the app holds local state
   except the in-memory rate-limit buckets and the 5-second site-settings cache.
8. **Backups.** Neon keeps point-in-time restore on its own plans; for SQLite, copy
   `data/zaya.db` (WAL mode: copy the `-wal` file too, or run `VACUUM INTO`).
9. **Multiple instances.** Everything is already stateless except the rate-limit
   buckets and the settings cache. Move those two to Redis/Postgres before adding a
   second instance, and keep the admin panel on one instance or make its log writes
   append-only.

## 10. Image generation

Images are generated with Pollinations (`https://image.pollinations.ai/prompt/<prompt>`),
which needs no key and no account. The user asks in plain language ("ارسم ..." /
"generate an image of ...") or toggles the image button in the composer.

- **One image per request**, maximum side 1024 px (`IMAGE_MODEL`, `IMAGE_BASE_URL`).
- **10 images per user per day** (`MAX_IMAGES_PER_DAY`); the counter is per account,
  not per process, and the admin panel shows it per user.
- **Retry**: up to 3 attempts with a 5s then 8s pause when the provider answers 503
  ("Classic API is at its limit"), then a clear "image service is busy" message.
- **Storage**: the bytes are stored in the `images` table as base64 (SQLite or
  Postgres) and served from `/api/images/:id` with an ownership check. Nothing
  points at the provider, so an image survives restarts and never expires.
- **Experimental**: the UI says so in the composer and in Settings, because the
  free endpoint can stop or return an inaccurate picture.

The text chat is untouched: a message only becomes an image request when the user
asks for one explicitly (prefix match or the image button).

## 11. Google sign-in

`server/routes/google.js` implements the OAuth 2.0 authorization-code flow with
`openid email profile` only. It is inert until two variables exist:

| Variable | Meaning |
| --- | --- |
| `GOOGLE_CLIENT_ID` | OAuth client id (Web application) |
| `GOOGLE_CLIENT_SECRET` | OAuth client secret |
| `PUBLIC_URL` | optional; defaults to the request host |

Redirect URI to register in Google Cloud: `<PUBLIC_URL>/auth/google/callback`.

- First sign-in creates the account (name, email, `google_id`); a later sign-in
  matches by `google_id`, and an existing email account is linked instead of
  duplicated.
- `state` is a random 192-bit value in an httpOnly cookie, checked on the callback;
  the callback is rate limited per IP.
- Without the two variables, `/auth/google` answers 503 and the sign-in screen
  keeps the email/password form, so nobody is locked out.

## 12. Known limits

- SQLite is single-instance only; production runs on Postgres (Neon).
- No email verification or password reset yet (no mail service is configured).
- Rate limits are per process (see section 9, item 9).
- The no-key demo lane is a shared public service: expect rate limits and occasional errors.
- Gemini/Groq calls are implemented against their documented OpenAI-compatible APIs but
  have not been executed here, because no API key exists in this environment.
