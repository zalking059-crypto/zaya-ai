# ---------- index.html: usage line under the composer
p = 'public/index.html'
s = open(p).read()
anchor = '      <form class="composer" id="composer">'
line = '''      <div class="usage-line" id="usage-line" hidden>
        <span class="usage-dot" aria-hidden="true"></span>
        <span id="usage-text"></span>
      </div>
'''
assert anchor in s
s = s.replace(anchor, line + anchor, 1)
open(p, 'w').write(s)
print('index.html usage line added')

# ---------- CSS
p = 'public/css/design-v2.css'
s = open(p).read()
s += """

/* ------------------------------------------------------------ usage meter */
.usage-line {
  display: flex; align-items: center; gap: 7px;
  max-width: 860px; margin: 0 auto 8px;
  padding: 0 4px;
  font-size: 12px; color: var(--text-3);
  transition: color 0.2s;
}
.usage-line[hidden] { display: none; }
.usage-dot {
  width: 6px; height: 6px; border-radius: 50%;
  background: var(--accent); flex: none;
}
.usage-line.is-warn { color: var(--warn, #f5c26b); }
.usage-line.is-warn .usage-dot { background: var(--warn, #f5c26b); }
.usage-line.is-full { color: var(--danger); }
.usage-line.is-full .usage-dot { background: var(--danger); }
@media (max-width: 560px) {
  .usage-line { font-size: 11.5px; margin-bottom: 6px; }
}
"""
open(p, 'w').write(s)
print('css usage meter added')
