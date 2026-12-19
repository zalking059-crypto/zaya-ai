import re

p = 'public/js/i18n.js'
s = open(p).read()
en_usage = """    'usage.left': '{left} of {limit} messages left in the last 24 hours',
    'usage.warn80': 'You used {percent}% of your daily messages - only {left} left.',
    'usage.full': 'Your daily messages are used up ({limit} per 24 hours). They come back {reset}.',
    'usage.resetAt': 'at {time}',
"""
assert en_usage in s, 'english usage block not found'
s = s.replace(en_usage, '', 1)

# find the English dict start, then its first chat.disclaimer line after it
en_start = s.index('  en: {')
m = re.search(r"\n    'chat\.disclaimer':", s[en_start:])
assert m, 'english disclaimer not found'
insert_at = en_start + m.start() + 1
s = s[:insert_at] + en_usage + s[insert_at:]
open(p, 'w').write(s)
print('moved english usage strings into the en block')
