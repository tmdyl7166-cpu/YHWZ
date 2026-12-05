/* 友见 CMS · 后台核心：状态、请求、路由、通用 UI */
(function (global) {
  'use strict';

  var Admin = {
    state: {
      admin: null,
      perms: { read: [], write: [] },
      modules: [],
      settings: {},
      columns: [],
      forms: [],
      media: { image: [], video: [] },
      stats: null
    },
    views: {},
    current: null
  };

  /* ---------------- utils ---------------- */
  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  Admin.esc = esc;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  Admin.$ = $;
  Admin.$$ = $$;

  function toast(msg, type) {
    var wrap = document.getElementById('toastWrap');
    var el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(function () { el.remove(); }, 3200);
  }
  Admin.toast = toast;

  /* ---------------- api ---------------- */
  Admin.api = function (method, path, body, opts) {
    opts = opts || {};
    var headers = { 'X-Requested-With': 'fetch' };
    var init = { method: method, headers: headers, credentials: 'same-origin' };
    if (body instanceof FormData) {
      init.body = body;
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    return fetch(path, init).then(function (res) {
      return res.json().catch(function () { return { ok: false, error: '服务器返回异常' }; })
        .then(function (json) {
          if (res.status === 401) { Admin.showLogin(); throw new Error(json.error || '登录已过期'); }
          if (!res.ok || json.ok === false) throw new Error(json.error || '请求失败');
          return json;
        });
    });
  };

  /* ---------------- permission ---------------- */
  Admin.can = function (mod, mode) {
    var list = (Admin.state.perms && Admin.state.perms[mode || 'read']) || [];
    return list.indexOf(mod) >= 0;
  };

  /* ---------------- modal ---------------- */
  Admin.modal = function (opts) {
    var root = document.getElementById('modalRoot');
    var mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = '<div class="modal-box ' + (opts.wide ? 'wide' : '') + '">' +
      '<div class="modal-head"><h3>' + esc(opts.title || '') + '</h3><button class="icon-btn" data-close>✕</button></div>' +
      '<div class="modal-body"></div>' +
      '<div class="modal-foot"></div></div>';
    var body = $('.modal-body', mask);
    if (typeof opts.body === 'string') body.innerHTML = opts.body;
    else if (opts.body) body.appendChild(opts.body);
    var foot = $('.modal-foot', mask);
    if (opts.footer === false) foot.remove();
    var closed = false;
    function close() {
      if (closed) return;
      closed = true;
      mask.remove();
      document.removeEventListener('keydown', onKey);
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    (opts.buttons || []).forEach(function (b) {
      var btn = document.createElement('button');
      btn.className = 'btn ' + (b.className || 'btn-ghost');
      btn.textContent = b.label;
      btn.addEventListener('click', function () {
        if (b.onClick) {
          var r = b.onClick(close, body);
          if (r === false) return;
        }
        if (b.keepOpen !== true) close();
      });
      foot.appendChild(btn);
    });
    mask.addEventListener('click', function (e) {
      if (e.target === mask || e.target.closest('[data-close]')) close();
    });
    document.addEventListener('keydown', onKey);
    root.appendChild(mask);
    setTimeout(function () {
      var first = $('input,select,textarea,button.btn-primary', body);
      if (first && opts.autofocus !== false) first.focus();
    }, 30);
    return { close: close, body: body, mask: mask };
  };

  Admin.confirm = function (text, danger) {
    return new Promise(function (resolve) {
      var m = Admin.modal({
        title: '请确认',
        body: '<p style="color:#344054;line-height:1.7">' + esc(text) + '</p>',
        buttons: [
          { label: '取消', className: 'btn-ghost', onClick: function () { resolve(false); } },
          { label: '确定', className: danger ? 'btn-danger' : 'btn-primary', onClick: function () { resolve(true); } }
        ]
      });
      m.mask.addEventListener('click', function (e) { if (e.target === m.mask) resolve(false); });
    });
  };

  /* ---------------- toast/load helpers ---------------- */
  Admin.loading = function (text) {
    return '<div class="loading"><span class="spinner"></span>' + esc(text || '加载中…') + '</div>';
  };
  Admin.empty = function (title, desc, actionHtml) {
    return '<div class="empty-state"><strong>' + esc(title) + '</strong>' + esc(desc || '') + (actionHtml ? '<div style="margin-top:14px">' + actionHtml + '</div>' : '') + '</div>';
  };

  /* ---------------- table ---------------- */
  Admin.table = function (cols, rows, opts) {
    opts = opts || {};
    if (!rows.length) return Admin.empty(opts.emptyTitle || '暂无数据', opts.emptyDesc || '');
    var head = cols.map(function (c) { return '<th' + (c.width ? ' style="width:' + c.width + '"' : '') + '>' + esc(c.label) + '</th>'; }).join('');
    var body = rows.map(function (r) {
      return '<tr>' + cols.map(function (c) {
        var v = c.render ? c.render(r) : esc(r[c.key]);
        return '<td class="' + (c.cls || '') + '">' + (v == null ? '' : v) + '</td>';
      }).join('') + '</tr>';
    }).join('');
    return '<div class="table-wrap"><table class="table"><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table></div>';
  };

  /* ---------------- meta ---------------- */
  Admin.reloadMeta = function () {
    var jobs = [
      Admin.api('GET', '/api/columns').then(function (r) { Admin.state.columns = r.items; }),
      Admin.api('GET', '/api/forms').then(function (r) { Admin.state.forms = r.items; })
    ];
    return Promise.all(jobs);
  };

  Admin.loadMedia = function (type) {
    return Admin.api('GET', '/api/media' + (type ? '?type=' + type : '')).then(function (r) {
      if (type) Admin.state.media[type] = r.items;
      else {
        Admin.state.media.image = r.items.filter(function (i) { return i.type === 'image'; });
        Admin.state.media.video = r.items.filter(function (i) { return i.type === 'video'; });
      }
      return r.items;
    });
  };

  /* ---------------- media picker ---------------- */
  Admin.pickMedia = function (opts) {
    opts = opts || {};
    var type = opts.type || 'image';
    var list = Admin.state.media[type] || [];
    return new Promise(function (resolve) {
      var html = '<div class="tabs" style="margin-bottom:12px">' +
        '<button class="tab' + (type === 'image' ? ' is-active' : '') + '" data-t="image">图片</button>' +
        '<button class="tab' + (type === 'video' ? ' is-active' : '') + '" data-t="video">视频</button>' +
        '</div><div id="pickGrid" class="media-grid"></div>';
      var m = Admin.modal({ title: '选择素材', body: html, wide: true, footer: false });
      function render(t) {
        var arr = Admin.state.media[t] || [];
        var grid = $('#pickGrid', m.body);
        grid.innerHTML = arr.length ? arr.map(function (it) {
          return '<div class="media-item" data-url="' + esc(it.url) + '" data-type="' + esc(it.type) + '">' +
            '<div class="media-thumb">' + (it.type === 'image'
              ? '<img src="' + esc(it.url) + '" alt="">'
              : '<div class="filetag">🎬<br>' + esc(it.title || '视频') + '</div>') + '</div>' +
            '<div class="media-info"><b>' + esc(it.title || '-') + '</b><span>' + esc(it.type) + '</span></div></div>';
        }).join('') : Admin.empty('暂无素材', '请先在「图片 / 视频」中上传');
        $$('.media-item', grid).forEach(function (el) {
          el.style.cursor = 'pointer';
          el.addEventListener('click', function () {
            resolve(el.getAttribute('data-url'));
            m.close();
          });
        });
      }
      $$('.tabs .tab', m.body).forEach(function (b) {
        b.addEventListener('click', function () {
          $$('.tabs .tab', m.body).forEach(function (x) { x.classList.remove('is-active'); });
          b.classList.add('is-active');
          render(b.getAttribute('data-t'));
        });
      });
      Admin.loadMedia().then(function () { render(type); }).catch(function () { render(type); });
    });
  };

  /* ---------------- field renderer ---------------- */
  var uid = 0;
  Admin.nextId = function (p) { uid += 1; return (p || 'f') + '_' + Date.now().toString(36) + '_' + uid; };

  /**
   * Render a field. spec: {k, label, type, options, placeholder, hint, rows}
   * values: object
   */
  Admin.field = function (spec, values) {
    var v = values && values[spec.k] !== undefined ? values[spec.k] : (spec.default !== undefined ? spec.default : '');
    var id = 'f_' + Math.random().toString(36).slice(2, 9);
    var label = '<label for="' + id + '">' + esc(spec.label) + '</label>';
    var hint = spec.hint ? '<span class="hint">' + esc(spec.hint) + '</span>' : '';
    var input = '';
    var t = spec.type || 'text';
    if (t === 'textarea' || t === 'html') {
      input = '<textarea id="' + id + '" data-k="' + esc(spec.k) + '" rows="' + (spec.rows || (t === 'html' ? 8 : 3)) + '" placeholder="' + esc(spec.placeholder || '') + '">' + esc(v) + '</textarea>';
      if (t === 'html') hint = hint || '<span class="hint">支持基础 HTML：p / h2 / h3 / ul / li / strong / a / img</span>';
    } else if (t === 'select') {
      input = '<select id="' + id + '" data-k="' + esc(spec.k) + '">' + (spec.options || []).map(function (o) {
        var val = typeof o === 'string' ? o : o.value;
        var lab = typeof o === 'string' ? o : o.label;
        return '<option value="' + esc(val) + '"' + (String(val) === String(v) ? ' selected' : '') + '>' + esc(lab) + '</option>';
      }).join('') + '</select>';
    } else if (t === 'number') {
      input = '<input id="' + id + '" type="number" step="' + (spec.step || '1') + '" data-k="' + esc(spec.k) + '" value="' + esc(v) + '" placeholder="' + esc(spec.placeholder || '') + '">';
    } else if (t === 'checkbox') {
      return '<div class="field"><span class="label">' + esc(spec.label) + '</span><label class="checkbox"><input type="checkbox" data-k="' + esc(spec.k) + '" ' + (v ? 'checked' : '') + '> ' + esc(spec.checkboxLabel || '启用') + '</label>' + hint + '</div>';
    } else if (t === 'image' || t === 'video') {
      input = '<div class="row" style="gap:6px;flex-wrap:nowrap">' +
        '<input id="' + id + '" data-k="' + esc(spec.k) + '" value="' + esc(v) + '" placeholder="/uploads/...">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-pick="' + t + '" data-target="' + esc(spec.k) + '">选择</button></div>' +
        (v ? '<div style="margin-top:6px">' + (t === 'image' ? '<img src="' + esc(v) + '" style="height:64px;border-radius:6px;border:1px solid #e4e7ec">' : '<span class="small muted">' + esc(v) + '</span>') + '</div>' : '');
    } else {
      input = '<input id="' + id + '" type="text" data-k="' + esc(spec.k) + '" value="' + esc(v) + '" placeholder="' + esc(spec.placeholder || '') + '">';
    }
    return '<div class="field' + (spec.full ? ' full' : '') + '">' + label + input + hint + '</div>';
  };

  /* ---------------- login / shell ---------------- */
  Admin.showLogin = function () {
    if (Admin.eventSource) {
      Admin.eventSource.close();
      Admin.eventSource = null;
    }
    document.getElementById('app').hidden = true;
    document.getElementById('loginScreen').hidden = false;
  };

  Admin.showApp = function () {
    document.getElementById('loginScreen').hidden = true;
    document.getElementById('app').hidden = false;
  };

  Admin.connectEvents = function () {
    if (!global.EventSource || !Admin.can('notifications')) return;
    if (Admin.eventSource) Admin.eventSource.close();
    var source = new global.EventSource('/api/admin/notifications/stream');
    Admin.eventSource = source;
    source.addEventListener('analytics', function (event) {
      document.dispatchEvent(new global.CustomEvent('admin-analytics', { detail: event.data }));
    });
    source.addEventListener('notification', function (event) {
      var notification = {};
      try { notification = JSON.parse(event.data); } catch (error) { return; }
      toast(notification.title || '新告警通知', 'warn');
      document.dispatchEvent(new global.CustomEvent('admin-notification', { detail: notification }));
    });
  };

  Admin.renderSidebar = function () {
    var nav = document.getElementById('sidebarNav');
    var modules = Admin.state.modules || [];
    nav.innerHTML = modules.filter(function (m) { return Admin.can(m.key); }).map(function (m) {
      return '<button class="nav-item" data-nav="' + esc(m.key) + '"><span class="nav-icon">' + esc(m.icon || '•') + '</span>' + esc(m.label) + '</button>';
    }).join('');
    $$('.nav-item', nav).forEach(function (b) {
      b.addEventListener('click', function () {
        location.hash = '#/' + b.getAttribute('data-nav');
        document.getElementById('sidebar').classList.remove('is-open');
      });
    });
  };

  Admin.setActiveNav = function (key) {
    $$('.nav-item').forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-nav') === key); });
  };

  Admin.setHeader = function (title, sub) {
    document.getElementById('viewTitle').textContent = title;
    document.getElementById('viewSub').textContent = sub || '';
  };

  Admin.renderTopbarActions = function (html) {
    document.getElementById('topbarActions').innerHTML = html || '';
  };

  /* ---------------- router ---------------- */
  Admin.route = function (name, handler) { Admin.views[name] = handler; };

  Admin.parseHash = function () {
    var h = (location.hash || '#/dashboard').replace(/^#\/?/, '');
    var parts = h.split('/').filter(Boolean);
    return { name: parts[0] || 'dashboard', params: parts.slice(1) };
  };

  Admin.render = function () {
    var r = Admin.parseHash();
    Admin.current = r;
    Admin.setActiveNav(r.name);
    var root = document.getElementById('view');
    if (!Admin.can(r.name)) {
      Admin.setHeader('无权访问', '该账号未获授权查看此模块');
      Admin.renderTopbarActions('');
      root.innerHTML = '<div class="panel"><div class="panel-body"><strong>当前账号没有此模块的查看权限。</strong><p class="muted">如需访问，请联系超级管理员调整账号授权。</p></div></div>';
      return;
    }
    var view = Admin.views[r.name] || Admin.views.dashboard;
    root.innerHTML = Admin.loading();
    try {
      view(r.params, root);
    } catch (err) {
      console.error(err);
      root.innerHTML = '<div class="panel"><div class="panel-body">页面渲染失败：' + esc(err.message) + '</div></div>';
    }
  };

  Admin.boot = function () {
    return Admin.api('GET', '/api/auth/me').then(function (r) {
      Admin.state.admin = r.admin;
      Admin.state.perms = r.permissions;
      Admin.state.modules = r.modules || [];
      Admin.state.settings = r.settings || {};
      document.getElementById('userName').textContent = r.admin.display_name || r.admin.username;
      document.getElementById('avatarText').textContent = (r.admin.display_name || r.admin.username).slice(0, 1).toUpperCase();
      var roleLabels = { super: '超级管理员', editor: '内容编辑', viewer: '只读查看', security: '安全运营', analyst: '数据分析' };
      document.getElementById('userRole').textContent = roleLabels[r.admin.role] || r.admin.role;
      document.getElementById('brandName').textContent = (r.settings && r.settings.site_name) || 'PW Club';
      Admin.renderSidebar();
      Admin.showApp();
      Admin.connectEvents();
      if (!location.hash) {
        var firstModule = Admin.can('dashboard') ? 'dashboard' : ((r.modules[0] && r.modules[0].key) || '');
        if (firstModule) location.hash = '#/' + firstModule;
      }
      Admin.render();
      return true;
    }).catch(function () {
      Admin.showLogin();
      return false;
    });
  };

  global.Admin = Admin;
})(window);