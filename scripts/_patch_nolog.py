import re

# 1) visits.js: automation can opt out of the log with a header
p = 'server/visits.js'
s = open(p).read()
s = s.replace("""function record(req) {
  const path = shouldRecord(req);
  if (!path) return;""",
"""function record(req) {
  // Our own screenshots and E2E runs send this header so test traffic never
  // shows up as a visitor in the admin panel.
  if (req.headers['x-zaya-nolog']) return;
  const path = shouldRecord(req);
  if (!path) return;""", 1)
open(p, 'w').write(s)
print('visits nolog header:', 'x-zaya-nolog' in s)

# 2) the screenshot/test scripts send it
targets = {
    'scripts/shot-visits.mjs': "const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });",
    'scripts/test-sw-admin.mjs': "const context = await browser.newContext({ viewport: { width: 1440, height: 980 }, deviceScaleFactor: 2 });",
}
for path, anchor in targets.items():
    s = open(path).read()
    if 'x-zaya-nolog' in s:
        print('already patched', path)
        continue
    assert anchor in s, path
    s = s.replace(anchor, anchor + "\n  extraHTTPHeaders: { 'x-zaya-nolog': '1' },", 1)
    # the option must be inside the options object, so move the brace
    s = s.replace(anchor + "\n  extraHTTPHeaders: { 'x-zaya-nolog': '1' },",
                  anchor.replace('deviceScaleFactor: 2 });', "deviceScaleFactor: 2, extraHTTPHeaders: { 'x-zaya-nolog': '1' } });"), 1)
    open(path, 'w').write(s)
    print('patched', path, 'x-zaya-nolog' in s)

# 3) the phase-2 and button-loading shots too
for path in ['scripts/shot-phase2.mjs', 'scripts/shot-button-loading.mjs']:
    s = open(path).read()
    if 'x-zaya-nolog' in s:
        continue
    s = s.replace("deviceScaleFactor: 2 });", "deviceScaleFactor: 2, extraHTTPHeaders: { 'x-zaya-nolog': '1' } });")
    open(path, 'w').write(s)
    print('patched', path, 'x-zaya-nolog' in s)
