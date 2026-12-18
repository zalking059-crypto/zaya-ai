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
| `COOKIE_SECURE` | `1` when served over HTTPS | `0` |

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

## 8. Known limits

- Single-instance SQLite: fine for personal/small-team use, not for horizontal scaling.
- No email verification or password reset yet (no mail service is configured).
- The no-key demo lane is a shared public service: expect rate limits and occasional errors.
- Gemini/Groq calls are implemented against their documented OpenAI-compatible APIs but
  have not been executed here, because no API key exists in this environment.
