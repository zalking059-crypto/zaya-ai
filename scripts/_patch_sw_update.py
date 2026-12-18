p = 'public/js/app.js'
s = open(p).read()
old = """  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}"""
new = """  if (!('serviceWorker' in navigator)) return;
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
}"""
assert old in s
s = s.replace(old, new, 1)
open(p, 'w').write(s)
print('app.js sw auto-update wired')
