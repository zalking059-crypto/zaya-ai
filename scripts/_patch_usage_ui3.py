p = 'public/js/app.js'
s = open(p).read()

# ---------- 1. usage meter helpers, placed before errorMessage
anchor = """ * One place that turns a server error code into a sentence a person can act on."""
block = """/* ------------------------------------------------------------ usage meter */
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

"""
assert anchor in s
s = s.replace(anchor, block + anchor, 1)

# ---------- 2. daily_limit gets the limit and the reset time
old = """  if (code === 'rate_limited') {"""
new = """  if (code === 'daily_limit') {
    const daily = state.usage?.daily;
    const when =
      daily?.resetsAt && meta.usage === undefined
        ? t(lang, 'usage.resetAt').replace('{time}', cairoTime(daily.resetsAt))
        : '';
    return t(lang, 'err.daily_limit')
      .replace('{limit}', String(daily?.limit ?? ''))
      .replace('{reset}', when ? ` ${when}` : '');
  }
  if (code === 'rate_limited') {"""
assert old in s
s = s.replace(old, new, 1)

# ---------- 3. refresh the meter after a finished exchange and on failure
old = """        } else if (ev.type === 'done') {
          finish('complete');"""
new = """        } else if (ev.type === 'done') {
          finish('complete');
          loadUsage();"""
assert old in s
s = s.replace(old, new, 1)

old = """  } catch (err) {
    if (err?.name === 'AbortError') finish('stopped');
    else finish('error', err?.code || 'PROVIDER', { retryAfter: err?.retryAfter });"""
new = """  } catch (err) {
    if (err?.usage) {
      state.usage = err.usage;
      renderUsage();
    }
    if (err?.name === 'AbortError') finish('stopped');
    else finish('error', err?.code || 'PROVIDER', { retryAfter: err?.retryAfter, usage: err?.usage });"""
assert old in s
s = s.replace(old, new, 1)

# ---------- 4. load it whenever a user becomes known
s = s.replace("""  state.user = user;""", """  state.user = user;
  loadUsage();""", 1)
s = s.replace("""    state.user = user;""", """    state.user = user;
    loadUsage();""", 1)

# ---------- 5. hide the meter on sign-out
s = s.replace("""  state.user = null;""", """  state.user = null;
  state.usage = null;
  const usageLine = $('#usage-line');
  if (usageLine) usageLine.hidden = true;""", 1)

open(p, 'w').write(s)
print('app.js usage meter wired')
