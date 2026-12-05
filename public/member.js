/* 会员前台交互：登录、注册、账号设置、Tab 切换 */
(function () {
  'use strict';

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function post(path, data) {
    var payload = Object.assign({}, data || {});
    if (window.SiteAnalytics) payload.analytics = window.SiteAnalytics.identity();
    return fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      credentials: 'same-origin',
      body: JSON.stringify(payload)
    }).then(function (res) {
      return res.json().catch(function () { return { ok: false, error: 'Unexpected server response' }; })
        .then(function (json) {
          if (!res.ok || json.ok === false) throw new Error(json.error || 'Something went wrong');
          return json;
        });
    });
  }

  function flash(form, msg, isOk) {
    var el = $('[data-msg]', form);
    if (el) { el.textContent = msg; el.style.color = isOk ? '#12a150' : '#d92d20'; }
  }

  function toast(msg) {
    var el = document.createElement('div');
    el.className = 'member-toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { el.remove(); }, 2600);
  }

  /* ---------- 登录 ---------- */
  var loginForm = document.getElementById('memberLoginForm');
  if (loginForm) {
    loginForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = loginForm.querySelector('button[type="submit"]');
      btn.disabled = true;
      flash(loginForm, 'Signing in…', true);
      post('/api/member/login', {
        username: loginForm.username.value.trim(),
        password: loginForm.password.value
      }).then(function () {
        location.href = '/account';
      }).catch(function (err) {
        flash(loginForm, err.message);
        btn.disabled = false;
      });
    });
  }

  /* ---------- 注册 ---------- */
  var regForm = document.getElementById('memberRegisterForm');
  if (regForm) {
    var captchaPrompt = $('[data-captcha-prompt]', regForm);
    var captchaRefresh = $('[data-captcha-refresh]', regForm);
    var captchaToken = regForm.elements.captchaToken;
    var registerButton = regForm.querySelector('button[type="submit"]');

    function loadCaptcha() {
      registerButton.disabled = true;
      captchaRefresh.disabled = true;
      fetch('/api/member/registration-captcha', { credentials: 'same-origin' })
        .then(function (res) {
          return res.json().then(function (json) {
            if (!res.ok || json.ok === false) throw new Error(json.error || 'Unable to load verification challenge');
            return json;
          });
        })
        .then(function (result) {
          captchaToken.value = result.token;
          captchaPrompt.textContent = result.prompt;
          regForm.elements.captchaAnswer.value = '';
          registerButton.disabled = false;
        })
        .catch(function (err) {
          captchaPrompt.textContent = err.message;
        })
        .finally(function () { captchaRefresh.disabled = false; });
    }

    captchaRefresh.addEventListener('click', loadCaptcha);
    loadCaptcha();
    regForm.addEventListener('submit', function (e) {
      e.preventDefault();
      if (regForm.password.value !== regForm.password2.value) {
        flash(regForm, 'The two passwords do not match');
        return;
      }
      registerButton.disabled = true;
      flash(regForm, 'Submitting…', true);
      post('/api/member/register', {
        username: regForm.username.value.trim(),
        nickname: regForm.nickname.value.trim(),
        password: regForm.password.value,
        inviteCode: regForm.inviteCode.value.trim(),
        captchaToken: captchaToken.value,
        captchaAnswer: regForm.captchaAnswer.value.trim()
      }).then(function () {
        location.href = '/account';
      }).catch(function (err) {
        flash(regForm, err.message);
        loadCaptcha();
      });
    });
  }

  /* ---------- 我的：Tab ---------- */
  var tabs = $$('.account-tab');
  if (tabs.length) {
    tabs.forEach(function (t) {
      t.addEventListener('click', function () {
        tabs.forEach(function (x) { x.classList.remove('is-active'); });
        t.classList.add('is-active');
        var name = t.getAttribute('data-tab');
        $$('.account-panel').forEach(function (p) {
          p.classList.toggle('is-active', p.getAttribute('data-panel') === name);
        });
        if (location.hash !== '#tab-' + name) history.replaceState(null, '', '#tab-' + name);
      });
    });
    var m = /^#tab-(points|activation|actions|settings)$/.exec(location.hash || '');
    if (m) {
      var target = tabs.filter(function (x) { return x.getAttribute('data-tab') === m[1]; })[0];
      if (target) target.click();
    }
  }

  /* ---------- 绑定申请：会员资料仅提交给本站后台审核 ---------- */
  var bindingDialog = document.getElementById('bindingDialog');
  var bindingForm = document.getElementById('memberBindingForm');
  if (bindingDialog && bindingForm) {
    var openBinding = $('[data-open-binding]');
    var closeBinding = $('[data-close-binding]', bindingDialog);
    if (openBinding) openBinding.addEventListener('click', function () { bindingDialog.showModal(); });
    if (closeBinding) closeBinding.addEventListener('click', function () { bindingDialog.close(); });
    bindingForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var data = {};
      $$('[data-binding-field]', bindingForm).forEach(function (field) {
        data[field.name] = field.value;
      });
      var submit = bindingForm.querySelector('button[type="submit"]');
      submit.disabled = true;
      flash(bindingForm, 'Submitting for review…', true);
      post('/api/member/binding-requests', { data: data }).then(function () {
        bindingDialog.close();
        var status = $('[data-binding-status]');
        if (status) {
          status.textContent = 'Application pending';
          status.classList.remove('is-rejected', 'is-approved');
        }
        if (openBinding) openBinding.remove();
        toast('Your binding application is awaiting review');
      }).catch(function (error) {
        flash(bindingForm, error.message);
        submit.disabled = false;
      });
    });
  }

  /* ---------- 激活类别：提交积分赠送申请 ---------- */
  var activationForm = document.getElementById('activationGiftForm');
  if (activationForm) {
    var categoryInput = activationForm.elements.category;
    var detailInput = activationForm.elements.detail;
    var otherField = $('[data-activation-other]', activationForm);
    var selectedRatings = [];
    var timeId = $('[data-time-id]');
    var timeRemaining = $('[data-time-remaining]');
    var giftTotal = $('[data-gift-total]');
    var rewardEstimate = $('[data-reward-estimate]');
    var rewardTiers = JSON.parse(activationForm.getAttribute('data-reward-tiers') || '[]');

    function updateGiftTotal() {
      var unitPoints = Number(activationForm.elements.points.value);
      var total = Number.isInteger(unitPoints) && unitPoints > 0 ? unitPoints * selectedRatings.length : 0;
      giftTotal.textContent = 'Total debit: ' + total.toLocaleString() + ' credits';
      if (!total || !rewardTiers.length) {
        rewardEstimate.textContent = '';
        return;
      }
      var tier = rewardTiers.filter(function (item) { return item.maxPoints === null || total <= item.maxPoints; })[0];
      if (!tier) {
        rewardEstimate.textContent = 'Reward estimate unavailable; refresh the page and try again.';
        return;
      }
      var minimum = Math.floor(total * tier.minPercent / 100);
      var maximum = Math.floor(total * tier.maxPercent / 100);
      rewardEstimate.textContent = 'Estimated extra bonus: ' + tier.minPercent + '-' + tier.maxPercent +
        '% (' + minimum.toLocaleString() + '-' + maximum.toLocaleString() +
        ' credits). The server selects the exact percentage when you submit.';
    }

    function updateTimeId() {
      var cycleMs = 5 * 60 * 1000;
      var now = Date.now();
      var remaining = Math.ceil((cycleMs - (now % cycleMs)) / 1000);
      var minutes = Math.floor(remaining / 60);
      var seconds = remaining % 60;
      timeId.textContent = String(Math.floor(now / cycleMs) + 1);
      timeRemaining.textContent = String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0');
    }

    updateTimeId();
    setInterval(updateTimeId, 1000);

    $$('[data-activation-category]').forEach(function (button) {
      button.addEventListener('click', function () {
        categoryInput.value = button.getAttribute('data-activation-category');
        $('[data-activation-title]', activationForm).textContent = button.getAttribute('data-activation-label') || categoryInput.value;
        selectedRatings = [];
        detailInput.value = '';
        activationForm.elements.points.value = '';
        updateGiftTotal();
        otherField.hidden = true;
        $$('[data-activation-rating]', activationForm).forEach(function (item) {
          item.classList.remove('is-active');
          item.setAttribute('aria-pressed', 'false');
        });
        flash(activationForm, '');
        activationForm.hidden = false;
        $$('[data-activation-category]').forEach(function (item) {
          item.classList.toggle('is-active', item === button);
        });
      });
    });

    $$('[data-activation-rating]', activationForm).forEach(function (button) {
      button.addEventListener('click', function () {
        var rating = button.getAttribute('data-activation-rating');
        var selectedIndex = selectedRatings.indexOf(rating);
        if (selectedIndex === -1) selectedRatings.push(rating);
        else selectedRatings.splice(selectedIndex, 1);
        $$('[data-activation-rating]', activationForm).forEach(function (item) {
          var selected = selectedRatings.indexOf(item.getAttribute('data-activation-rating')) !== -1;
          item.classList.toggle('is-active', selected);
          item.setAttribute('aria-pressed', selected ? 'true' : 'false');
        });
        otherField.hidden = selectedRatings.indexOf('other') === -1;
        if (otherField.hidden) detailInput.value = '';
        updateGiftTotal();
      });
    });

    activationForm.elements.points.addEventListener('input', updateGiftTotal);

    activationForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var unitPoints = Number(activationForm.elements.points.value);
      if (!categoryInput.value || !selectedRatings.length) {
        flash(activationForm, 'Choose a category and at least one rating.');
        return;
      }
      if (!Number.isInteger(unitPoints) || unitPoints < 1 || unitPoints > 1000000) {
        flash(activationForm, 'Credits per rating must be a whole number from 1 to 1,000,000.');
        return;
      }
      var totalPoints = unitPoints * selectedRatings.length;
      if (totalPoints > 1000000) {
        flash(activationForm, 'The total debit cannot exceed 1,000,000 credits.');
        return;
      }
      if (selectedRatings.indexOf('other') !== -1 && !detailInput.value.trim()) {
        flash(activationForm, 'Add a note when selecting Other.');
        return;
      }

      var btn = activationForm.querySelector('button[type="submit"]');
      btn.disabled = true;
      flash(activationForm, 'Submitting your credit debit…', true);
      post('/api/member/activation-requests', {
        category: categoryInput.value,
        ratings: selectedRatings,
        unitPoints: unitPoints,
        detail: detailInput.value.trim()
      }).then(function (result) {
        var request = result.request;
        flash(activationForm, request.points.toLocaleString() + ' credits debited; expected return after TimeID ' +
          request.cycle_id + ': ' + request.points.toLocaleString() + ' principal + ' +
          request.bonus_points.toLocaleString() + ' bonus (' + request.bonus_percent +
          '%) = ' + request.reward_points.toLocaleString() + ' credits.', true);
        setTimeout(function () { location.reload(); }, 1600);
      }).catch(function (err) {
        flash(activationForm, err.message);
        btn.disabled = false;
      });
    });
  }

  /* ---------- 我的：改昵称 ---------- */
  var profileForm = document.getElementById('profileForm');
  if (profileForm) {
    profileForm.addEventListener('submit', function (e) {
      e.preventDefault();
      post('/api/member/profile', { nickname: profileForm.nickname.value.trim() }).then(function (r) {
        toast('Nickname saved');
        var nameEl = $('.app-user-name');
        if (nameEl) nameEl.textContent = r.member.nickname;
        var h1 = $('.profile-meta h1');
        if (h1) h1.textContent = r.member.nickname;
        var avatar = $('.profile-avatar');
        if (avatar) avatar.textContent = r.member.nickname.slice(0, 1);
      }).catch(function (err) { toast(err.message); });
    });
  }

  /* ---------- 我的：改密码 ---------- */
  var pwdForm = document.getElementById('pwdForm');
  if (pwdForm) {
    pwdForm.addEventListener('submit', function (e) {
      e.preventDefault();
      if (pwdForm.newPassword.value !== pwdForm.newPassword2.value) {
        toast('The two new passwords do not match');
        return;
      }
      post('/api/member/password', {
        oldPassword: pwdForm.oldPassword.value,
        newPassword: pwdForm.newPassword.value
      }).then(function () {
        pwdForm.reset();
        toast('Password changed');
      }).catch(function (err) { toast(err.message); });
    });
  }

  /* ---------- 退出 ---------- */
  var logoutBtn = document.getElementById('memberLogout');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', function () {
      post('/api/member/logout', {}).then(function () {
        location.href = '/';
      }).catch(function () {
        location.href = '/';
      });
    });
  }
})();