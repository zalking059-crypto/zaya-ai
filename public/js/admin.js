/** ZAYA AI admin panel. Talks only to /api/admin/* (server-enforced). */

const STR = {
  ar: {
    'adm.back': 'الموقع',
    'adm.stats': 'الإحصائيات',
    'adm.users': 'المستخدمون',
    'adm.convs': 'المحادثات',
    'adm.settings': 'إعدادات الموقع',
    'adm.models': 'توزيع الموديلات',
    'adm.daily': 'رسائل المستخدمين (١٤ يوم)',
    'adm.logins': 'دخول الأدمن',
    'adm.searchUsers': 'ابحث بالإيميل أو الاسم',
    'adm.searchConvs': 'ابحث بالعنوان أو إيميل المستخدم',
    'adm.siteName': 'اسم الموقع',
    'adm.defaultModel': 'الموديل الافتراضي',
    'adm.defaultModelHint': 'اسم الموديل على المزوّد. سيبها فاضية لاستخدام الافتراضي من السيرفر.',
    'adm.defaultPrompt': 'الـsystem prompt الافتراضي',
    'adm.defaultPromptHint': 'بيتطبق على المستخدمين اللي ماعندهمش prompt خاص.',
    'adm.registration': 'التسجيل الجديد مفتوح',
    'adm.save': 'حفظ',
    'adm.saved': 'اتحفظ',
    'adm.usersTotal': 'المستخدمون',
    'adm.convsTotal': 'المحادثات',
    'adm.msgsTotal': 'الرسائل',
    'adm.signupsToday': 'تسجيلات اليوم',
    'adm.signupsWeek': 'تسجيلات الأسبوع',
    'adm.msgsToday': 'رسائل اليوم',
    'adm.activeWeek': 'نشطون (٧ أيام)',
    'adm.email': 'الإيميل',
    'adm.name': 'الاسم',
    'adm.joined': 'تاريخ التسجيل',
    'adm.convsCount': 'محادثات',
    'adm.msgsCount': 'رسائل',
    'adm.status': 'الحالة',
    'adm.actions': 'إجراءات',
    'adm.active': 'نشط',
    'adm.disabled': 'معطّل',
    'adm.disable': 'تعطيل',
    'adm.setPassword': 'كلمة مرور جديدة',
    'adm.setPasswordTitle': 'اكتب كلمة المرور الجديدة للحساب:',
    'adm.passwordSaved': 'اتغيرت كلمة المرور، وأي جلسة قديمة اتقفلت.',
    'adm.enable': 'تفعيل',
    'adm.delete': 'حذف',
    'adm.deleteTitle': 'حذف المستخدم؟',
    'adm.deleteBody': 'كل محادثاته ورسايله هتتحذف نهائيًا.',
    'adm.confirm': 'تأكيد',
    'adm.cancel': 'إلغاء',
    'adm.title': 'العنوان',
    'adm.owner': 'المستخدم',
    'adm.messages': 'الرسائل',
    'adm.updated': 'آخر تحديث',
    'adm.empty': 'مفيش نتائج',
    'adm.open': 'عرض',
    'adm.readonly': 'قراءة فقط',
    'adm.savedUser': 'اتحفظ',
    'adm.deleted': 'اتحذف',
    'adm.deletedBadge': 'محذوفة',
    'adm.deletedAt': 'تاريخ الحذف',
    'adm.deletedConvs': 'محادثات محذوفة',
    'adm.visits': 'الزيارات',
    'adm.byHour': 'الزيارات بالساعة (النهاردة)',
    'adm.searchVisits': 'ابحث بالـIP أو المسار أو الإيميل',
    'adm.from': 'من',
    'adm.to': 'إلى',
    'adm.refresh': 'تحديث',
    'adm.visitsToday': 'زيارات النهاردة',
    'adm.visitorsToday': 'زوار فريدين النهاردة',
    'adm.visitsWeek': 'زيارات الأسبوع',
    'adm.visitorsWeek': 'زوار فريدين الأسبوع',
    'adm.visitsTotal': 'إجمالي الزيارات',
    'adm.signedInToday': 'زيارات من مسجلين (النهاردة)',
    'adm.time': 'الوقت',
    'adm.page': 'الصفحة',
    'adm.device': 'الجهاز',
    'adm.browser': 'المتصفح',
    'adm.os': 'النظام',
    'adm.country': 'الدولة',
    'adm.visitor': 'الزائر',
    'adm.guest': 'زائر',
    'adm.hour': 'الساعة',
    'adm.refreshed': 'اتحدّث',
    'adm.usageTab': 'الاستخدام',
    'adm.usageCodes': 'أخطاء حسب الكود',
    'adm.usageModels': 'طلبات حسب الموديل',
    'adm.usageLimits': 'الحدود المطبقة (من السيرفر)',
    'adm.usageRequests': 'طلبات ناجحة',
    'adm.usageErrors': 'أخطاء',
    'adm.usageUsers': 'مستخدمون نشطون',
    'adm.usageLimitHits': 'مرات الوصول للحد',
    'adm.usageWindow': 'آخر {h} ساعة',
    'adm.limitName': 'الحد',
    'adm.limitValue': 'القيمة',
    'adm.dailyMessages': 'رسائل المستخدم في اليوم (نافذة 24 ساعة)',
    'adm.messagesPerConversation': 'رسائل المحادثة الواحدة',
    'adm.conversationsPerUser': 'محادثات المستخدم',
    'adm.inputChars': 'حروف الرسالة',
    'adm.requestsPerMinute': 'طلبات في الدقيقة',
    'adm.kind': 'النوع',
    'adm.kindAll': 'الكل',
    'adm.kindLogin': 'تسجيل دخول',
    'adm.kindSignup': 'حساب جديد',
    'adm.kindPage': 'زيارة',
    'adm.loginsToday': 'تسجيل دخول النهاردة',
    'adm.signupsToday': 'حسابات جديدة النهاردة',
    'adm.loginsTotal': 'إجمالي تسجيل الدخول',
    'adm.loginsWeek': 'تسجيل دخول الأسبوع',
    'adm.error': 'حصل خطأ',
    'adm.noAccess': 'الصفحة غير موجودة',
    'adm.lang': 'EN',
  },
  en: {
    'adm.back': 'Site',
    'adm.stats': 'Stats',
    'adm.users': 'Users',
    'adm.convs': 'Conversations',
    'adm.settings': 'Site settings',
    'adm.models': 'Model usage',
    'adm.daily': 'User messages (14 days)',
    'adm.logins': 'Admin sign-ins',
    'adm.searchUsers': 'Search by email or name',
    'adm.searchConvs': 'Search by title or user email',
    'adm.siteName': 'Site name',
    'adm.defaultModel': 'Default model',
    'adm.defaultModelHint': 'Provider model id. Leave empty to use the server default.',
    'adm.defaultPrompt': 'Default system prompt',
    'adm.defaultPromptHint': 'Applies to users who have no prompt of their own.',
    'adm.registration': 'New signups are open',
    'adm.save': 'Save',
    'adm.saved': 'Saved',
    'adm.usersTotal': 'Users',
    'adm.convsTotal': 'Conversations',
    'adm.msgsTotal': 'Messages',
    'adm.signupsToday': 'Signups today',
    'adm.signupsWeek': 'Signups this week',
    'adm.msgsToday': 'Messages today',
    'adm.activeWeek': 'Active (7 days)',
    'adm.email': 'Email',
    'adm.name': 'Name',
    'adm.joined': 'Joined',
    'adm.convsCount': 'Chats',
    'adm.msgsCount': 'Messages',
    'adm.status': 'Status',
    'adm.actions': 'Actions',
    'adm.active': 'Active',
    'adm.disabled': 'Disabled',
    'adm.disable': 'Disable',
    'adm.setPassword': 'New password',
    'adm.setPasswordTitle': 'Enter the new password for this account:',
    'adm.passwordSaved': 'Password changed and old sessions signed out.',
    'adm.enable': 'Enable',
    'adm.delete': 'Delete',
    'adm.deleteTitle': 'Delete user?',
    'adm.deleteBody': 'All their conversations and messages are removed permanently.',
    'adm.confirm': 'Confirm',
    'adm.cancel': 'Cancel',
    'adm.title': 'Title',
    'adm.owner': 'User',
    'adm.messages': 'Messages',
    'adm.updated': 'Updated',
    'adm.empty': 'No results',
    'adm.open': 'Open',
    'adm.readonly': 'Read only',
    'adm.savedUser': 'Saved',
    'adm.deleted': 'Deleted',
    'adm.deletedBadge': 'Deleted',
    'adm.deletedAt': 'Deleted at',
    'adm.deletedConvs': 'Deleted chats',
    'adm.visits': 'Visits',
    'adm.byHour': 'Visits by hour (today)',
    'adm.searchVisits': 'Search by IP, path or email',
    'adm.from': 'From',
    'adm.to': 'To',
    'adm.refresh': 'Refresh',
    'adm.visitsToday': 'Visits today',
    'adm.visitorsToday': 'Unique visitors today',
    'adm.visitsWeek': 'Visits this week',
    'adm.visitorsWeek': 'Unique visitors this week',
    'adm.visitsTotal': 'Total visits',
    'adm.signedInToday': 'Signed-in visits (today)',
    'adm.time': 'Time',
    'adm.page': 'Page',
    'adm.device': 'Device',
    'adm.browser': 'Browser',
    'adm.os': 'OS',
    'adm.country': 'Country',
    'adm.visitor': 'Visitor',
    'adm.guest': 'Guest',
    'adm.hour': 'Hour',
    'adm.refreshed': 'Refreshed',
    'adm.usageTab': 'Usage',
    'adm.usageCodes': 'Errors by code',
    'adm.usageModels': 'Requests by model',
    'adm.usageLimits': 'Enforced limits (from the server)',
    'adm.usageRequests': 'Successful requests',
    'adm.usageErrors': 'Errors',
    'adm.usageUsers': 'Active users',
    'adm.usageLimitHits': 'Limit hits',
    'adm.usageWindow': 'last {h} hours',
    'adm.limitName': 'Limit',
    'adm.limitValue': 'Value',
    'adm.dailyMessages': 'User messages per day (24h window)',
    'adm.messagesPerConversation': 'Messages per conversation',
    'adm.conversationsPerUser': 'Conversations per user',
    'adm.inputChars': 'Characters per message',
    'adm.requestsPerMinute': 'Requests per minute',
    'adm.kind': 'Type',
    'adm.kindAll': 'All',
    'adm.kindLogin': 'Sign-in',
    'adm.kindSignup': 'New account',
    'adm.kindPage': 'Page view',
    'adm.loginsToday': 'Sign-ins today',
    'adm.signupsToday': 'New accounts today',
    'adm.loginsTotal': 'Total sign-ins',
    'adm.loginsWeek': 'Sign-ins this week',
    'adm.error': 'Something went wrong',
    'adm.noAccess': 'Not found',
    'adm.lang': 'ع',
  },
};

const state = {
  lang: localStorage.getItem('zaya.lang') || 'ar',
  theme: localStorage.getItem('zaya.theme') || 'dark',
  tab: 'stats',
  users: [],
  convs: [],
  visits: [],
  visitStats: null,
  visitKind: '',
  usage: null,
  visitsLoaded: false,
  settings: {},
};

const $ = (s) => document.querySelector(s);
const t = (k) => STR[state.lang]?.[k] ?? STR.en[k] ?? k;

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const fmtDate = (iso) => {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat(state.lang === 'ar' ? 'ar-EG' : 'en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
};

async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

function toast(msg, ok = true) {
  const node = document.createElement('div');
  node.className = `toast ${ok ? 'ok' : 'err'}`;
  node.textContent = msg;
  $('#adm-toasts').appendChild(node);
  setTimeout(() => node.remove(), 2400);
}

/* --------------------------------------------------------------- language */
function applyLang() {
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
  localStorage.setItem('zaya.lang', state.lang);
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    el.textContent = t(key);
  });
  document.querySelectorAll('[data-i18n-ph]').forEach((el) => {
    el.setAttribute('placeholder', t(el.getAttribute('data-i18n-ph')));
  });
  $('#adm-lang').textContent = t('adm.lang');
  renderAll();
}

function applyTheme() {
  document.documentElement.dataset.theme = state.theme;
  localStorage.setItem('zaya.theme', state.theme);
}

/* ------------------------------------------------------------------ stats */
function renderStats(data) {
  const s = data.stats;
  const cards = [
    [s.users, t('adm.usersTotal')],
    [s.conversations, t('adm.convsTotal')],
    [s.messages, t('adm.msgsTotal')],
    [s.signupsToday, t('adm.signupsToday')],
    [s.signupsWeek, t('adm.signupsWeek')],
    [s.messagesToday, t('adm.msgsToday')],
    [s.activeUsersWeek, t('adm.activeWeek')],
    [s.deletedConversations ?? 0, t('adm.deletedConvs')],
  ];
  $('#stat-cards').innerHTML = cards
    .map(([n, l]) => `<div class="stat"><span class="n">${esc(n)}</span><span class="l">${esc(l)}</span></div>`)
    .join('');

  const maxModel = Math.max(1, ...s.models.map((m) => m.count));
  $('#model-usage').innerHTML = s.models.length
    ? s.models
        .map(
          (m) => `<div class="bar-row"><span class="bar-name">${esc(m.model)}</span><span>${m.count}</span>
          <span class="bar-track"><span class="bar-fill" style="width:${(m.count / maxModel) * 100}%"></span></span></div>`
        )
        .join('')
    : `<p class="muted">${esc(t('adm.empty'))}</p>`;

  const maxDay = Math.max(1, ...s.daily.map((d) => d.count));
  $('#daily-usage').innerHTML = s.daily.length
    ? s.daily
        .map(
          (d) => `<div class="bar-row"><span class="bar-name">${esc(d.day)}</span><span>${d.count}</span>
          <span class="bar-track"><span class="bar-fill" style="width:${(d.count / maxDay) * 100}%"></span></span></div>`
        )
        .join('')
    : `<p class="muted">${esc(t('adm.empty'))}</p>`;

  $('#login-table').innerHTML = `
    <thead><tr><th>${esc(t('adm.email'))}</th><th>IP</th><th>${esc(t('adm.joined'))}</th></tr></thead>
    <tbody>${
      (data.logins || [])
        .map((l) => `<tr><td class="email">${esc(l.email)}</td><td class="email">${esc(l.ip || '—')}</td><td>${esc(fmtDate(l.at))}</td></tr>`)
        .join('') || `<tr><td colspan="3" class="muted">${esc(t('adm.empty'))}</td></tr>`
    }</tbody>`;
}

/* ------------------------------------------------------------------ users */
function renderUsers() {
  $('#user-count').textContent = String(state.users.length);
  $('#user-table').innerHTML = `
    <thead><tr>
      <th>${esc(t('adm.email'))}</th><th>${esc(t('adm.name'))}</th><th>${esc(t('adm.joined'))}</th>
      <th>${esc(t('adm.convsCount'))}</th><th>${esc(t('adm.msgsCount'))}</th>
      <th>${esc(t('adm.status'))}</th><th>${esc(t('adm.actions'))}</th>
    </tr></thead>
    <tbody>${
      state.users
        .map(
          (u) => `<tr data-id="${esc(u.id)}">
        <td class="email">${esc(u.email)}${u.isAdmin ? ' <span class="tag on">admin</span>' : ''}</td>
        <td>${esc(u.name)}</td>
        <td>${esc(fmtDate(u.createdAt))}</td>
        <td>${u.conversations}</td>
        <td>${u.messages}</td>
        <td><span class="tag ${u.disabled ? 'off' : 'on'}">${esc(u.disabled ? t('adm.disabled') : t('adm.active'))}</span></td>
        <td><div class="row-actions">
          ${
            u.isAdmin
              ? ''
              : `<button class="mini" data-act="toggle" data-id="${esc(u.id)}" data-disabled="${u.disabled ? '1' : '0'}">
                   ${esc(u.disabled ? t('adm.enable') : t('adm.disable'))}
                 </button>
                 <button class="mini" data-act="password" data-id="${esc(u.id)}" data-email="${esc(u.email)}">
                   ${esc(t('adm.setPassword'))}
                 </button>
                 <button class="mini danger" data-act="delete" data-id="${esc(u.id)}" data-email="${esc(u.email)}">
                   ${esc(t('adm.delete'))}
                 </button>`
          }
        </div></td>
      </tr>`
        )
        .join('') || `<tr><td colspan="7" class="muted">${esc(t('adm.empty'))}</td></tr>`
    }</tbody>`;
}

/* ----------------------------------------------------------- conversations */
function renderConvs() {
  $('#conv-count').textContent = String(state.convs.length);
  $('#conv-table').innerHTML = `
    <thead><tr>
      <th>${esc(t('adm.title'))}</th><th>${esc(t('adm.owner'))}</th>
      <th>${esc(t('adm.messages'))}</th><th>${esc(t('adm.updated'))}</th>
      <th>${esc(t('adm.deletedAt'))}</th><th></th>
    </tr></thead>
    <tbody>${
      state.convs
        .map(
          (c) => `<tr class="${c.deletedAt ? 'is-deleted' : ''}">
        <td>${esc(c.title)}${
            c.deletedAt ? ` <span class="tag off">${esc(t('adm.deletedBadge'))}</span>` : ''
          }</td>
        <td class="email">${esc(c.email)}</td>
        <td>${c.messages}</td>
        <td>${esc(fmtDate(c.updatedAt))}</td>
        <td>${c.deletedAt ? esc(fmtDate(c.deletedAt)) : '—'}</td>
        <td><button class="mini" data-conv="${esc(c.id)}">${esc(t('adm.open'))}</button></td>
      </tr>`
        )
        .join('') || `<tr><td colspan="6" class="muted">${esc(t('adm.empty'))}</td></tr>`
    }</tbody>`;
}

async function openConversation(id) {
  try {
    const data = await api(`/api/admin/conversations/${id}`);
    $('#conv-view').classList.remove('is-hidden');
    $('#conv-view-title').textContent = data.conversation.title;
    $('#conv-view-owner').textContent =
      `${data.owner?.email || ''} · ${t('adm.readonly')}` +
      (data.conversation.deletedAt ? ` · ${t('adm.deletedBadge')} ${fmtDate(data.conversation.deletedAt)}` : '');
    // No whitespace inside .read-msg: it renders with white-space: pre-wrap, so
    // template indentation would show up as leading blank lines.
    $('#conv-view-thread').innerHTML = data.messages
      .map(
        (m) =>
          `<div class="read-msg ${m.role === 'user' ? 'user' : ''}">` +
          `<span class="meta">${esc(m.role)}${m.model ? ' · ' + esc(m.model) : ''} · ${esc(fmtDate(m.createdAt))}</span>` +
          `<div class="body" dir="auto">${esc(m.content)}</div>` +
          `</div>`
      )
      .join('');
    $('#conv-view').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch {
    toast(t('adm.error'), false);
  }
}

/* ---------------------------------------------------------------- settings */
function fillSettings() {
  const s = state.settings || {};
  $('#set-site-name').value = s.site_name || '';
  $('#set-model').value = s.default_model || '';
  $('#set-prompt').value = s.default_system_prompt || '';
  $('#set-registration').checked = s.registration_open !== 'false';
}

/* ------------------------------------------------------------------ visits */
function renderVisitCards(stats) {
  const cards = [
    [stats.today, t('adm.visitsToday')],
    [stats.todayVisitors, t('adm.visitorsToday')],
    [stats.loginsToday, t('adm.loginsToday')],
    [stats.signupsToday, t('adm.signupsToday')],
    [stats.week, t('adm.visitsWeek')],
    [stats.weekVisitors, t('adm.visitorsWeek')],
    [stats.total, t('adm.visitsTotal')],
    [stats.loginsTotal, t('adm.loginsTotal')],
  ];
  $('#visit-cards').innerHTML = cards
    .map(([n, l]) => `<div class="stat"><span class="n">${esc(n ?? 0)}</span><span class="l">${esc(l)}</span></div>`)
    .join('');

  const hourly = stats.hourly || [];
  const max = Math.max(1, ...hourly);
  $('#visit-hours').innerHTML = hourly
    .map(
      (count, hour) =>
        `<span class="hour" title="${esc(String(hour).padStart(2, '0'))}:00 — ${count}">
           <span class="hour-bar" style="height:${Math.max(2, (count / max) * 100)}%" data-zero="${count ? '0' : '1'}"></span>
           <span class="hour-label">${hour % 3 === 0 ? String(hour).padStart(2, '0') : ''}</span>
         </span>`
    )
    .join('');
}

function kindTag(kind) {
  if (kind === 'login') return `<span class="tag on">${esc(t('adm.kindLogin'))}</span>`;
  if (kind === 'signup') return `<span class="tag on">${esc(t('adm.kindSignup'))}</span>`;
  return `<span class="tag">${esc(t('adm.kindPage'))}</span>`;
}

function renderVisits() {
  const stats = state.visitStats;
  if (stats) renderVisitCards(stats);
  $('#visit-count').textContent = String(state.visits.length);
  $('#visit-table').innerHTML = `
    <thead><tr>
      <th>${esc(t('adm.time'))}</th><th>${esc(t('adm.kind'))}</th><th>${esc(t('adm.page'))}</th>
      <th>${esc(t('adm.device'))}</th><th>${esc(t('adm.browser'))}</th><th>${esc(t('adm.os'))}</th>
      <th>${esc(t('adm.country'))}</th><th>IP</th><th>${esc(t('adm.visitor'))}</th>
    </tr></thead>
    <tbody>${
      state.visits
        .map(
          (v) => `<tr>
        <td class="nowrap">${esc(fmtDate(v.at))}</td>
        <td>${kindTag(v.kind)}</td>
        <td class="email">${esc(v.path)}</td>
        <td>${esc(v.device || '—')}</td>
        <td>${esc(v.browser || '—')}</td>
        <td>${esc(v.os || '—')}</td>
        <td>${esc(v.country || '—')}</td>
        <td class="email">${esc(v.ip || '—')}</td>
        <td class="email">${esc(v.email || t('adm.guest'))}</td>
      </tr>`
        )
        .join('') || `<tr><td colspan="9" class="muted">${esc(t('adm.empty'))}</td></tr>`
    }</tbody>`;
}

async function loadVisits() {
  const params = new URLSearchParams();
  const search = $('#visit-search').value.trim();
  const from = $('#visit-from').value;
  const to = $('#visit-to').value;
  if (search) params.set('search', search);
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  if (state.visitKind) params.set('kind', state.visitKind);
  try {
    const data = await api(`/api/admin/visits${params.toString() ? `?${params}` : ''}`);
    state.visits = data.visits;
    state.visitStats = data.stats;
    state.visitsLoaded = true;
    renderVisits();
  } catch {
    toast(t('adm.error'), false);
  }
}

/* ------------------------------------------------------------------ usage */
function renderUsage() {
  const u = state.usage;
  if (!u) return;
  const cards = [
    [u.usage.requests, t('adm.usageRequests') + ' · ' + t('adm.usageWindow').replace('{h}', u.windowHours)],
    [u.usage.errors, t('adm.usageErrors') + ' · ' + t('adm.usageWindow').replace('{h}', u.windowHours)],
    [u.usage.activeUsers, t('adm.usageUsers')],
    [u.usage.limitHits, t('adm.usageLimitHits')],
  ];
  $('#usage-cards').innerHTML = cards
    .map(([n, l]) => `<div class="stat"><span class="n">${esc(n ?? 0)}</span><span class="l">${esc(l)}</span></div>`)
    .join('');

  const bars = (rows, key) => {
    if (!rows || !rows.length) return `<p class="muted">${esc(t('adm.empty'))}</p>`;
    const max = Math.max(1, ...rows.map((r) => r.count));
    return rows
      .map(
        (r) =>
          `<div class="bar-row"><span class="bar-name">${esc(r[key])}</span><span>${r.count}</span>
           <span class="bar-track"><span class="bar-fill" style="width:${(r.count / max) * 100}%"></span></span></div>`
      )
      .join('');
  };
  $('#usage-codes').innerHTML = bars(u.usage.codes, 'code');
  $('#usage-models').innerHTML = bars(u.usage.models, 'model');

  const limits = [
    [t('adm.dailyMessages'), u.limits.dailyMessages],
    [t('adm.messagesPerConversation'), u.limits.messagesPerConversation],
    [t('adm.conversationsPerUser'), u.limits.conversationsPerUser],
    [t('adm.inputChars'), u.limits.inputChars],
    [t('adm.requestsPerMinute'), u.limits.requestsPerMinute],
  ];
  $('#usage-limits').innerHTML = `
    <thead><tr><th>${esc(t('adm.limitName'))}</th><th>${esc(t('adm.limitValue'))}</th></tr></thead>
    <tbody>${limits
      .map(([name, value]) => `<tr><td>${esc(name)}</td><td class="email">${esc(value)}</td></tr>`)
      .join('')}</tbody>`;
}

async function loadUsagePanel() {
  try {
    const data = await api('/api/admin/usage');
    state.usage = data;
    renderUsage();
  } catch {
    toast(t('adm.error'), false);
  }
}

function renderAll() {
  if (state.tab === 'stats') return;
  if (state.tab === 'users') renderUsers();
  if (state.tab === 'convs') renderConvs();
  if (state.tab === 'visits') {
    if (state.visitsLoaded) renderVisits();
    else loadVisits();
  }
  if (state.tab === 'usage') loadUsagePanel();
  if (state.tab === 'settings') fillSettings();
}

/* ------------------------------------------------------------------ events */
function wire() {
  document.querySelectorAll('.adm-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tab = btn.dataset.tab;
      document.querySelectorAll('.adm-tab').forEach((b) => b.classList.toggle('is-active', b === btn));
      document.querySelectorAll('.adm-panel').forEach((p) => p.classList.toggle('is-hidden', p.dataset.panel !== state.tab));
      renderAll();
    });
  });

  $('#adm-lang').addEventListener('click', () => {
    state.lang = state.lang === 'ar' ? 'en' : 'ar';
    applyLang();
  });
  $('#adm-theme').addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
  });

  let userTimer;
  $('#user-search').addEventListener('input', (e) => {
    clearTimeout(userTimer);
    userTimer = setTimeout(async () => {
      const { users } = await api(`/api/admin/users?search=${encodeURIComponent(e.target.value)}`);
      state.users = users;
      renderUsers();
    }, 250);
  });

  let convTimer;
  $('#conv-search').addEventListener('input', (e) => {
    clearTimeout(convTimer);
    convTimer = setTimeout(async () => {
      const { conversations } = await api(`/api/admin/conversations?search=${encodeURIComponent(e.target.value)}`);
      state.convs = conversations;
      renderConvs();
    }, 250);
  });

  $('#user-table').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const { act, id } = btn.dataset;
    if (act === 'toggle') {
      const disabled = btn.dataset.disabled !== '1';
      try {
        await api(`/api/admin/users/${id}/disable`, { method: 'POST', body: { disabled } });
        const { users } = await api('/api/admin/users');
        state.users = users;
        renderUsers();
        toast(t('adm.savedUser'));
      } catch {
        toast(t('adm.error'), false);
      }
    }
    if (act === 'password') {
      const pwd = prompt(`${t('adm.setPasswordTitle')}\n${btn.dataset.email}`);
      if (!pwd) return;
      try {
        await api(`/api/admin/users/${id}/password`, { method: 'POST', body: { password: pwd } });
        toast(t('adm.passwordSaved'));
      } catch (err) {
        toast(err?.body?.message || t('adm.error'), false);
      }
      return;
    }
    if (act === 'delete') {
      if (!confirm(`${t('adm.deleteTitle')}\n${btn.dataset.email}\n${t('adm.deleteBody')}`)) return;
      try {
        await api(`/api/admin/users/${id}`, { method: 'DELETE' });
        const { users } = await api('/api/admin/users');
        state.users = users;
        renderUsers();
        toast(t('adm.deleted'));
      } catch {
        toast(t('adm.error'), false);
      }
    }
  });

  $('#conv-table').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-conv]');
    if (btn) openConversation(btn.dataset.conv);
  });

  $('#conv-view-close').addEventListener('click', () => $('#conv-view').classList.add('is-hidden'));

  let visitTimer;
  $('#visit-search').addEventListener('input', () => {
    clearTimeout(visitTimer);
    visitTimer = setTimeout(loadVisits, 250);
  });
  $('#visit-kind').addEventListener('change', (e) => {
    state.visitKind = e.target.value;
    loadVisits();
  });
  $('#visit-from').addEventListener('change', loadVisits);
  $('#visit-to').addEventListener('change', loadVisits);
  $('#visit-refresh').addEventListener('click', () => {
    loadVisits();
    toast(t('adm.refreshed'));
  });

  $('#settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const { settings } = await api('/api/admin/settings', {
        method: 'PATCH',
        body: {
          site_name: $('#set-site-name').value.trim(),
          default_model: $('#set-model').value.trim(),
          default_system_prompt: $('#set-prompt').value,
          registration_open: $('#set-registration').checked ? 'true' : 'false',
        },
      });
      state.settings = settings;
      $('#settings-state').textContent = t('adm.saved');
      setTimeout(() => ($('#settings-state').textContent = ''), 1800);
    } catch {
      toast(t('adm.error'), false);
    }
  });
}

/* -------------------------------------------------------------------- boot */
async function boot() {
  applyTheme();
  applyLang();
  wire();
  try {
    const data = await api('/api/admin/overview');
    state.users = data.users;
    state.settings = data.settings;
    renderStats(data);
    renderUsers();
    const { conversations } = await api('/api/admin/conversations');
    state.convs = conversations;
    renderConvs();
    fillSettings();
  } catch {
    document.body.innerHTML = `<div style="padding:60px;text-align:center;font-family:system-ui">${esc(t('adm.noAccess'))}</div>`;
  }
}

boot();
