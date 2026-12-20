/**
 * ZAYA AI - front end application.
 * Vanilla ES modules: no framework, no build step for app code.
 */
import { t, applyI18n, SUGGESTIONS } from './i18n.js';
import { renderMarkdown, decorate, copyText } from './markdown.js';
import { api } from './api.js';

/* ------------------------------------------------------------------ dom */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const el = {
  authView: $('#auth-view'),
  authForm: $('#auth-form'),
  authError: $('#auth-error'),
  authSubmit: $('#auth-submit'),
  authLang: $('#auth-lang'),
  authTheme: $('#auth-theme'),
  tabs: $('.tabs'),
  shell: $('#shell'),
  sidebar: $('#sidebar'),
  scrim: $('#scrim'),
  convList: $('#conv-list'),
  convCount: $('#conv-count'),
  title: $('#conv-title'),
  chip: $('#provider-chip'),
  chipText: $('#provider-text'),
  thread: $('#thread'),
  scroll: $('#chat-scroll'),
  empty: $('#empty-state'),
  suggestions: $('#suggestions'),
  composer: $('#composer'),
  input: $('#input'),
  send: $('#send-btn'),
  stop: $('#stop-btn'),
  googleBtn: $('#google-btn'),
  oauthError: $('#auth-oauth-error'),
  verifyView: $('#verify-view'),
  verifyForm: $('#verify-form'),
  verifySub: $('#verify-sub'),
  verifyError: $('#verify-error'),
  verifySubmit: $('#verify-submit'),
  verifyResend: $('#verify-resend'),
  verifyChange: $('#verify-change'),
  verifyBack: $('#verify-back'),
  changeForm: $('#change-form'),
  changeError: $('#change-error'),
  changeSubmit: $('#change-submit'),
  hint: $('#composer-hint'),
  privacy: $('#privacy-banner'),
  modal: $('#settings-modal'),
  toasts: $('#toasts'),
  userName: $('#user-name'),
  userMail: $('#user-mail'),
  userAvatar: $('#user-avatar'),
  langBtn: $('#lang-btn'),
  installBtn: $('#install-btn'),
};

/* ---------------------------------------------------------------- state */
const LS = { theme: 'zaya.theme', lang: 'zaya.lang' };

const state = {
  lang: localStorage.getItem(LS.lang) || 'ar',
  theme: localStorage.getItem(LS.theme) || 'dark',
  authMode: 'login',
  user: null,
  provider: null,
  conversations: [],
  activeId: null,
  messages: [],
  streaming: false,
  controller: null,
  deferredInstall: null,
  settingsSnapshot: null,
  verifyEmail: null,
};

/* ---------------------------------------------------------------- utils */
const initialOf = (name) => (String(name || 'Z').trim()[0] || 'Z').toUpperCase();

function fmtTime(iso) {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat(state.lang === 'ar' ? 'ar-EG' : 'en-US', {
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

function toast(message, type = '') {
  const node = document.createElement('div');
  node.className = `toast ${type}`;
  node.textContent = message;
  el.toasts.appendChild(node);
  setTimeout(() => {
    node.classList.add('is-out');
    setTimeout(() => node.remove(), 220);
  }, 2400);
}

/** Small promise-based dialog matching the app's design. */
function dialog({ title, body, confirmText, cancelText, danger = false, input = null }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal';
    wrap.innerHTML = `
      <div class="modal-card small" role="dialog" aria-modal="true">
        <header class="modal-head"><h2></h2>
          <button class="icon-btn" data-dlg="cancel" aria-label="close"><svg><use href="#i-close"/></svg></button>
        </header>
        <div class="modal-body"><p class="dlg-body"></p>
          ${input ? '<label class="field"><span class="dlg-input-label"></span><input type="text" class="dlg-input"></label>' : ''}
        </div>
        <footer class="modal-foot">
          <span class="save-state dlg-error"></span>
          <div class="dlg-actions">
            <button class="btn btn-ghost" data-dlg="cancel"></button>
            <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-dlg="ok"></button>
          </div>
        </footer>
      </div>`;
    wrap.querySelector('h2').textContent = title;
    wrap.querySelector('.dlg-body').textContent = body;
    wrap.querySelector('[data-dlg="ok"]').textContent = confirmText;
    wrap.querySelectorAll('[data-dlg="cancel"]').forEach((b) => (b.textContent = b.textContent || cancelText));
    wrap.querySelector('.dlg-actions [data-dlg="cancel"]').textContent = cancelText;

    const inputEl = wrap.querySelector('.dlg-input');
    if (input) {
      wrap.querySelector('.dlg-input-label').textContent = input.label;
      inputEl.placeholder = input.placeholder || '';
    }

    const close = (value) => {
      wrap.remove();
      document.removeEventListener('keydown', onKey);
      resolve(value);
    };
    const submit = () => {
      if (input && inputEl.value.trim() !== input.expect) {
        wrap.querySelector('.dlg-error').textContent = input.mismatch;
        return;
      }
      close(input ? inputEl.value.trim() : true);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close(false);
      if (e.key === 'Enter' && input) submit();
    };

    wrap.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-dlg]');
      if (!btn) return;
      if (btn.dataset.dlg === 'ok') submit();
      else close(false);
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(wrap);
    (inputEl || wrap.querySelector('[data-dlg="ok"]')).focus();
  });
}

/* ------------------------------------------------------- theme / language */
function setTheme(theme, { persist = true } = {}) {
  state.theme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = state.theme;
  const meta = $('#meta-theme');
  if (meta) meta.setAttribute('content', state.theme === 'dark' ? '#101827' : '#f4f7fb');
  if (persist) localStorage.setItem(LS.theme, state.theme);
  if (el.authTheme) el.authTheme.textContent = state.theme === 'dark' ? t(state.lang, 'auth.theme') : t(state.lang, 'auth.themeLight');
  syncSeg('theme', state.theme);
}

function setLang(lang, { persist = true } = {}) {
  state.lang = lang === 'en' ? 'en' : 'ar';
  if (persist) localStorage.setItem(LS.lang, state.lang);
  applyI18n(state.lang);
  if (el.langBtn) el.langBtn.textContent = state.lang === 'ar' ? 'EN' : 'ع';
  if (el.authLang) el.authLang.textContent = state.lang === 'ar' ? 'English' : 'العربية';
  if (el.authTheme) el.authTheme.textContent = state.theme === 'dark' ? t(state.lang, 'auth.theme') : t(state.lang, 'auth.themeLight');
  updateHint();
  renderSuggestions();
  renderProviderChip();
  syncSeg('lang', state.lang);
  if (state.activeId && state.messages.length) renderThread();
  if (!el.modal.classList.contains('is-hidden')) fillSettings();
}

function syncSeg(kind, value) {
  const map = { lang: '[data-set-lang]', theme: '[data-set-theme]' };
  $$(map[kind]).forEach((b) => b.classList.toggle('is-active', b.dataset[kind === 'lang' ? 'setLang' : 'setTheme'] === value));
}

/* -------------------------------------------------------------- provider */
function setProvider(provider) {
  state.provider = provider;
  renderProviderChip();
}

function renderProviderChip() {
  const p = state.provider;
  if (!p || !el.chip) return;
  el.chip.hidden = false;
  el.chip.classList.toggle('chip-demo', !!p.demo);
  el.chip.classList.toggle('chip-live', !p.demo);
  const unconfigured = p.name === 'unconfigured';
  el.chipText.textContent = unconfigured
    ? t(state.lang, 'chat.noProvider')
    : p.demo
      ? t(state.lang, 'chat.demoBadge')
      : `${labelFor(p.name)} · ${shortModel(p.model)}`;
  el.chip.title = unconfigured
    ? t(state.lang, 'chat.noProviderTitle')
    : p.demo
      ? t(state.lang, 'chat.demoTitle')
      : `${p.name} · ${p.model}`;
  el.chip.classList.toggle('chip-demo', !!p.demo || unconfigured);
  updateHint();
}

const labelFor = (name) =>
  ({ gemini: 'Gemini', groq: 'Groq', openai: 'OpenAI', pollinations: 'Demo', mock: 'Demo' })[name] || name;

const shortModel = (model) =>
  String(model || '')
    .replace(/^gemini-/, '')
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

function updateHint() {
  if (!el.hint) return;
  el.hint.textContent = state.provider?.demo ? t(state.lang, 'chat.demoHint') : t(state.lang, 'chat.enterHint');
}

/* --------------------------------------------------------------- google */
/**
 * Google sign-in is optional and always comes *after* the email/password form.
 * The form and the tabs are never hidden: a Google outage or a missing
 * configuration must never lock anyone out of their account.
 */
function applyGoogleOnly(enabled) {
  if (!el.googleBtn) return;
  el.googleBtn.classList.toggle('is-hidden', !enabled);
  const divider = document.getElementById('google-or');
  if (divider) divider.classList.toggle('is-hidden', !enabled);
  state.googleOnly = enabled;
}

function showOauthError(code) {
  if (!el.oauthError || !code) return;
  const map = {
    oauth_denied: 'auth.errOauthDenied',
    account_disabled: 'auth.errDisabled',
    oauth_unverified: 'auth.errOauthUnverified',
  };
  el.oauthError.textContent = t(state.lang, map[code] || 'auth.errOauth');
}

/* ------------------------------------------------------------------ auth */
function showAuth() {
  hideVerify();
  el.authView.classList.remove('is-hidden');
  el.shell.classList.add('is-hidden');
  state.user = null;
  state.usage = null;
  const usageLine = $('#usage-line');
  if (usageLine) usageLine.hidden = true;
  state.activeId = null;
  state.messages = [];
}

function setAuthMode(mode) {
  state.authMode = mode;
  el.tabs.dataset.active = mode;
  $$('.tab', el.tabs).forEach((b) => b.classList.toggle('is-active', b.dataset.authTab === mode));
  $('[data-field="name"]').classList.toggle('is-hidden', mode !== 'register');
  el.authSubmit.textContent = t(state.lang, mode === 'register' ? 'auth.submitRegister' : 'auth.submitLogin');
  const pw = el.authForm.querySelector('[name="password"]');
  pw.autocomplete = mode === 'register' ? 'new-password' : 'current-password';
  el.authError.textContent = '';
}

async function submitAuth(e) {
  e.preventDefault();
  const form = new FormData(el.authForm);
  const name = String(form.get('name') || '').trim();
  const email = String(form.get('email') || '').trim();
  const password = String(form.get('password') || '');
  el.authError.textContent = '';

  if (!email || !password || (state.authMode === 'register' && name.length < 2) || password.length < 8) {
    el.authError.textContent = t(state.lang, 'auth.errFields');
    return;
  }

  el.authSubmit.disabled = true;
  el.authSubmit.classList.add('is-loading');
  const label = el.authSubmit.textContent;
  el.authSubmit.textContent = t(state.lang, 'auth.working');
  try {
    const res =
      state.authMode === 'register'
        ? await api.register(name, email, password, state.lang)
        : await api.login(email, password);
    if (res && res.needsVerification) {
      el.authForm.reset();
      showVerify(res.email, '');
      return;
    }
    el.authForm.reset();
    await enterApp(res.user);
  } catch (err) {
    if (err.code === 'email_taken') el.authError.textContent = t(state.lang, 'auth.errEmailTaken');
    else if (err.code === 'email_unverified') {
      el.authForm.reset();
      showVerify(err.email || email, t(state.lang, 'verify.needFirst'));
      return;
    } else if (err.code === 'mail_not_configured' || err.code === 'mail_failed')
      el.authError.textContent = t(state.lang, 'verify.errSend');
    else if (err.code === 'invalid_credentials') el.authError.textContent = t(state.lang, 'auth.errCredentials');
    else if (err.code === 'validation') el.authError.textContent = t(state.lang, 'auth.errFields');
    else if (err.code === 'account_disabled') el.authError.textContent = t(state.lang, 'auth.errDisabled');
    else if (err.code === 'registration_closed') el.authError.textContent = t(state.lang, 'auth.errClosed');
    else if (err.code === 'rate_limited' || err.status === 429)
      el.authError.textContent = errorMessage('rate_limited', { retryAfter: err.retryAfter || 60 });
    else el.authError.textContent = t(state.lang, 'auth.errGeneric');
  } finally {
    el.authSubmit.disabled = false;
    el.authSubmit.classList.remove('is-loading');
    el.authSubmit.textContent = label;
  }
}

/* ------------------------------------------------------- email verification */
/**
 * Shown after sign-up, and when a sign-in is refused because the address was
 * never confirmed. The email/password form stays one click away.
 */
function showVerify(email, message) {
  state.verifyEmail = email;
  if (el.verifyView) el.verifyView.classList.remove('is-hidden');
  el.authForm.classList.add('is-hidden');
  el.tabs.classList.add('is-hidden');
  if (el.googleBtn) el.googleBtn.classList.add('is-hidden');
  const divider = document.getElementById('google-or');
  if (divider) divider.classList.add('is-hidden');
  if (el.verifySub) el.verifySub.textContent = t(state.lang, 'verify.sentTo').replace('{email}', email);
  if (el.verifyError) el.verifyError.textContent = message || '';
  if (el.changeForm) el.changeForm.classList.add('is-hidden');
  if (el.verifyForm) {
    el.verifyForm.reset();
    el.verifyForm.classList.remove('is-hidden');
    const input = el.verifyForm.querySelector('[name="code"]');
    if (input) input.focus();
  }
}

function hideVerify() {
  if (el.verifyView) el.verifyView.classList.add('is-hidden');
  el.authForm.classList.remove('is-hidden');
  el.tabs.classList.remove('is-hidden');
  const enabled = !!state.googleOnly;
  if (el.googleBtn) el.googleBtn.classList.toggle('is-hidden', !enabled);
  const divider = document.getElementById('google-or');
  if (divider) divider.classList.toggle('is-hidden', !enabled);
  state.verifyEmail = null;
}

async function submitVerify(e) {
  e.preventDefault();
  const code = String(new FormData(el.verifyForm).get('code') || '').replace(/\s+/g, '');
  el.verifyError.textContent = '';
  if (!/^\d{6}$/.test(code)) {
    el.verifyError.textContent = t(state.lang, 'verify.errCode');
    return;
  }
  el.verifySubmit.disabled = true;
  try {
    const res = await api.verifyEmail(state.verifyEmail, code);
    hideVerify();
    await enterApp(res.user);
  } catch (err) {
    if (err.code === 'code_expired') el.verifyError.textContent = t(state.lang, 'verify.errExpired');
    else if (err.code === 'too_many_attempts') el.verifyError.textContent = t(state.lang, 'verify.errAttempts');
    else if (err.code === 'invalid_code') el.verifyError.textContent = t(state.lang, 'verify.errCode');
    else if (err.code === 'already_verified') el.verifyError.textContent = t(state.lang, 'verify.errVerified');
    else if (err.status === 429) el.verifyError.textContent = t(state.lang, 'verify.errRate');
    else el.verifyError.textContent = t(state.lang, 'auth.errGeneric');
  } finally {
    el.verifySubmit.disabled = false;
  }
}

async function resendVerify() {
  el.verifyError.textContent = '';
  el.verifyResend.disabled = true;
  try {
    const res = await api.resendVerification(state.verifyEmail);
    if (res.mailSent) toast(t(state.lang, 'verify.resent'), 'ok');
    else el.verifyError.textContent = t(state.lang, 'verify.errSend');
  } catch (err) {
    if (err.code === 'resend_limit') el.verifyError.textContent = t(state.lang, 'verify.errLimit');
    else el.verifyError.textContent = t(state.lang, 'verify.errSend');
  } finally {
    el.verifyResend.disabled = false;
  }
}

async function submitChangeEmail(e) {
  e.preventDefault();
  const form = new FormData(el.changeForm);
  const newEmail = String(form.get('newEmail') || '').trim();
  const password = String(form.get('password') || '');
  el.changeError.textContent = '';
  el.changeSubmit.disabled = true;
  try {
    const res = await api.changeEmail(state.verifyEmail, password, newEmail);
    showVerify(res.email, t(state.lang, 'verify.changed'));
    toast(t(state.lang, 'verify.resent'), 'ok');
  } catch (err) {
    if (err.code === 'email_taken') el.changeError.textContent = t(state.lang, 'auth.errEmailTaken');
    else if (err.code === 'invalid_credentials') el.changeError.textContent = t(state.lang, 'auth.errCredentials');
    else if (err.code === 'validation') el.changeError.textContent = t(state.lang, 'auth.errFields');
    else el.changeError.textContent = t(state.lang, 'auth.errGeneric');
  } finally {
    el.changeSubmit.disabled = false;
  }
}

/* ------------------------------------------------------- password change */
async function savePassword() {
  const cur = $('#set-pw-current');
  const next = $('#set-pw-new');
  const conf = $('#set-pw-confirm');
  const err = $('#set-pw-error');
  if (!cur || !next || !conf || !err) return;
  err.textContent = '';
  const value = next.value;
  if (value.length < 8 || !/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) {
    err.textContent = t(state.lang, 'settings.passwordWeak');
    return;
  }
  if (value !== conf.value) {
    err.textContent = t(state.lang, 'settings.passwordMismatch');
    return;
  }
  try {
    await api.changePassword(cur.value, value);
    cur.value = next.value = conf.value = '';
    toast(t(state.lang, 'settings.passwordSaved'), 'ok');
  } catch (e) {
    if (e.code === 'invalid_credentials') err.textContent = t(state.lang, 'settings.passwordWrong');
    else if (e.code === 'validation') err.textContent = t(state.lang, 'settings.passwordWeak');
    else err.textContent = t(state.lang, 'auth.errGeneric');
  }
}

async function enterApp(user) {
  state.user = user;
  loadUsage();
  document.getElementById('admin-link')?.classList.toggle('is-hidden', !user.isAdmin);
  el.authView.classList.add('is-hidden');
  el.shell.classList.remove('is-hidden');
  el.userName.textContent = user.name;
  el.userMail.textContent = user.email;
  el.userAvatar.textContent = initialOf(user.name);
  setTheme(user.theme || state.theme);
  setLang(user.lang || state.lang);
  setTitle(null);
  showEmpty(true);
  await loadConversations();
  if (!user.privacyAck) showPrivacy(true);
  el.input.focus();
}

/* ----------------------------------------------------------- privacy note */
function showPrivacy(show) {
  el.privacy.classList.toggle('is-hidden', !show);
}

async function ackPrivacy() {
  showPrivacy(false);
  if (!state.user || state.user.privacyAck) return;
  state.user.privacyAck = true;
  try {
    await api.updateSettings({ privacyAck: true });
  } catch {
    /* non-fatal: it will be asked again next session */
  }
}

/* -------------------------------------------------------- conversations */
async function loadConversations() {
  try {
    const { conversations } = await api.listConversations();
    state.conversations = conversations;
    renderConversations();
  } catch {
    /* keep the UI usable */
  }
}

function renderConversations() {
  el.convList.innerHTML = '';
  el.convCount.textContent = String(state.conversations.length);
  if (!state.conversations.length) {
    const p = document.createElement('p');
    p.className = 'conv-empty';
    p.textContent = t(state.lang, 'nav.chatsEmpty');
    el.convList.appendChild(p);
    return;
  }
  for (const conv of state.conversations) {
    const item = document.createElement('div');
    item.className = 'conv-item' + (conv.id === state.activeId ? ' is-active' : '');
    item.setAttribute('role', 'button');
    item.tabIndex = 0;
    item.dataset.id = conv.id;
    item.innerHTML = `
      <svg><use href="#i-chat"/></svg>
      <span class="conv-name"></span>
      <span class="conv-actions">
        <button class="mini-btn" data-act="rename" title="${t(state.lang, 'conv.rename')}" aria-label="${t(state.lang, 'conv.rename')}"><svg><use href="#i-pencil"/></svg></button>
        <button class="mini-btn" data-act="delete" title="${t(state.lang, 'conv.delete')}" aria-label="${t(state.lang, 'conv.delete')}"><svg><use href="#i-trash"/></svg></button>
      </span>`;
    item.querySelector('.conv-name').textContent = conv.title || t(state.lang, 'chat.newTitle');
    el.convList.appendChild(item);
  }
}

function setTitle(title) {
  if (!title) {
    el.title.textContent = t(state.lang, 'chat.newTitle');
    el.title.setAttribute('title', '');
    return;
  }
  el.title.textContent = title;
  el.title.setAttribute('title', title);
}

async function openConversation(id) {
  if (state.streaming) stopStreaming();
  try {
    const { conversation, messages } = await api.getConversation(id);
    state.activeId = conversation.id;
    state.messages = messages;
    setTitle(conversation.title);
    renderThread();
    renderConversations();
    closeSidebar();
    if (!state.user?.privacyAck) showPrivacy(true);
  } catch {
    toast(t(state.lang, 'common.error'), 'err');
  }
}

function newChat() {
  if (state.streaming) stopStreaming();
  state.activeId = null;
  state.messages = [];
  el.thread.innerHTML = '';
  setTitle(null);
  showEmpty(true);
  renderConversations();
  closeSidebar();
  el.input.focus();
}

async function renameConversation(id, currentTitle) {
  const value = await dialog({
    title: t(state.lang, 'conv.rename'),
    body: '',
    confirmText: t(state.lang, 'settings.save'),
    cancelText: t(state.lang, 'conv.cancel'),
    input: { label: currentTitle, expect: null, placeholder: currentTitle, mismatch: '' },
  }).catch(() => null);
  // dialog with input returns the typed value only if non-empty
  if (!value) return;
  try {
    const { conversation } = await api.renameConversation(id, value);
    if (state.activeId === id) setTitle(conversation.title);
    await loadConversations();
    toast(t(state.lang, 'conv.renamed'), 'ok');
  } catch {
    toast(t(state.lang, 'common.error'), 'err');
  }
}

async function removeConversation(id) {
  const ok = await dialog({
    title: t(state.lang, 'conv.deleteTitle'),
    body: t(state.lang, 'conv.deleteBody'),
    confirmText: t(state.lang, 'conv.deleteBtn'),
    cancelText: t(state.lang, 'conv.cancel'),
    danger: true,
  });
  if (!ok) return;
  try {
    await api.deleteConversation(id);
    if (state.activeId === id) newChat();
    await loadConversations();
    toast(t(state.lang, 'conv.deleted'), 'ok');
  } catch {
    toast(t(state.lang, 'common.error'), 'err');
  }
}

/* -------------------------------------------------------------- messages */
function showEmpty(show) {
  el.empty.classList.toggle('is-hidden', !show);
  el.thread.classList.toggle('is-hidden', show);
}

function renderSuggestions() {
  el.suggestions.innerHTML = '';
  for (const s of SUGGESTIONS[state.lang] || SUGGESTIONS.en) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'suggestion';
    btn.innerHTML = '<span class="s-title"></span><span class="s-sub"></span>';
    btn.querySelector('.s-title').textContent = s.title;
    btn.querySelector('.s-sub').textContent = s.sub;
    btn.addEventListener('click', () => {
      el.input.value = s.prompt;
      autosize();
      sendMessage(s.prompt);
    });
    el.suggestions.appendChild(btn);
  }
}

/* ------------------------------------------------------------ pdf cards */
/**
 * A generated document arrives as a line of the reply:
 *   [[pdf:<id>|<url-encoded title>|<bytes>]]
 * It is taken out of the text before markdown runs, then drawn as a real card
 * with a download button, so the file is one tap away in the chat.
 */
const PDF_MARKER = /\[\[pdf:([A-Za-z0-9_]+)\|([^\]|]*)\|(\d+)\]\]/g;
const IMG_MARKER = /\[\[img:([A-Za-z0-9_]+)\|(\d+)\]\]/g;

/** Generated images arrive as [[img:<id>|<bytes>]] and become inline pictures. */
function splitImageMarkers(text) {
  const found = [];
  const body = String(text || '')
    .replace(IMG_MARKER, (_m, id, bytes) => {
      found.push({ id, bytes: Number(bytes) || 0 });
      return '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd();
  return { body, found };
}

function imageCardEl({ id, bytes }) {
  const wrap = document.createElement('div');
  wrap.className = 'img-card';

  const img = document.createElement('img');
  img.src = `/api/image/${encodeURIComponent(id)}`;
  img.alt = t(state.lang, 'chat.imageAlt');
  img.loading = 'lazy';
  img.className = 'img-card-media';

  const bar = document.createElement('div');
  bar.className = 'img-card-bar';
  const label = document.createElement('span');
  label.className = 'img-card-sub';
  label.textContent = bytes ? formatBytes(bytes) : '';
  const link = document.createElement('a');
  link.className = 'img-card-btn';
  link.href = `/api/image/${encodeURIComponent(id)}`;
  link.setAttribute('download', `zaya-image-${id}.jpg`);
  link.textContent = t(state.lang, 'chat.imageDownload');
  bar.append(label, link);

  // Shown with every generated image: the description leaves for the free
  // external image provider, so the user is told in plain words.
  const note = document.createElement('p');
  note.className = 'img-card-note';
  note.textContent = t(state.lang, 'chat.imageProviderNote');

  wrap.append(img, bar, note);
  return wrap;
}

function splitPdfMarkers(text) {
  const found = [];
  const body = String(text || '')
    .replace(PDF_MARKER, (_m, id, title, bytes) => {
      found.push({ id, title: decodeURIComponent(title || ''), bytes: Number(bytes) || 0 });
      return '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd();
  return { body, found };
}

function formatBytes(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function pdfCardEl({ id, title, bytes }) {
  const card = document.createElement('div');
  card.className = 'pdf-card';

  const icon = document.createElement('span');
  icon.className = 'pdf-card-icon';
  icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2h8l4 4v16H6z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M14 2v5h5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 13h6M9 17h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';

  const meta = document.createElement('span');
  meta.className = 'pdf-card-meta';
  const name = document.createElement('strong');
  name.textContent = title || t(state.lang, 'chat.pdfCard');
  const sub = document.createElement('span');
  sub.className = 'pdf-card-sub';
  sub.textContent = `PDF${bytes ? ` · ${formatBytes(bytes)}` : ''}`;
  meta.append(name, sub);

  const link = document.createElement('a');
  link.className = 'pdf-card-btn';
  link.href = `/api/pdf/${encodeURIComponent(id)}`;
  link.setAttribute('download', '');
  link.textContent = t(state.lang, 'chat.pdfDownload');

  card.append(icon, meta, link);
  return card;
}

function paintAssistant(wrap, text, { streaming = false } = {}) {
  const bubble = wrap.querySelector('.bubble');
  if (!bubble) return;
  if (!text && streaming) {
    bubble.innerHTML = '<span class="typing"><i></i><i></i><i></i></span>';
    return;
  }
  const { body: withoutPdf, found } = splitPdfMarkers(text);
  const { body, found: images } = splitImageMarkers(withoutPdf);
  bubble.innerHTML = renderMarkdown(body);
  decorate(bubble, { copyLabel: t(state.lang, 'chat.copy'), copiedLabel: t(state.lang, 'chat.copied') });
  if (images.length) {
    const wrap = document.createElement('div');
    wrap.className = 'img-cards';
    for (const item of images) wrap.appendChild(imageCardEl(item));
    bubble.appendChild(wrap);
  }
  if (found.length) {
    const cards = document.createElement('div');
    cards.className = 'pdf-cards';
    for (const item of found) cards.appendChild(pdfCardEl(item));
    bubble.appendChild(cards);
  }
  if (streaming) {
    const caret = document.createElement('span');
    caret.className = 'caret';
    bubble.appendChild(caret);
  }
}

function addNotice(wrap, text, cls = '') {
  const p = document.createElement('div');
  p.className = `notice ${cls}`;
  p.textContent = text;
  wrap.querySelector('.msg-body').appendChild(p);
}

function messageEl(msg, { isLast = false } = {}) {
  const wrap = document.createElement('div');
  if (msg.role === 'user') {
    wrap.className = 'msg msg-user';
    wrap.innerHTML = '<div class="avatar"></div><div class="bubble"></div>';
    wrap.querySelector('.avatar').textContent = initialOf(state.user?.name);
    wrap.querySelector('.bubble').textContent = msg.content;
    wrap.dataset.role = 'user';
    return wrap;
  }

  wrap.className = 'msg msg-assistant';
  wrap.dataset.id = msg.id || '';
  wrap.dataset.role = 'assistant';
  wrap.innerHTML = `
    <div class="msg-avatar"><img src="/assets/logo-mark.svg" alt="ZAYA"></div>
    <div class="msg-body">
      <div class="bubble prose"></div>
      <div class="msg-actions"></div>
    </div>`;
  paintAssistant(wrap, msg.content, { streaming: msg.status === 'streaming' });

  if (msg.status === 'stopped') addNotice(wrap, t(state.lang, 'chat.stoppedNote'), 'notice-stopped');
  if (msg.status === 'error') addNotice(wrap, t(state.lang, 'chat.errorNote'), '');

  renderActions(wrap, msg, isLast);
  return wrap;
}

/* ---------------------------------------------------------------- voice */
/**
 * Voice input: record with MediaRecorder, let the server transcribe (Gemini),
 * and put the words in the composer so the user can check them before sending.
 * Voice output: a "listen" button on every reply, played from the server's
 * audio, with the device voice as a fallback.
 */
let recorder = null;
let recordChunks = [];
let recording = false;

function stopRecording() {
  if (recorder && recorder.state !== 'inactive') recorder.stop();
}

async function toggleRecording() {
  const btn = $('#mic-btn');
  if (!btn) return;

  if (recording) {
    stopRecording();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    toast(t(state.lang, 'chat.micUnsupported'), 'err');
    return;
  }

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    toast(t(state.lang, 'chat.micDenied'), 'err');
    return;
  }

  const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
    ? 'audio/webm;codecs=opus'
    : MediaRecorder.isTypeSupported('audio/mp4')
      ? 'audio/mp4'
      : '';
  recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  recordChunks = [];
  recorder.addEventListener('dataavailable', (e) => {
    if (e.data && e.data.size) recordChunks.push(e.data);
  });

  recorder.addEventListener('stop', async () => {
    recording = false;
    btn.classList.remove('is-recording');
    stream.getTracks().forEach((tr) => tr.stop());

    const blob = new Blob(recordChunks, { type: recorder.mimeType || 'audio/webm' });
    recordChunks = [];
    if (blob.size < 1200) return; // a tap, not speech

    btn.classList.add('is-busy');
    try {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      const out = await api.transcribe(data, blob.type || 'audio/webm');
      const text = String(out?.text || '').trim();
      if (!text) {
        toast(t(state.lang, 'chat.micEmpty'), 'err');
      } else {
        el.input.value = text;
        autosize();
        el.input.focus();
      }
    } catch {
      toast(t(state.lang, 'chat.micFailed'), 'err');
    } finally {
      btn.classList.remove('is-busy');
    }
  });

  recorder.start();
  recording = true;
  btn.classList.add('is-recording');
}

/* ------------------------------------------------- image privacy notice */
/**
 * The image provider is external, so the user is told BEFORE the request leaves:
 * the note appears as soon as the typed message looks like an image request and
 * disappears when it does not.
 */
const IMAGE_INTENT_RE = /(صورة|صوره|رسمة|رسمه|لوحة|بوستر|ايقونة|أيقونة|خلفية|image|picture|pic|photo|illustration|drawing|poster|logo|icon|wallpaper)/i;

function syncImageNotice() {
  const notice = $('#img-notice');
  if (!notice) return;
  const text = String(el.input?.value || '');
  const looksLikeImage = IMAGE_INTENT_RE.test(text) && text.trim().length > 3;
  notice.classList.toggle('is-hidden', !looksLikeImage);
}

function wireVoice() {
  const btn = $('#mic-btn');
  if (btn) {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      if (state.streaming) return;
      toggleRecording();
    });
  }
}

/**
 * A voice that runs on this device for this language, or null.
 * `localService` is the browser's own flag for "synthesised locally"; anything
 * else may be a cloud voice, which we refuse to use for privacy.
 */
async function localVoiceFor(lang) {
  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return null;
  const pick = () => {
    const voices = speechSynthesis.getVoices() || [];
    const local = voices.filter((v) => v.localService === true);
    return local.find((v) => String(v.lang || '').toLowerCase().startsWith(lang)) || null;
  };
  const first = pick();
  if (first) return first;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      speechSynthesis.onvoiceschanged = null;
      resolve(value);
    };
    speechSynthesis.onvoiceschanged = () => finish(pick());
    setTimeout(() => finish(pick()), 1200);
  });
}

/** Read a reply out loud: server audio first, device voice as the fallback. */
async function speakText(text) {
  const clean = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_#`>]/g, '')
    .replace(/\[\[pdf:[^\]]*\]\]/g, ' ')
    .replace(/\[\[img:[^\]]*\]\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 900);
  if (!clean) return;

  // 1) Gemini speech through our own server. If it is unavailable the reply is
  //    never handed to another provider - it is read by the device itself.
  try {
    const blob = await api.speak(clean);
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.addEventListener('ended', () => URL.revokeObjectURL(url), { once: true });
    await audio.play();
    return;
  } catch {
    /* fall through to the device voice */
  }

  // 2) The device's own voice - only when it is a local (on-device) voice for
  //    this language. A network voice would send the text away silently, so in
  //    that case we say audio is unavailable instead.
  const lang = /[\u0600-\u06FF]/.test(clean) ? 'ar' : 'en';
  const voice = await localVoiceFor(lang);
  if (voice) {
    const utter = new SpeechSynthesisUtterance(clean.slice(0, 600));
    utter.lang = voice.lang || (lang === 'ar' ? 'ar-EG' : 'en-US');
    utter.voice = voice;
    speechSynthesis.cancel();
    speechSynthesis.speak(utter);
    return;
  }
  // 3) Nothing available: say so instead of silently doing nothing.
  toast(t(state.lang, 'chat.speakUnavailable'), 'err');
}

function renderActions(wrap, msg, isLast) {
  const bar = wrap.querySelector('.msg-actions');
  bar.innerHTML = '';
  if (msg.status === 'streaming') return;

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.dataset.act = 'copy';
  copyBtn.innerHTML = '<svg><use href="#i-copy"/></svg><span></span>';
  copyBtn.querySelector('span').textContent = t(state.lang, 'chat.copy');
  copyBtn.addEventListener('click', async () => {
    const ok = await copyText(msg.content || '');
    toast(ok ? t(state.lang, 'chat.copied') : t(state.lang, 'common.error'), ok ? 'ok' : 'err');
  });
  bar.appendChild(copyBtn);

  const speakBtn = document.createElement('button');
  speakBtn.type = 'button';
  speakBtn.dataset.act = 'speak';
  speakBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg><span></span>';
  speakBtn.querySelector('span').textContent = t(state.lang, 'chat.listen');
  speakBtn.addEventListener('click', () => speakText(msg.content || ''));
  bar.appendChild(speakBtn);

  if (isLast) {
    const reBtn = document.createElement('button');
    reBtn.type = 'button';
    reBtn.dataset.act = 'regen';
    reBtn.innerHTML = '<svg><use href="#i-refresh"/></svg><span></span>';
    reBtn.querySelector('span').textContent = t(state.lang, 'chat.regenerate');
    reBtn.addEventListener('click', () => {
      if (!state.streaming) regenerate();
    });
    bar.appendChild(reBtn);
  }

  if (msg.createdAt) {
    const time = document.createElement('span');
    time.className = 'msg-time';
    time.textContent = fmtTime(msg.createdAt);
    bar.appendChild(time);
  }
}

function renderThread() {
  el.thread.innerHTML = '';
  showEmpty(state.messages.length === 0);
  state.messages.forEach((msg, i) => {
    el.thread.appendChild(messageEl(msg, { isLast: i === state.messages.length - 1 }));
  });
  scrollToBottom(true);
}

function scrollToBottom(force = false) {
  const nearBottom = el.scroll.scrollHeight - el.scroll.scrollTop - el.scroll.clientHeight < 160;
  if (force || nearBottom) el.scroll.scrollTop = el.scroll.scrollHeight;
}

/* ------------------------------------------------------------- streaming */
function updateStreamingUI() {
  el.stop.classList.toggle('is-hidden', !state.streaming);
  el.send.classList.toggle('is-hidden', state.streaming);
  el.send.disabled = state.streaming;
}

function createStreamingAssistant() {
  showEmpty(false);
  const wrap = document.createElement('div');
  wrap.className = 'msg msg-assistant';
  wrap.innerHTML = `
    <div class="msg-avatar"><img src="/assets/logo-mark.svg" alt="ZAYA"></div>
    <div class="msg-body">
      <div class="bubble prose"></div>
      <div class="msg-actions"></div>
    </div>`;
  paintAssistant(wrap, '', { streaming: true });
  el.thread.appendChild(wrap);
  scrollToBottom(true);
  return wrap;
}

const ERROR_TEXT = {
  NO_KEY: 'err.NO_KEY',
  RATE_LIMIT: 'err.RATE_LIMIT',
  QUOTA: 'err.QUOTA',
  QUOTA_DAY: 'err.QUOTA_DAY',
  AUTH: 'err.AUTH',
  TIMEOUT: 'err.TIMEOUT',
  NETWORK: 'err.NETWORK',
  PROVIDER: 'err.PROVIDER',
  SERVER: 'err.SERVER',
  daily_limit: 'err.daily_limit',
  conversation_full: 'err.conversation_full',
  conversation_limit: 'err.conversation_limit',
  IMAGE_PROVIDER: 'err.imageFailed',
  IMAGE_BUSY: 'err.imageBusy',
  IMAGE_BAD: 'err.imageFailed',
  IMAGE_TOO_LARGE: 'err.imageFailed',
  PDF_TOO_LARGE: 'err.pdfTooLarge',
};

/** Formats the Cairo clock time a quota window reopens. */
function cairoTime(iso) {
  try {
    return new Intl.DateTimeFormat(state.lang === 'ar' ? 'ar-EG' : 'en-GB', {
      timeZone: 'Africa/Cairo',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '10:00';
  }
}

/* ------------------------------------------------------------ usage meter */
/* The number comes from the server (/api/usage) and is only rendered here; the
   limit itself is enforced in the chat route, never in the browser. */
async function loadUsage() {
  if (!state.user) return;
  try {
    state.usage = await api.usage();
    renderUsage();
  } catch {
    /* the meter is a nicety: never break the chat over it */
  }
}

function renderUsage() {
  const daily = state.usage?.daily;
  const line = $('#usage-line');
  const text = $('#usage-text');
  if (!daily || !line || !text) return;

  line.hidden = false;
  const percent = Number(daily.percent) || 0;
  line.classList.toggle('is-warn', percent >= 80 && daily.remaining > 0);
  line.classList.toggle('is-full', daily.remaining === 0);

  if (daily.remaining === 0) {
    const when = daily.resetsAt
      ? t(state.lang, 'usage.resetAt').replace('{time}', cairoTime(daily.resetsAt))
      : '';
    text.textContent = t(state.lang, 'usage.full').replace('{limit}', daily.limit).replace('{reset}', when);
  } else {
    text.textContent = t(state.lang, 'usage.left').replace('{left}', daily.remaining).replace('{limit}', daily.limit);
  }

  // One warning per day when the user crosses 80%.
  const today = new Date().toISOString().slice(0, 10);
  if (percent >= 80 && daily.remaining > 0 && localStorage.getItem('zaya.usage.warned') !== today) {
    localStorage.setItem('zaya.usage.warned', today);
    toast(
      t(state.lang, 'usage.warn80').replace('{percent}', String(percent)).replace('{left}', String(daily.remaining)),
      'err'
    );
  }
}

/**
 * One place that turns a server error code into a sentence a person can act on.
 * Provider text never reaches this function, so nothing technical leaks through.
 */
function errorMessage(code, meta = {}) {
  const lang = state.lang;
  if (code === 'QUOTA_DAY') {
    return t(lang, 'err.QUOTA_DAY').replace('{time}', meta.resetAt ? cairoTime(meta.resetAt) : '10:00');
  }
  if (code === 'daily_limit') {
    const daily = state.usage?.daily;
    const when =
      daily?.resetsAt && meta.usage === undefined
        ? t(lang, 'usage.resetAt').replace('{time}', cairoTime(daily.resetsAt))
        : '';
    return t(lang, 'err.daily_limit')
      .replace('{limit}', String(daily?.limit ?? ''))
      .replace('{reset}', when ? ` ${when}` : '');
  }
  if (code === 'rate_limited') {
    const minutes = Math.max(1, Math.ceil((Number(meta.retryAfter) || 60) / 60));
    return t(lang, 'err.rate_limited').replace('{mins}', String(minutes));
  }
  return t(lang, ERROR_TEXT[code] || 'err.PROVIDER');
}

async function sendMessage(rawText) {
  const text = String(rawText || '').trim();
  const file = pendingFile;
  if ((!text && !file) || state.streaming) return;
  if (!el.privacy.classList.contains('is-hidden')) ackPrivacy();

  el.input.value = '';
  autosize();
  showEmpty(false);

  const shown = file ? `${text}\n\n[مرفق: ${file.name}]`.trim() : text;
  const userMsg = { role: 'user', content: shown, createdAt: new Date().toISOString() };
  state.messages.push(userMsg);
  el.thread.appendChild(messageEl(userMsg));
  setPendingFile(null);

  await runStream({ text, regenerate: false, fileId: file?.id || null });
}

async function regenerate() {
  if (state.streaming || !state.activeId) return;
  const lastAssistant = [...state.messages].reverse().find((m) => m.role === 'assistant');
  if (!lastAssistant) return;

  // Drop the last assistant turn from the view; the server deletes it too.
  const nodes = $$('.msg-assistant', el.thread);
  const lastNode = nodes[nodes.length - 1];
  if (lastNode) lastNode.remove();
  state.messages = state.messages.filter((m) => m !== lastAssistant);

  await runStream({ text: null, regenerate: true });
}

async function runStream({ text = null, regenerate: flag = false, fileId = null }) {
  state.streaming = true;
  updateStreamingUI();
  const controller = new AbortController();
  state.controller = controller;

  const assistantWrap = createStreamingAssistant();
  let acc = '';
  let finished = false;
  let frame = null;

  const paint = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      paintAssistant(assistantWrap, acc, { streaming: true });
      scrollToBottom();
    });
  };

  const finish = (status, code, meta = {}) => {
    if (finished) return;
    finished = true;
    if (frame) cancelAnimationFrame(frame);
    paintAssistant(assistantWrap, acc, { streaming: false });

    const message = {
      id: assistantWrap.dataset.id || `local_${Date.now()}`,
      role: 'assistant',
      content: acc,
      status,
      createdAt: new Date().toISOString(),
    };
    state.messages.push(message);
    renderActions(assistantWrap, message, true);

    if (status === 'stopped') addNotice(assistantWrap, t(state.lang, 'chat.stoppedNote'), 'notice-stopped');
    if (status === 'error') {
      addNotice(assistantWrap, errorMessage(code, meta), '');
    }
    scrollToBottom();
  };

  try {
    await api.chatStream({
      conversationId: state.activeId,
      content: text,
      regenerate: flag,
      fileId,
      signal: controller.signal,
      onEvent: (ev) => {
        if (ev.type === 'start') {
          if (!state.activeId) state.activeId = ev.conversation.id;
          assistantWrap.dataset.id = ev.message?.id || '';
          setTitle(ev.conversation.title);
          if (ev.provider) setProvider(ev.provider);
          renderConversations();
        } else if (ev.type === 'delta') {
          acc += ev.text;
          paint();
        } else if (ev.type === 'done') {
          finish('complete');
          loadUsage();
        } else if (ev.type === 'error') {
          finish('error', ev.code, { resetAt: ev.resetAt, retryAfter: Math.ceil((ev.retryAfterMs || 0) / 1000) });
        }
      },
    });
    if (!finished) finish(acc ? 'complete' : 'error');
  } catch (err) {
    if (err?.usage) {
      state.usage = err.usage;
      renderUsage();
    }
    if (err?.name === 'AbortError') finish('stopped');
    else finish('error', err?.code || 'PROVIDER', { retryAfter: err?.retryAfter, usage: err?.usage });
  } finally {
    state.streaming = false;
    state.controller = null;
    updateStreamingUI();
    await loadConversations();
    el.input.focus();
  }
}

function stopStreaming() {
  if (state.controller) state.controller.abort();
}

/* --------------------------------------------------------------- composer */
/**
 * The PDF chip fills the input with the phrasing the server recognises, so the
 * user only adds a topic. It never sends anything by itself.
 */
/* ------------------------------------------------------- attachments */
/**
 * One file can ride along with the next message. It is uploaded first (so the
 * server can check type and size), then its id is sent with the message.
 */
let pendingFile = null;

function setPendingFile(file) {
  pendingFile = file;
  const chip = $('#attach-chip');
  const name = $('#attach-name');
  if (!chip || !name) return;
  if (file) {
    name.textContent = `${file.name} · ${formatBytes(file.sizeBytes)}`;
    chip.classList.remove('is-hidden');
  } else {
    chip.classList.add('is-hidden');
    name.textContent = '';
  }
}

function wireAttach() {
  const btn = $('#attach-btn');
  const input = $('#attach-input');
  const remove = $('#attach-remove');
  if (!btn || !input) return;

  btn.addEventListener('click', () => {
    if (state.streaming) return;
    input.click();
  });

  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      addNotice(el.thread, t(state.lang, 'chat.fileTooBig'), '');
      return;
    }
    btn.classList.add('is-busy');
    try {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const row = await api.upload({ name: file.name, mime: file.type || 'application/octet-stream', data });
      setPendingFile({ id: row.id, name: row.name, kind: row.kind, sizeBytes: row.sizeBytes });
    } catch (err) {
      addNotice(el.thread, err?.message || t(state.lang, 'chat.fileFailed'), '');
    } finally {
      btn.classList.remove('is-busy');
    }
  });

  remove?.addEventListener('click', () => setPendingFile(null));
}

function wirePdfChip() {
  const chip = $('#pdf-chip');
  if (!chip) return;
  chip.addEventListener('click', () => {
    if (state.streaming) return;
    const prefill = t(state.lang, 'chat.pdfPrefill');
    const current = el.input.value.trim();
    el.input.value = current ? `${prefill}${current}` : prefill;
    el.input.focus();
    autosize();
    el.input.setSelectionRange(el.input.value.length, el.input.value.length);
  });
}

function autosize() {
  syncImageNotice();
  el.input.style.height = 'auto';
  el.input.style.height = `${Math.min(el.input.scrollHeight, 190)}px`;
}

/* --------------------------------------------------------------- settings */
function fillSettings() {
  if (!state.user) return;
  $('#set-name').value = state.user.name || '';
  $('#set-email').value = state.user.email || '';
  $('#set-prompt').value = state.user.systemPrompt || '';
  syncSeg('lang', state.lang);
  syncSeg('theme', state.theme);

  const p = state.provider || {};
  $('#fact-provider').textContent = p.name || '—';
  $('#fact-model').textContent = p.model || '—';
  $('#fact-mode').textContent = p.demo ? t(state.lang, 'settings.modeDemo') : t(state.lang, 'settings.modeLive');
  el.installBtn.hidden = !state.deferredInstall;
}

function openSettings() {
  if (!state.user) return;
  state.settingsSnapshot = { lang: state.lang, theme: state.theme };
  fillSettings();
  el.modal.classList.remove('is-hidden');
  $('#set-name').focus();
}

function closeSettings({ revert = true } = {}) {
  el.modal.classList.add('is-hidden');
  if (revert && state.settingsSnapshot) {
    if (state.settingsSnapshot.theme !== state.theme) setTheme(state.settingsSnapshot.theme);
    if (state.settingsSnapshot.lang !== state.lang) setLang(state.settingsSnapshot.lang);
  }
  state.settingsSnapshot = null;
}

function setLoading(btn, on) {
  if (!btn) return;
  btn.classList.toggle('is-loading', !!on);
  btn.disabled = !!on;
  if (on) btn.setAttribute('aria-busy', 'true');
  else btn.removeAttribute('aria-busy');
}

async function saveSettings() {
  if (!state.user) return;
  const btn = $('#save-settings');
  setLoading(btn, true);
  $('#save-state').textContent = t(state.lang, 'settings.saving');
  try {
    const payload = {
      name: $('#set-name').value.trim() || state.user.name,
      lang: state.lang,
      theme: state.theme,
      systemPrompt: $('#set-prompt').value,
    };
    const { user } = await api.updateSettings(payload);
    state.user = user;
    loadUsage();
    el.userName.textContent = user.name;
    el.userAvatar.textContent = initialOf(user.name);
    $('#save-state').textContent = t(state.lang, 'settings.saved');
    setTimeout(() => ($('#save-state').textContent = ''), 1800);
    toast(t(state.lang, 'settings.saved'), 'ok');
    await loadConversations();
  } catch {
    toast(t(state.lang, 'common.error'), 'err');
  } finally {
    setLoading(btn, false);
  }
}

async function logout() {
  const ok = await dialog({
    title: t(state.lang, 'settings.logoutTitle'),
    body: t(state.lang, 'settings.logoutBody'),
    confirmText: t(state.lang, 'settings.logout'),
    cancelText: t(state.lang, 'conv.cancel'),
  });
  if (!ok) return;
  try {
    await api.logout();
  } catch {}
  el.modal.classList.add('is-hidden');
  newChat();
  showAuth();
}

/**
 * Export: a plain download of the user's own data. The file is built by the
 * server and handed over with a download header, so nothing is rendered here.
 */
function exportConversations(format) {
  const which = state.activeId ? 'conversation' : 'all';
  const url = state.activeId
    ? `/api/conversations/${encodeURIComponent(state.activeId)}/export?format=${encodeURIComponent(format)}`
    : `/api/export?format=${encodeURIComponent(format)}`;
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', '');
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  toast(t(state.lang, which === 'conversation' ? 'settings.exportStarted' : 'settings.exportStarted'), 'ok');
}

async function deleteAccount() {
  const ok = await dialog({
    title: t(state.lang, 'settings.deleteTitle'),
    body: t(state.lang, 'settings.deleteBody'),
    confirmText: t(state.lang, 'settings.deleteConfirm'),
    cancelText: t(state.lang, 'conv.cancel'),
    danger: true,
    input: {
      label: t(state.lang, 'settings.email'),
      placeholder: state.user?.email || '',
      expect: state.user?.email || '',
      mismatch: t(state.lang, 'auth.errFields'),
    },
  });
  if (!ok) return;
  try {
    await api.deleteAccount(ok);
    el.modal.classList.add('is-hidden');
    newChat();
    showAuth();
    toast(t(state.lang, 'conv.deleted'), 'ok');
  } catch {
    toast(t(state.lang, 'common.error'), 'err');
  }
}

/* -------------------------------------------------------------------- pwa */
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        // A new deploy must not keep running old code in an open tab: when the
        // fresh worker activates, reload once (never on the first install, and
        // never twice in a session).
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state !== 'activated') return;
            if (!navigator.serviceWorker.controller) return;
            if (sessionStorage.getItem('zaya.sw.reloaded') === '1') return;
            sessionStorage.setItem('zaya.sw.reloaded', '1');
            window.location.reload();
          });
        });
        // Look for a new version whenever the tab comes back into focus.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
      })
      .catch(() => {});
  });
}

function wirePwa() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstall = e;
    if (!el.installBtn.hidden) return;
    el.installBtn.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    state.deferredInstall = null;
    el.installBtn.hidden = true;
    toast(t(state.lang, 'pwa.installed'), 'ok');
  });
  el.installBtn.addEventListener('click', async () => {
    if (!state.deferredInstall) {
      toast(t(state.lang, 'pwa.installHint'));
      return;
    }
    state.deferredInstall.prompt();
    await state.deferredInstall.userChoice.catch(() => null);
    state.deferredInstall = null;
    el.installBtn.hidden = true;
  });
}

/* ---------------------------------------------------------------- sidebar */
function openSidebar() {
  el.sidebar.classList.add('is-open');
  el.scrim.classList.add('is-open');
  document.body.classList.add('drawer-open');
}
function closeSidebar() {
  el.sidebar.classList.remove('is-open');
  el.scrim.classList.remove('is-open');
  document.body.classList.remove('drawer-open');
}

/**
 * Mobile keyboard: the visual viewport is the only honest height when the
 * on-screen keyboard is open. Keeping the app pinned to it stops the composer
 * from sliding under the keyboard (iOS Safari) and stops the page from
 * scrolling behind it.
 */
function wireViewportHeight() {
  const root = document.documentElement;
  const apply = () => {
    const vv = window.visualViewport;
    const height = vv ? Math.round(vv.height) : window.innerHeight;
    root.style.setProperty('--app-h', `${height}px`);
    const keyboard = vv ? window.innerHeight - vv.height > 120 : false;
    document.body.classList.toggle('kb-open', keyboard);
  };
  apply();
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', apply);
    window.visualViewport.addEventListener('scroll', apply);
  }
  window.addEventListener('resize', apply);
  window.addEventListener('orientationchange', () => setTimeout(apply, 250));
}

/* ----------------------------------------------------------------- events */
function wireEvents() {
  $$('[data-auth-tab]').forEach((b) => b.addEventListener('click', () => setAuthMode(b.dataset.authTab)));
  el.authForm.addEventListener('submit', submitAuth);
  $('#set-pw-save')?.addEventListener('click', savePassword);
  el.verifyForm?.addEventListener('submit', submitVerify);
  el.verifyResend?.addEventListener('click', resendVerify);
  el.verifyChange?.addEventListener('click', () => {
    el.verifyForm.classList.add('is-hidden');
    el.changeForm.classList.remove('is-hidden');
    el.changeError.textContent = '';
    el.changeForm.querySelector('[name="newEmail"]')?.focus();
  });
  el.verifyBack?.addEventListener('click', hideVerify);
  el.changeForm?.addEventListener('submit', submitChangeEmail);

  el.composer.addEventListener('submit', (e) => {
    e.preventDefault();
    sendMessage(el.input.value);
  });
  el.stop.addEventListener('click', stopStreaming);

  el.input.addEventListener('input', autosize);
  el.input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendMessage(el.input.value);
    }
  });

  el.convList.addEventListener('click', (e) => {
    const item = e.target.closest('.conv-item');
    if (!item) return;
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'rename') return renameConversation(item.dataset.id, item.querySelector('.conv-name').textContent);
    if (act === 'delete') return removeConversation(item.dataset.id);
    return openConversation(item.dataset.id);
  });
  el.convList.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const item = e.target.closest('.conv-item');
    if (!item) return;
    e.preventDefault();
    openConversation(item.dataset.id);
  });

  el.title.addEventListener('click', startTitleEdit);
  el.title.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.target.blur();
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.target.textContent = state.conversations.find((c) => c.id === state.activeId)?.title || t(state.lang, 'chat.newTitle');
      e.target.blur();
    }
  });
  el.title.addEventListener('blur', commitTitle);

  el.modal.addEventListener('click', (e) => {
    if (e.target === el.modal) closeSettings();
  });

  // drawer: outside tap and Esc close it
  el.scrim.addEventListener('click', closeSidebar);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (el.sidebar.classList.contains('is-open')) {
      e.preventDefault();
      closeSidebar();
    }
  });
  wireViewportHeight();
  $$('[data-set-lang]').forEach((b) =>
    b.addEventListener('click', () => {
      setLang(b.dataset.setLang);
    })
  );
  $$('[data-set-theme]').forEach((b) =>
    b.addEventListener('click', () => {
      setTheme(b.dataset.setTheme);
    })
  );

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el.modal.classList.contains('is-hidden')) closeSettings();
  });

  document.body.addEventListener('click', (e) => {
    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;
    const map = {
      'new-chat': newChat,
      'home': newChat,
      'open-settings': openSettings,
      'close-settings': () => closeSettings(),
      'save-settings': saveSettings,
      'toggle-theme': () => {
        setTheme(state.theme === 'dark' ? 'light' : 'dark');
        if (state.user) api.updateSettings({ theme: state.theme }).catch(() => {});
      },
      'toggle-lang': () => {
        setLang(state.lang === 'ar' ? 'en' : 'ar');
        if (state.user) api.updateSettings({ lang: state.lang }).catch(() => {});
        toast(t(state.lang, 'toast.langChanged'));
      },
      'open-sidebar': openSidebar,
      'close-sidebar': closeSidebar,
      'ack-privacy': ackPrivacy,
      'logout': logout,
      'delete-account': deleteAccount,
      'export-all': (btn) => exportConversations(btn?.dataset?.format || 'md'),
      'install': () => el.installBtn.click(),
    };
    if (map[action]) {
      e.preventDefault();
      map[action]();
    }
  });

  window.addEventListener('online', () => toast(t(state.lang, 'common.online'), 'ok'));
  window.addEventListener('offline', () => toast(t(state.lang, 'common.offline'), 'err'));
}

function startTitleEdit() {
  if (!state.activeId || el.title.contentEditable === 'true') return;
  el.title.contentEditable = 'true';
  el.title.focus();
  const range = document.createRange();
  range.selectNodeContents(el.title);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

async function commitTitle() {
  if (el.title.contentEditable !== 'true') return;
  el.title.contentEditable = 'false';
  const value = el.title.textContent.trim();
  const current = state.conversations.find((c) => c.id === state.activeId);
  if (!state.activeId || !value || value === current?.title) {
    setTitle(current?.title || null);
    return;
  }
  try {
    const { conversation } = await api.renameConversation(state.activeId, value);
    setTitle(conversation.title);
    await loadConversations();
    toast(t(state.lang, 'conv.renamed'), 'ok');
  } catch {
    setTitle(current?.title || null);
    toast(t(state.lang, 'common.error'), 'err');
  }
}

/* ------------------------------------------------------------------ wake */
/**
 * Render's free instance sleeps when idle, so the first visit can wait for a
 * cold start. The shell paints from the service worker cache instantly; this
 * keeps a visible "waking up" state, pings a database-free endpoint, and gives
 * up with a retry button instead of a blank page.
 */
async function wake() {
  const node = document.getElementById('wake');
  if (!node) return true;
  const fill = document.getElementById('wake-fill');
  const sub = document.getElementById('wake-sub');
  const retry = document.getElementById('wake-retry');
  const started = Date.now();
  let percent = 8;

  const tick = setInterval(() => {
    percent = Math.min(92, percent + (percent < 45 ? 7 : percent < 70 ? 3 : 1));
    if (fill) fill.style.width = `${percent}%`;
    const waited = Math.round((Date.now() - started) / 1000);
    if (sub && waited > 18) sub.textContent = t(state.lang, 'wake.slow');
  }, 600);

  const ping = async () => {
    try {
      const res = await fetch('/api/ping', { cache: 'no-store' });
      return res.ok;
    } catch {
      return false;
    }
  };

  const deadline = Date.now() + 90_000;
  let awake = false;
  while (Date.now() < deadline) {
    if (await ping()) {
      awake = true;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }

  clearInterval(tick);

  if (!awake) {
    if (sub) sub.textContent = t(state.lang, 'wake.failed');
    if (retry) {
      retry.classList.remove('is-hidden');
      retry.addEventListener('click', () => location.reload());
    }
    return false;
  }

  if (fill) fill.style.width = '100%';
  node.classList.add('is-done');
  setTimeout(() => node.remove(), 300);
  return true;
}

/* ------------------------------------------------------------------ boot */
async function boot() {
  setTheme(state.theme, { persist: false });
  setLang(state.lang, { persist: false });
  setAuthMode('login');
  wireEvents();
  wirePdfChip();
  wireAttach();
  wireVoice();
  wirePwa();
  registerSW();
  updateStreamingUI();

  // Wait for the server before touching any API that needs the database.
  if (!(await wake())) return;

  const loginError = new URLSearchParams(location.search).get('login_error');
  if (loginError) {
    showOauthError(loginError);
    history.replaceState(null, '', location.pathname);
  }

  try {
    const google = await api.googleStatus();
    applyGoogleOnly(!!google?.enabled);
  } catch {}

  try {
    const cfg = await api.config();
    if (cfg?.provider) setProvider(cfg.provider);
  } catch {}

  try {
    const { user } = await api.me();
    await enterApp(user);
  } catch {
    showAuth();
  }
}

boot();
