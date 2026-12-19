# ---------- api client: usage endpoint + usage on error bodies
p = 'public/js/api.js'
s = open(p).read()
s = s.replace("  me: () => request('/api/auth/me'),",
              "  me: () => request('/api/auth/me'),\n  usage: () => request('/api/usage'),", 1)
old = """      const err = new Error(message);
      err.status = res.status;
      err.code = code;
      throw err;"""
new = """      const err = new Error(message);
      err.status = res.status;
      err.code = code;
      if (body && body.usage) err.usage = body.usage;
      throw err;"""
assert old in s
s = s.replace(old, new, 1)
s = s.replace("""      let message = `HTTP ${res.status}`;
      let code = null;
      try {
        const j = await res.json();
        message = j.message || j.error || message;
        code = j.error;
      } catch {}""",
"""      let message = `HTTP ${res.status}`;
      let code = null;
      let body = null;
      try {
        body = await res.json();
        message = body.message || body.error || message;
        code = body.error;
      } catch {}""", 1)
open(p, 'w').write(s)
print('api client patched')

# ---------- i18n strings
p = 'public/js/i18n.js'
s = open(p).read()
s = s.replace("""    'err.QUOTA_DAY': 'الخدمة وصلت حد الاستخدام المجاني النهاردة. هترجع تشتغل بعد الساعة {time} بتوقيت القاهرة.',""",
"""    'err.QUOTA_DAY': 'حصة الموقع المشتركة من مزوّد الذكاء الاصطناعي خلصت النهاردة (دي حصة الموقع كلها مش حسابك). الخدمة بترجع تشتغل بعد الساعة {time} بتوقيت القاهرة.',""", 1)
s = s.replace("""    'err.daily_limit': 'وصلت الحد الأقصى للرسائل في اليوم. جرّب تاني بعد شوية أو بكرة.',""",
"""    'err.daily_limit': 'وصلت حد الرسائل اليومي ({limit} رسالة كل 24 ساعة).{reset}',""", 1)
s = s.replace("""    'err.QUOTA_DAY': 'The free usage limit for today is reached. It comes back after {time} Cairo time.',""",
"""    'err.QUOTA_DAY': "The site's shared AI quota is used up for today (that is the whole site's quota, not your account). It comes back after {time} Cairo time.", """, 1)
s = s.replace("""    'err.daily_limit': 'You reached the daily message limit. Try again later or tomorrow.',""",
"""    'err.daily_limit': 'You reached your daily limit ({limit} messages per 24 hours).{reset}',""", 1)

# usage strings (Arabic)
s = s.replace("""    'chat.disclaimer':""",
"""    'usage.left': 'باقي {left} رسالة من {limit} في آخر ٢٤ ساعة',
    'usage.warn80': 'استهلكت {percent}% من حد الرسائل اليومي — باقي {left} رسالة بس.',
    'usage.full': 'خلصت رسايلك اليومية ({limit} في ٢٤ ساعة). بترجع {reset}.',
    'usage.resetAt': 'الساعة {time}',
    'chat.disclaimer':""", 1)
# usage strings (English)
s = s.replace("""    'chat.disclaimer':""",
"""    'usage.left': '{left} of {limit} messages left in the last 24 hours',
    'usage.warn80': 'You used {percent}% of your daily messages - only {left} left.',
    'usage.full': 'Your daily messages are used up ({limit} per 24 hours). They come back {reset}.',
    'usage.resetAt': 'at {time}',
    'chat.disclaimer':""", 1)
open(p, 'w').write(s)
print('i18n patched:', s.count("'usage.left'"))
