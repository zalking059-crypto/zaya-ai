/** Thin client for the ZAYA AI backend. Same-origin, cookie session. */

async function request(path, { method = 'GET', body, signal } = {}) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });

  let data = null;
  const type = res.headers.get('content-type') || '';
  if (type.includes('application/json')) data = await res.json().catch(() => null);

  if (!res.ok) {
    const err = new Error(data?.message || data?.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.code = data?.error;
    err.errors = data?.errors;
    throw err;
  }
  return data;
}

/** Reads an SSE body and forwards each parsed event. */
async function readStream(res, onEvent) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const flush = (raw) => {
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload) continue;
      try {
        onEvent(JSON.parse(payload));
      } catch {
        /* ignore malformed keep-alive chunks */
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      flush(buffer.slice(0, idx));
      buffer = buffer.slice(idx + 2);
    }
  }
  if (buffer.trim()) flush(buffer);
}

export const api = {
  config: () => request('/api/config'),
  me: () => request('/api/auth/me'),
  usage: () => request('/api/usage'),
  googleStatus: () => request('/api/auth/google/status'),
  verifyEmail: (email, code) => request('/api/auth/verify-email', { method: 'POST', body: { email, code } }),
  resendVerification: (email) =>
    request('/api/auth/resend-verification', { method: 'POST', body: { email } }),
  changeEmail: (email, password, newEmail) =>
    request('/api/auth/change-email', { method: 'POST', body: { email, password, newEmail } }),
  login: (email, password) => request('/api/auth/login', { method: 'POST', body: { email, password } }),
  register: (name, email, password, lang) =>
    request('/api/auth/register', { method: 'POST', body: { name, email, password, lang } }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  updateSettings: (patch) => request('/api/settings', { method: 'PATCH', body: patch }),
  changePassword: (currentPassword, newPassword) =>
    request('/api/settings/password', { method: 'POST', body: { currentPassword, newPassword } }),
  deleteAccount: (confirmEmail) => request('/api/account', { method: 'DELETE', body: { confirm: confirmEmail } }),

  listConversations: () => request('/api/conversations'),
  getConversation: (id) => request(`/api/conversations/${id}`),
  createConversation: (title) => request('/api/conversations', { method: 'POST', body: { title } }),
  renameConversation: (id, title) => request(`/api/conversations/${id}`, { method: 'PATCH', body: { title } }),
  deleteConversation: (id) => request(`/api/conversations/${id}`, { method: 'DELETE' }),

  upload: (payload) => request('/api/upload', { method: 'POST', body: payload }),

  transcribe: (audio, mime) => request('/api/voice/transcribe', { method: 'POST', body: { audio, mime } }),

  async speak(text) {
    const res = await fetch('/api/voice/speak', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) {
      const err = new Error('tts');
      err.code = 'TTS';
      throw err;
    }
    return res.blob();
  },

  async chatStream({ conversationId, content, regenerate = false, fileId = null, signal, onEvent }) {
    const res = await fetch('/api/chat', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ conversationId, content, regenerate, fileId }),
      signal,
    });

    if (!res.ok) {
      let message = `HTTP ${res.status}`;
      let code = null;
      let body = null;
      try {
        body = await res.json();
        message = body.message || body.error || message;
        code = body.error;
      } catch {}
      const err = new Error(message);
      err.status = res.status;
      err.code = code;
      if (body && body.usage) err.usage = body.usage;
      throw err;
    }
    await readStream(res, onEvent);
  },
};
