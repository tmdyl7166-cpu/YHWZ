(function () {
  'use strict';

  var ticker = document.getElementById('happyNewsTicker');
  var message = ticker && ticker.querySelector('[data-happy-news]');
  if (!ticker || !message) return;

  var previous = '';
  function poll() {
    fetch('/api/public/happy-news', { cache: 'no-store', credentials: 'same-origin' })
      .then(function (response) {
        return response.json().then(function (data) {
          if (!response.ok || data.ok === false) throw new Error(data.error || 'Unable to load club news');
          return data;
        });
      })
      .then(function (data) {
        var items = Array.isArray(data.items) ? data.items.filter(function (item) { return typeof item === 'string' && item; }) : [];
        if (!items.length) {
          ticker.hidden = true;
          return;
        }
        var choices = items.filter(function (item) { return item !== previous; });
        var selected = (choices.length ? choices : items)[Math.floor(Math.random() * (choices.length || items.length))];
        previous = selected;
        message.textContent = selected;
        ticker.hidden = false;
      })
      .catch(function (error) {
        ticker.hidden = true;
        console.error('[happy-news] Failed to refresh public news', error);
      })
      .finally(function () {
        window.setTimeout(poll, 20000 + Math.floor(Math.random() * 10001));
      });
  }

  poll();
})();
