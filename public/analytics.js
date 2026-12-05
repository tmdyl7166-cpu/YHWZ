(function () {
  'use strict';
  if (location.pathname === '/admin' || location.pathname.indexOf('/admin/') === 0) return;

  function storedId(key, sessionScoped) {
    try {
      var storage = sessionScoped ? window.sessionStorage : window.localStorage;
      var value = storage.getItem(key);
      if (!/^[a-f0-9-]{36}$/i.test(value || '')) {
        value = window.crypto && typeof window.crypto.randomUUID === 'function'
          ? window.crypto.randomUUID()
          : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
            var r = Math.random() * 16 | 0;
            return (c === 'x' ? r : (r & 3 | 8)).toString(16);
          });
        storage.setItem(key, value);
      }
      return value;
    } catch (error) {
      return '';
    }
  }

  var visitorId = storedId('yl_analytics_visitor', false);
  var sessionId = storedId('yl_analytics_session', true);
  if (!visitorId || !sessionId) return;

  function track(type, label, outcome) {
    var payload = {
      visitorId: visitorId,
      sessionId: sessionId,
      type: type,
      path: location.pathname,
      label: String(label || '').slice(0, 120),
      outcome: outcome || ''
    };
    fetch('/api/analytics/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      credentials: 'same-origin',
      keepalive: true,
      body: JSON.stringify(payload)
    }).catch(function () {
      // Analytics is best-effort and must not interrupt site interactions.
    });
  }

  window.SiteAnalytics = {
    track: track,
    identity: function () {
      return { visitorId: visitorId, sessionId: sessionId, path: location.pathname };
    }
  };
  track('page_view');

  document.addEventListener('click', function (event) {
    var target = event.target && event.target.closest
      ? event.target.closest('a,button,[role="button"]')
      : null;
    if (!target || target.disabled || target.type === 'submit') return;
    var label = target.getAttribute('data-analytics-label') ||
      target.getAttribute('aria-label') ||
      target.textContent.replace(/\s+/g, ' ').trim();
    if (label) track('click', label);
  });

  window.setInterval(function () {
    if (document.visibilityState === 'visible') track('heartbeat');
  }, 20000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') track('heartbeat');
  });
})();
