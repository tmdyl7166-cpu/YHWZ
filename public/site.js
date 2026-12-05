(function () {
  'use strict';

  // header shadow
  var header = document.getElementById('siteHeader');
  if (header) {
    var onScroll = function () {
      header.classList.toggle('is-scrolled', window.scrollY > 8);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  // mobile nav
  var toggle = document.getElementById('navToggle');
  var nav = document.getElementById('siteNav');
  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      nav.classList.toggle('is-open');
    });
    nav.addEventListener('click', function (e) {
      if (e.target.classList.contains('nav-link')) nav.classList.remove('is-open');
    });
  }

  // scroll reveal
  var items = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && items.length) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add('is-in');
          io.unobserve(en.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px' });
    items.forEach(function (el) { io.observe(el); });
  } else {
    items.forEach(function (el) { el.classList.add('is-in'); });
  }

  // hero banner slider
  document.querySelectorAll('.banner-block').forEach(function (block) {
    var slides = block.querySelectorAll('.slide');
    var dots = block.querySelectorAll('.dot');
    if (slides.length < 2) return;
    var idx = 0;
    var timer = null;
    function show(i) {
      idx = (i + slides.length) % slides.length;
      slides.forEach(function (s, k) { s.classList.toggle('is-active', k === idx); });
      dots.forEach(function (d, k) { d.classList.toggle('is-active', k === idx); });
    }
    dots.forEach(function (d) {
      d.addEventListener('click', function () {
        show(Number(d.getAttribute('data-goto')));
        restart();
      });
    });
    function restart() {
      clearInterval(timer);
      timer = setInterval(function () { show(idx + 1); }, 6000);
    }
    restart();
  });

  // small carousel block
  document.querySelectorAll('.carousel').forEach(function (car) {
    var slides = car.querySelectorAll('.carousel-slide');
    var dots = car.querySelectorAll('.carousel-dots button');
    if (slides.length < 2) return;
    var idx = 0;
    var interval = (Number(car.getAttribute('data-interval')) || 5) * 1000;
    function show(i) {
      idx = (i + slides.length) % slides.length;
      slides.forEach(function (s, k) { s.classList.toggle('is-active', k === idx); });
      dots.forEach(function (d, k) { d.classList.toggle('is-active', k === idx); });
    }
    dots.forEach(function (d) {
      d.addEventListener('click', function (e) {
        e.preventDefault();
        show(Number(d.getAttribute('data-cgoto')));
      });
    });
    setInterval(function () { show(idx + 1); }, interval);
  });

  // video player
  document.querySelectorAll('.video-card').forEach(function (card) {
    var btn = card.querySelector('.video-play');
    var poster = card.querySelector('.video-poster');
    var video = card.querySelector('.video-el');
    if (!video) return;
    var src = card.getAttribute('data-video');
    function play() {
      if (!video.src) video.src = src;
      card.classList.add('is-playing');
      video.controls = true;
      var p = video.play();
      if (p && p.catch) p.catch(function () { /* autoplay blocked, controls remain */ });
    }
    if (btn) btn.addEventListener('click', play);
    if (poster) poster.addEventListener('click', play);
    if (card.getAttribute('data-autoplay') === '1' && 'IntersectionObserver' in window) {
      var vo = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) {
            if (!video.src) video.src = src;
            video.controls = true;
            card.classList.add('is-playing');
            var p = video.play();
            if (p && p.catch) p.catch(function () {});
            vo.disconnect();
          }
        });
      }, { threshold: 0.5 });
      vo.observe(card);
    }
  });

  // lead forms
  document.querySelectorAll('.lead-form').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var msg = form.querySelector('[data-role="msg"]');
      var btn = form.querySelector('button[type="submit"]');
      var data = {};
      new FormData(form).forEach(function (v, k) { data[k] = v; });
      if (msg) { msg.textContent = 'Sending…'; msg.className = 'form-msg'; }
      if (btn) btn.disabled = true;
      fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          formId: Number(form.getAttribute('data-form-id')),
          data: data,
          analytics: window.SiteAnalytics ? window.SiteAnalytics.identity() : null
        })
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          if (!res.ok || !res.j.ok) throw new Error(res.j.error || 'Could not send');
          if (msg) { msg.textContent = res.j.message || 'Sent. We will get back to you soon.'; msg.className = 'form-msg is-ok'; }
          form.reset();
        })
        .catch(function (err) {
          if (msg) { msg.textContent = err.message || 'Network error. Please try again.'; msg.className = 'form-msg is-err'; }
        })
        .finally(function () { if (btn) btn.disabled = false; });
    });
  });

  // modal
  document.querySelectorAll('[data-modal]').forEach(function (modal) {
    var delay = Number(modal.getAttribute('data-delay')) || 0;
    var key = 'yl_modal_' + (modal.querySelector('h3') ? modal.querySelector('h3').textContent : 'x');
    var closed = false;
    try { closed = sessionStorage.getItem(key) === '1'; } catch (err) {}
    function open() { if (!closed) modal.hidden = false; }
    setTimeout(open, delay || 1200);
    modal.querySelectorAll('[data-close]').forEach(function (el) {
      el.addEventListener('click', function () {
        modal.hidden = true;
        closed = true;
        try { sessionStorage.setItem(key, '1'); } catch (err) {}
      });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !modal.hidden) {
        modal.hidden = true;
        closed = true;
        try { sessionStorage.setItem(key, '1'); } catch (err) {}
      }
    });
  });
// 私密联系弹窗：由页脚链接触发，不自动弹出
  var contactModal = document.getElementById('contactModal');
  if (contactModal) {
    var closeContact = function () {
      contactModal.hidden = true;
      document.body.classList.remove('modal-open');
    };
    Array.prototype.forEach.call(document.querySelectorAll('[data-contact-open]'), function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        contactModal.hidden = false;
        document.body.classList.add('modal-open');
      });
    });
    Array.prototype.forEach.call(contactModal.querySelectorAll('[data-close]'), function (el) {
      el.addEventListener('click', closeContact);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !contactModal.hidden) closeContact();
    });
  }
})();