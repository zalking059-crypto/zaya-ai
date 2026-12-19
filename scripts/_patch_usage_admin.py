# ---------------- admin.html: usage tab + panel
p = 'public/admin.html'
s = open(p).read()
s = s.replace('''  <button class="adm-tab" data-tab="visits" data-i18n="adm.visits">الزيارات</button>''',
'''  <button class="adm-tab" data-tab="visits" data-i18n="adm.visits">الزيارات</button>
  <button class="adm-tab" data-tab="usage" data-i18n="adm.usageTab">الاستخدام</button>''', 1)

panel = '''  <!-- USAGE (developer panel) -->
  <section class="adm-panel is-hidden" data-panel="usage">
    <div class="cards" id="usage-cards"></div>
    <div class="adm-grid">
      <div class="adm-card">
        <h3 data-i18n="adm.usageCodes">أخطاء حسب الكود</h3>
        <div id="usage-codes" class="bars"></div>
      </div>
      <div class="adm-card">
        <h3 data-i18n="adm.usageModels">طلبات حسب الموديل</h3>
        <div id="usage-models" class="bars"></div>
      </div>
    </div>
    <div class="adm-card">
      <h3 data-i18n="adm.usageLimits">الحدود المطبقة (من السيرفر)</h3>
      <div class="table-wrap"><table id="usage-limits"></table></div>
    </div>
  </section>

'''
s = s.replace('  <!-- SETTINGS -->', panel + '  <!-- SETTINGS -->', 1)
open(p, 'w').write(s)
print('admin.html usage panel:', 'data-panel="usage"' in s)

# ---------------- admin.js
p = 'public/js/admin.js'
s = open(p).read()

# Arabic keys
s = s.replace("""    'adm.refreshed': 'اتحدّث',""",
"""    'adm.refreshed': 'اتحدّث',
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
    'adm.requestsPerMinute': 'طلبات في الدقيقة',""", 1)

# English keys
s = s.replace("""    'adm.refreshed': 'Refreshed',""",
"""    'adm.refreshed': 'Refreshed',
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
    'adm.requestsPerMinute': 'Requests per minute',""", 1)

# state
s = s.replace("""  visitKind: '',""", """  visitKind: '',
  usage: null,""", 1)

# render + load
anchor = "function renderAll() {"
block = '''/* ------------------------------------------------------------------ usage */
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

'''
s = s.replace(anchor, block + anchor, 1)

# renderAll + tab click
s = s.replace("""  if (state.tab === 'settings') fillSettings();""",
"""  if (state.tab === 'usage') loadUsagePanel();
  if (state.tab === 'settings') fillSettings();""", 1)
open(p, 'w').write(s)
print('admin.js usage panel wired')
