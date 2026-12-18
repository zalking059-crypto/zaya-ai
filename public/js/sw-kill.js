/* Service-worker kill switch.
 *
 * An earlier build answered EVERY navigation with the cached app shell, so
 * /admin opened as the chat app and the admin panel (stats, visits) looked
 * missing. Browsers can keep that worker alive for days. This script runs on
 * every page before anything else: if a legacy cache version or an unregistered
 * old worker is still around, it removes both and reloads exactly once.
 *
 * Plain script on purpose (no modules, no inline code - the CSP only allows
 * same-origin files).
 */
(function () {
  if (!('serviceWorker' in navigator) || !window.caches) return;

  var CURRENT = 'zaya-v5';
  var LEGACY = /^zaya-v[0-4]$/;
  var KEY = 'zaya.sw.killed';

  function reloadOnce(reason) {
    if (sessionStorage.getItem(KEY) === '1') return;
    sessionStorage.setItem(KEY, '1');
    console.info('[zaya] cleared stale cache (' + reason + '), reloading once');
    location.reload();
  }

  caches
    .keys()
    .then(function (keys) {
      var legacy = keys.filter(function (k) {
        return LEGACY.test(k);
      });
      var unknown = keys.filter(function (k) {
        return k !== CURRENT && !LEGACY.test(k);
      });
      if (!legacy.length && !unknown.length) return null;
      return navigator.serviceWorker
        .getRegistrations()
        .then(function (regs) {
          return Promise.all(
            regs.map(function (r) {
              return r.unregister();
            })
          );
        })
        .then(function () {
          return Promise.all(
            keys.map(function (k) {
              return caches.delete(k);
            })
          );
        })
        .then(function () {
          reloadOnce(legacy.concat(unknown).join(','));
        });
    })
    .catch(function () {
      /* a broken cache must never break the page */
    });
})();
