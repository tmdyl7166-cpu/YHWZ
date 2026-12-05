/* 友见 CMS · Banner / 媒体 / 链接 / 组件 / 表单 / 管理员 / 设置 / 日志 */
(function () {
  'use strict';
  var A = window.Admin;
  var esc = A.esc;

  /* =====================================================================
     Banner
     ===================================================================== */
  A.route('banners', function (params, root) {
    A.setHeader('首页 Banner', '轮播图、跳转与展示顺序');
    A.renderTopbarActions(A.can('banners', 'write') ? '<button class="btn btn-primary btn-sm" id="btnNewBanner">+ 新建 Banner</button>' : '');

    function load() {
      A.api('GET', '/api/banners').then(function (r) {
        var html = '<div class="notice" style="margin-bottom:16px">Banner 用于首页「Banner 轮播 / 首屏横幅」区块。<b>visible</b> 控制是否展示，排序值越小越靠前。</div>';
        html += '<div class="media-grid" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr))">' + r.items.map(function (b) {
          return '<div class="media-item"><div class="media-thumb" style="aspect-ratio:16/9">' +
            (b.image_url ? '<img src="' + esc(b.image_url) + '" alt="">' : '<span class="filetag">未设置图片</span>') + '</div>' +
            '<div class="media-info"><b>' + esc(b.title || '(无标题)') + '</b><span>' + esc(b.link_url || '无跳转') + ' · 排序 ' + b.sort_order + ' · ' + (b.visible ? '显示' : '隐藏') + '</span></div>' +
            (A.can('banners', 'write') ? '<div class="media-ops">' +
            '<button data-edit="' + b.id + '">编辑</button>' +
            '<button data-move="' + b.id + '" data-dir="up">上移</button>' +
            '<button data-move="' + b.id + '" data-dir="down">下移</button>' +
            '<button data-del="' + b.id + '">删除</button></div>' : '') + '</div>';
        }).join('') + '</div>';
        if (!r.items.length) html = A.empty('还没有 Banner', '上传一张横幅图，开始搭建首页');
        root.innerHTML = html;

        A.$$('[data-edit]', root).forEach(function (n) { n.addEventListener('click', function () { edit(r.items.filter(function (x) { return String(x.id) === n.getAttribute('data-edit'); })[0]); }); });
        A.$$('[data-del]', root).forEach(function (n) {
          n.addEventListener('click', function () {
            A.confirm('删除这张 Banner？前台将不再显示。', true).then(function (ok) {
              if (!ok) return;
              A.api('DELETE', '/api/banners/' + n.getAttribute('data-del')).then(function () { A.toast('已删除', 'ok'); load(); }).catch(function (e) { A.toast(e.message, 'err'); });
            });
          });
        });
        A.$$('[data-move]', root).forEach(function (n) {
          n.addEventListener('click', function () {
            A.api('POST', '/api/banners/' + n.getAttribute('data-move') + '/move', { direction: n.getAttribute('data-dir') }).then(load).catch(function (e) { A.toast(e.message, 'err'); });
          });
        });
      });
    }

    function edit(item) {
      var isNew = !item;
      item = item || { title: '', subtitle: '', image_url: '', link_url: '', link_target: '_self', position: 'home', sort_order: 0, visible: 1 };
      A.modal({
        title: isNew ? '新建 Banner' : '编辑 Banner',
        wide: true,
        body: '<div class="form-grid">' +
          '<div class="field full"><label>主标题</label><input id="bTitle" value="' + esc(item.title) + '"></div>' +
          '<div class="field full"><label>副标题</label><input id="bSub" value="' + esc(item.subtitle) + '"></div>' +
          '<div class="field full"><label>图片</label><div class="row" style="flex-wrap:nowrap;gap:6px"><input id="bImg" value="' + esc(item.image_url) + '" placeholder="/uploads/...">' +
          '<button type="button" class="btn btn-ghost btn-sm" id="bPick">选择图片</button></div><div class="hint">建议尺寸 1920×1080，JPG/WEBP</div></div>' +
          '<div class="field"><label>跳转地址</label><input id="bLink" value="' + esc(item.link_url) + '" placeholder="/p/solutions 或 https://"></div>' +
          '<div class="field"><label>打开方式</label><select id="bTarget"><option value="_self"' + (item.link_target === '_self' ? ' selected' : '') + '>当前窗口</option><option value="_blank"' + (item.link_target === '_blank' ? ' selected' : '') + '>新窗口</option></select></div>' +
          '<div class="field"><label>排序值</label><input id="bSort" type="number" value="' + (item.sort_order || 0) + '"></div>' +
          '<div class="field"><label class="checkbox"><input type="checkbox" id="bVisible" ' + (item.visible ? 'checked' : '') + '> 前台显示</label></div>' +
          '</div>',
        buttons: [
          { label: '取消' },
          {
            label: '保存', className: 'btn-primary', onClick: function (close, body) {
              var payload = {
                title: body.querySelector('#bTitle').value,
                subtitle: body.querySelector('#bSub').value,
                image_url: body.querySelector('#bImg').value,
                link_url: body.querySelector('#bLink').value,
                link_target: body.querySelector('#bTarget').value,
                sort_order: Number(body.querySelector('#bSort').value) || 0,
                visible: body.querySelector('#bVisible').checked ? 1 : 0,
                position: 'home'
              };
              if (!payload.image_url) { A.toast('请选择 banner 图片', 'err'); return false; }
              var req = isNew ? A.api('POST', '/api/banners', payload) : A.api('PUT', '/api/banners/' + item.id, payload);
              req.then(function () { close(); A.toast('已保存', 'ok'); load(); }).catch(function (e) { A.toast(e.message, 'err'); });
            }
          }
        ]
      });
      setTimeout(function () {
        var btn = document.getElementById('bPick');
        if (btn) btn.addEventListener('click', function () {
          A.pickMedia({ type: 'image' }).then(function (url) {
            if (url) {
              document.getElementById('bImg').value = url;
              var img = document.getElementById('bImg');
              if (img) img.dispatchEvent(new Event('change'));
            }
          });
        });
      }, 60);
    }

    var nb = document.getElementById('btnNewBanner');
    if (nb) nb.addEventListener('click', function () { edit(null); });
    load();
  });

  /* =====================================================================
     媒体库
     ===================================================================== */
  var mediaTab = 'image';

  A.route('media', function (params, root) {
    A.setHeader('图片 / 视频', '上传、替换、排序与展示位置');
    A.renderTopbarActions('');

    root.innerHTML =
      '<div class="tabs"><button class="tab' + (mediaTab === 'image' ? ' is-active' : '') + '" data-tab="image">图片</button>' +
      '<button class="tab' + (mediaTab === 'video' ? ' is-active' : '') + '" data-tab="video">视频</button></div>' +
      (A.can('media', 'write') ? '<div class="upload-drop" id="dropZone">' +
      '<div style="font-size:22px;margin-bottom:6px">⇪</div>' +
      '<div><b>点击或拖拽文件到这里上传</b></div>' +
      '<div class="small">图片支持 jpg / png / webp / gif / svg / avif（≤12MB）；视频支持 mp4 / webm / mov（≤300MB）</div>' +
      '<div class="upload-progress" id="upProgress"><i></i></div>' +
      '<input type="file" id="fileInput" multiple hidden>' +
      '</div>' : '') +
      '<div class="toolbar"><span class="grow"></span><span class="small muted" id="mediaCount"></span></div>' +
      '<div class="media-grid" id="mediaGrid">' + A.loading() + '</div>';

    var grid = A.$('#mediaGrid', root);
    var input = A.$('#fileInput', root);

    A.$$('[data-tab]', root).forEach(function (t) {
      t.addEventListener('click', function () {
        mediaTab = t.getAttribute('data-tab');
        A.$$('[data-tab]', root).forEach(function (x) { x.classList.toggle('is-active', x === t); });
        load();
      });
    });

    if (A.can('media', 'write')) {
      A.$('#dropZone', root).addEventListener('click', function () { input.click(); });
      input.addEventListener('change', function () { upload(input.files); input.value = ''; });
      var dz = A.$('#dropZone', root);
      ['dragenter', 'dragover'].forEach(function (ev) { dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('is-over'); }); });
      ['dragleave', 'drop'].forEach(function (ev) { dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('is-over'); }); });
      dz.addEventListener('drop', function (e) { if (e.dataTransfer.files.length) upload(e.dataTransfer.files); });
    }

    function upload(files, replaceId) {
      if (!files || !files.length) return;
      var fd = new FormData();
      for (var i = 0; i < files.length; i++) fd.append('file', files[i]);
      if (replaceId) fd.append('replaceId', replaceId);
      var bar = A.$('#upProgress', root);
      bar.classList.add('is-on');
      var fill = bar.querySelector('i');
      var xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/upload');
      xhr.setRequestHeader('X-Requested-With', 'fetch');
      xhr.upload.onprogress = function (e) {
        if (e.lengthComputable) fill.style.width = Math.round((e.loaded / e.total) * 100) + '%';
      };
      xhr.onload = function () {
        bar.classList.remove('is-on');
        fill.style.width = '0';
        var res = {};
        try { res = JSON.parse(xhr.responseText); } catch (err) {}
        if (xhr.status >= 200 && xhr.status < 300 && res.ok) {
          A.toast('上传成功 ' + res.items.length + ' 个文件', 'ok');
          A.loadMedia().then(load);
        } else {
          A.toast((res && res.error) || '上传失败', 'err');
        }
      };
      xhr.onerror = function () { bar.classList.remove('is-on'); A.toast('网络异常，上传失败', 'err'); };
      xhr.send(fd);
    }

    function load() {
      A.api('GET', '/api/media?type=' + mediaTab).then(function (r) {
        A.state.media[mediaTab] = r.items;
        A.$('#mediaCount', root).textContent = '共 ' + r.items.length + ' 个' + (mediaTab === 'image' ? '图片' : '视频');
        if (!r.items.length) {
          grid.innerHTML = A.empty(mediaTab === 'image' ? '还没有图片' : '还没有视频', '拖拽文件到上方区域即可上传');
          return;
        }
        grid.innerHTML = r.items.map(function (m) {
          return '<div class="media-item" data-id="' + m.id + '">' +
            '<div class="media-thumb">' + (m.type === 'image'
              ? '<img src="' + esc(m.url) + '" alt="" loading="lazy">'
              : (m.cover_url ? '<img src="' + esc(m.cover_url) + '" alt="">' : '<div class="filetag">🎬<br>' + esc(m.title || '视频文件') + '</div>')) + '</div>' +
            '<div class="media-info"><b title="' + esc(m.title) + '">' + esc(m.title || '未命名') + '</b><span>' + (m.size ? (m.size / 1024 / 1024).toFixed(2) + ' MB' : esc(m.mime || '')) + '</span></div>' +
            '<div class="media-ops">' +
            '<button data-copy="' + esc(m.url) + '">复制地址</button>' +
            (A.can('media', 'write') ? '<button data-edit="' + m.id + '">编辑</button>' +
            (m.type === 'image' ? '<button data-replace="' + m.id + '">替换</button>' : '<button data-replace="' + m.id + '">替换文件</button>') +
            '<button data-move="' + m.id + '" data-dir="up">↑</button>' +
            '<button data-move="' + m.id + '" data-dir="down">↓</button>' +
            '<button data-del="' + m.id + '">删除</button>' : '') +
            '</div></div>';
        }).join('');

        A.$$('[data-copy]', grid).forEach(function (b) {
          b.addEventListener('click', function () {
            var url = b.getAttribute('data-copy');
            if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { A.toast('已复制：' + url, 'ok'); });
            else A.toast(url);
          });
        });
        A.$$('[data-edit]', grid).forEach(function (b) {
          b.addEventListener('click', function () {
            var m = r.items.filter(function (x) { return String(x.id) === b.getAttribute('data-edit'); })[0];
            edit(m, load);
          });
        });
        A.$$('[data-replace]', grid).forEach(function (b) {
          b.addEventListener('click', function () {
            var tmp = document.createElement('input');
            tmp.type = 'file';
            tmp.accept = mediaTab === 'image' ? 'image/*' : 'video/*';
            tmp.onchange = function () { if (tmp.files.length) upload(tmp.files, b.getAttribute('data-replace')); };
            tmp.click();
          });
        });
        A.$$('[data-move]', grid).forEach(function (b) {
          b.addEventListener('click', function () {
            A.api('POST', '/api/media/' + b.getAttribute('data-move') + '/move', { direction: b.getAttribute('data-dir') }).then(load).catch(function (e) { A.toast(e.message, 'err'); });
          });
        });
        A.$$('[data-del]', grid).forEach(function (b) {
          b.addEventListener('click', function () {
            A.confirm('删除后文件将从服务器移除，且引用该地址的页面会显示空白。确定删除？', true).then(function (ok) {
              if (!ok) return;
              A.api('DELETE', '/api/media/' + b.getAttribute('data-del')).then(function () { A.toast('已删除', 'ok'); load(); }).catch(function (e) { A.toast(e.message, 'err'); });
            });
          });
        });
      }).catch(function (e) { grid.innerHTML = '<p class="muted">' + esc(e.message) + '</p>'; });
    }

    function edit(m, done) {
      A.modal({
        title: '素材信息',
        body: '<div class="form-grid">' +
          '<div class="field full"><label>标题 / ALT</label><input id="mTitle" value="' + esc(m.title) + '"></div>' +
          '<div class="field full"><label>文件地址</label><input id="mUrl" value="' + esc(m.url) + '"></div>' +
          (m.type === 'video' ? '<div class="field full"><label>视频封面</label><div class="row" style="flex-wrap:nowrap;gap:6px"><input id="mCover" value="' + esc(m.cover_url || '') + '"><button type="button" class="btn btn-ghost btn-sm" id="mCoverPick">选择</button></div></div>' : '') +
          '<div class="field"><label>排序值</label><input id="mSort" type="number" value="' + (m.sort_order || 0) + '"></div>' +
          '</div>',
        buttons: [
          { label: '取消' },
          {
            label: '保存', className: 'btn-primary', onClick: function (close, body) {
              var payload = { title: body.querySelector('#mTitle').value, url: body.querySelector('#mUrl').value, sort_order: Number(body.querySelector('#mSort').value) || 0 };
              if (m.type === 'video') payload.cover_url = body.querySelector('#mCover').value;
              A.api('PUT', '/api/media/' + m.id, payload).then(function () { close(); A.toast('已保存', 'ok'); done(); }).catch(function (e) { A.toast(e.message, 'err'); });
            }
          }
        ]
      });
      setTimeout(function () {
        var p = document.getElementById('mCoverPick');
        if (p) p.addEventListener('click', function () {
          A.pickMedia({ type: 'image' }).then(function (url) { if (url) document.getElementById('mCover').value = url; });
        });
      }, 60);
    }

    A.loadMedia().then(load).catch(load);
  });

  /* =====================================================================
     链接管理
     ===================================================================== */
  A.route('links', function (params, root) {
    A.setHeader('链接管理', '统一维护跳转地址与外部链接');
    A.renderTopbarActions(A.can('links', 'write') ? '<button class="btn btn-primary btn-sm" id="btnNewLink">+ 新建链接</button>' : '');

    function load() {
      A.api('GET', '/api/links').then(function (r) {
        root.innerHTML = '<div class="panel">' + A.table([
          { label: '名称', render: function (x) { return '<span class="cell-title">' + esc(x.label) + '</span><div class="cell-sub">' + esc(x.url) + '</div>'; } },
          { label: '位置', width: '120px', render: function (x) { return '<span class="badge">' + esc(x.position) + '</span>'; } },
          { label: '打开方式', width: '100px', render: function (x) { return esc(x.target === '_blank' ? '新窗口' : '当前窗口'); } },
          { label: '状态', width: '90px', render: function (x) { return x.visible ? '<span class="badge ok">显示</span>' : '<span class="badge">隐藏</span>'; } },
          {
            label: '', cls: 'actions', render: function (x) {
              return A.can('links', 'write')
                ? '<button class="link-btn" data-edit="' + x.id + '">编辑</button><button class="link-btn danger" data-del="' + x.id + '">删除</button>'
                : '';
            }
          }
        ], r.items, { emptyTitle: '还没有链接' }) + '</div>';

        A.$$('[data-edit]', root).forEach(function (b) { b.addEventListener('click', function () { edit(r.items.filter(function (x) { return String(x.id) === b.getAttribute('data-edit'); })[0]); }); });
        A.$$('[data-del]', root).forEach(function (b) {
          b.addEventListener('click', function () {
            A.confirm('删除这个链接？', true).then(function (ok) {
              if (!ok) return;
              A.api('DELETE', '/api/links/' + b.getAttribute('data-del')).then(function () { A.toast('已删除', 'ok'); load(); }).catch(function (e) { A.toast(e.message, 'err'); });
            });
          });
        });
      });
    }

    function edit(item) {
      var isNew = !item;
      item = item || { label: '', url: '', target: '_self', position: 'global', sort_order: 0, visible: 1 };
      A.modal({
        title: isNew ? '新建链接' : '编辑链接',
        body: '<div class="form-grid">' +
          '<div class="field full"><label>名称</label><input id="lLabel" value="' + esc(item.label) + '"></div>' +
          '<div class="field full"><label>地址</label><input id="lUrl" value="' + esc(item.url) + '" placeholder="/p/about 或 https://example.com"><span class="hint">站内页面用 /p/页面slug，栏目用 /c/栏目slug</span></div>' +
          '<div class="field"><label>打开方式</label><select id="lTarget"><option value="_self"' + (item.target === '_self' ? ' selected' : '') + '>当前窗口</option><option value="_blank"' + (item.target === '_blank' ? ' selected' : '') + '>新窗口</option></select></div>' +
          '<div class="field"><label>位置标记</label><input id="lPos" value="' + esc(item.position) + '" placeholder="header / footer / global"></div>' +
          '<div class="field"><label>排序值</label><input id="lSort" type="number" value="' + (item.sort_order || 0) + '"></div>' +
          '<div class="field"><label class="checkbox"><input type="checkbox" id="lVisible" ' + (item.visible ? 'checked' : '') + '> 启用</label></div>' +
          '</div>',
        buttons: [
          { label: '取消' },
          {
            label: '保存', className: 'btn-primary', onClick: function (close, body) {
              var payload = {
                label: body.querySelector('#lLabel').value.trim(),
                url: body.querySelector('#lUrl').value.trim(),
                target: body.querySelector('#lTarget').value,
                position: body.querySelector('#lPos').value || 'global',
                sort_order: Number(body.querySelector('#lSort').value) || 0,
                visible: body.querySelector('#lVisible').checked ? 1 : 0
              };
              if (!payload.label || !payload.url) { A.toast('名称和地址必填', 'err'); return false; }
              var req = isNew ? A.api('POST', '/api/links', payload) : A.api('PUT', '/api/links/' + item.id, payload);
              req.then(function () { close(); A.toast('已保存', 'ok'); load(); }).catch(function (e) { A.toast(e.message, 'err'); });
            }
          }
        ]
      });
    }

    var nb = document.getElementById('btnNewLink');
    if (nb) nb.addEventListener('click', function () { edit(null); });
    load();
  });

  /* =====================================================================
     组件管理
     ===================================================================== */
  A.route('components', function (params, root) {
    A.setHeader('组件管理', '按钮、弹窗、轮播等站点级交互组件');
    A.renderTopbarActions(A.can('components', 'write') ? '<button class="btn btn-primary btn-sm" id="btnNewComp">+ 新建组件</button>' : '');

    var TYPE_LABELS = { modal: '弹窗', floating: '悬浮按钮', carousel: '轮播图', buttons: '按钮组' };

    function load() {
      A.api('GET', '/api/components').then(function (r) {
        root.innerHTML = '<div class="notice" style="margin-bottom:16px">弹窗组件会在首页加载后按设定延迟弹出；悬浮按钮固定在右下角；关闭前台后即时生效（无需发布页面）。</div>' +
          '<div class="panel">' + A.table([
            { label: '组件', render: function (x) { return '<span class="cell-title">' + esc(x.name) + '</span><div class="cell-sub">' + esc(TYPE_LABELS[x.type] || x.type) + '</div>'; } },
            { label: '位置', width: '110px', render: function (x) { return '<span class="badge">' + esc(x.position) + '</span>'; } },
            { label: '状态', width: '90px', render: function (x) { return x.visible ? '<span class="badge ok">启用</span>' : '<span class="badge">停用</span>'; } },
            {
              label: '', cls: 'actions', render: function (x) {
                return A.can('components', 'write')
                  ? '<button class="link-btn" data-edit="' + x.id + '">编辑</button><button class="link-btn danger" data-del="' + x.id + '">删除</button>'
                  : '';
              }
            }
          ], r.items, { emptyTitle: '还没有组件' }) + '</div>';

        A.$$('[data-edit]', root).forEach(function (b) { b.addEventListener('click', function () { edit(r.items.filter(function (x) { return String(x.id) === b.getAttribute('data-edit'); })[0]); }); });
        A.$$('[data-del]', root).forEach(function (b) {
          b.addEventListener('click', function () {
            A.confirm('删除该组件？', true).then(function (ok) {
              if (!ok) return;
              A.api('DELETE', '/api/components/' + b.getAttribute('data-del')).then(function () { A.toast('已删除', 'ok'); load(); }).catch(function (e) { A.toast(e.message, 'err'); });
            });
          });
        });
      });
    }

    function edit(item) {
      var isNew = !item;
      item = item || { name: '', type: 'modal', position: 'home', sort_order: 0, visible: 1, config: {} };
      var cfg = {};
      try { cfg = typeof item.config === 'string' ? JSON.parse(item.config) : (item.config || {}); } catch (e) { cfg = {}; }
      var html = '<div class="form-grid">' +
        '<div class="field"><label>组件名称</label><input id="cName" value="' + esc(item.name) + '"></div>' +
        '<div class="field"><label>类型</label><select id="cType">' +
        Object.keys(TYPE_LABELS).map(function (k) { return '<option value="' + k + '"' + (item.type === k ? ' selected' : '') + '>' + TYPE_LABELS[k] + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="field"><label>生效位置</label><select id="cPos"><option value="home"' + (item.position === 'home' ? ' selected' : '') + '>首页</option><option value="global"' + (item.position === 'global' ? ' selected' : '') + '>全站</option></select></div>' +
        '<div class="field"><label class="checkbox"><input type="checkbox" id="cVisible" ' + (item.visible ? 'checked' : '') + '> 启用</label></div>' +
        '</div><div id="cfgArea" style="margin-top:16px"></div>';
      A.modal({
        title: isNew ? '新建组件' : '编辑组件', wide: true, body: html,
        buttons: [
          { label: '取消' },
          {
            label: '保存', className: 'btn-primary', onClick: function (close, body) {
              var type = body.querySelector('#cType').value;
              var config = collectConfig(body, type);
              A.api(isNew ? 'POST' : 'PUT', isNew ? '/api/components' : '/api/components/' + item.id, {
                name: body.querySelector('#cName').value.trim(),
                type: type,
                position: body.querySelector('#cPos').value,
                visible: body.querySelector('#cVisible').checked ? 1 : 0,
                config: config,
                sort_order: item.sort_order || 0
              }).then(function () { close(); A.toast('已保存', 'ok'); load(); }).catch(function (e) { A.toast(e.message, 'err'); });
            }
          }
        ]
      });
      renderCfg(cfg, item.type);
      var sel = document.getElementById('cType');
      if (sel) sel.addEventListener('change', function () { renderCfg(cfg, sel.value); });
    }

    function cfgFields(type) {
      if (type === 'modal') {
        return [{ k: 'title', label: '弹窗标题' }, { k: 'html', label: '内容 HTML', type: 'textarea' },
          { k: 'image', label: '配图', type: 'image' }, { k: 'buttonLabel', label: '按钮文字' }, { k: 'buttonUrl', label: '按钮链接' },
          { k: 'delay', label: '延迟弹出（秒）', type: 'number' }];
      }
      if (type === 'floating') {
        return [{ k: 'label', label: '按钮文字' }, { k: 'url', label: '跳转地址' }, { k: 'target', label: '打开方式', type: 'select', options: [{ value: '_self', label: '当前窗口' }, { value: '_blank', label: '新窗口' }] }];
      }
      return [{ k: 'interval', label: '切换间隔（秒）', type: 'number' }];
    }

    function renderCfg(cfg, type) {
      var area = document.getElementById('cfgArea');
      if (!area) return;
      var fields = cfgFields(type);
      var html = '<div class="form-grid">' + fields.map(function (f) {
        var v = cfg[f.k] !== undefined ? cfg[f.k] : '';
        if (f.type === 'textarea') return '<div class="field"><label>' + esc(f.label) + '</label><textarea data-cfg="' + f.k + '" rows="3">' + esc(v) + '</textarea></div>';
        if (f.type === 'number') return '<div class="field"><label>' + esc(f.label) + '</label><input type="number" data-cfg="' + f.k + '" value="' + esc(v) + '"></div>';
        if (f.type === 'select') return '<div class="field"><label>' + esc(f.label) + '</label><select data-cfg="' + f.k + '">' + f.options.map(function (o) { return '<option value="' + o.value + '"' + (String(o.value) === String(v) ? ' selected' : '') + '>' + o.label + '</option>'; }).join('') + '</select></div>';
        if (f.type === 'image') return '<div class="field full"><label>' + esc(f.label) + '</label><div class="row" style="flex-wrap:nowrap;gap:6px"><input data-cfg="' + f.k + '" value="' + esc(v) + '"><button type="button" class="btn btn-ghost btn-sm" data-cfg-pick="' + f.k + '">选择</button></div></div>';
        return '<div class="field"><label>' + esc(f.label) + '</label><input data-cfg="' + f.k + '" value="' + esc(v) + '"></div>';
      }).join('') + '</div>';
      if (type === 'carousel') {
        var items = cfg.items || [];
        html += '<div style="margin-top:14px"><label style="font-size:12.5px;font-weight:600">轮播项</label>' +
          items.map(function (it, i) {
            return '<div class="block-card" style="margin-top:8px;box-shadow:none"><div class="block-head" style="padding:8px 12px"><span class="block-type">第 ' + (i + 1) + ' 张</span><div class="block-tools"><button type="button" data-rm-item="' + i + '">✕</button></div></div>' +
              '<div style="padding:0 12px 12px"><div class="form-grid">' +
              '<div class="field"><label>图片</label><div class="row" style="flex-wrap:nowrap;gap:6px"><input data-item="' + i + '" data-ik="image" value="' + esc(it.image || '') + '"><button type="button" class="btn btn-ghost btn-sm" data-item-pick="' + i + '">选择</button></div></div>' +
              '<div class="field"><label>标题</label><input data-item="' + i + '" data-ik="title" value="' + esc(it.title || '') + '"></div>' +
              '<div class="field full"><label>链接</label><input data-item="' + i + '" data-ik="link" value="' + esc(it.link || '') + '"></div>' +
              '</div></div></div>';
          }).join('') + '<button type="button" class="btn btn-ghost btn-sm" id="addCarItem" style="margin-top:8px">+ 添加轮播图</button></div>';
      }
      area.innerHTML = html;
      A.$$('[data-cfg-pick]', area).forEach(function (b) {
        b.addEventListener('click', function () {
          A.pickMedia({ type: 'image' }).then(function (url) { if (url) area.querySelector('[data-cfg="' + b.getAttribute('data-cfg-pick') + '"]').value = url; });
        });
      });
      A.$$('[data-item-pick]', area).forEach(function (b) {
        b.addEventListener('click', function () {
          A.pickMedia({ type: 'image' }).then(function (url) { if (url) area.querySelector('[data-item="' + b.getAttribute('data-item-pick') + '"][data-ik="image"]').value = url; });
        });
      });
      A.$$('[data-rm-item]', area).forEach(function (b) {
        b.addEventListener('click', function () { b.closest('.block-card').remove(); });
      });
      var add = document.getElementById('addCarItem');
      if (add) add.addEventListener('click', function () {
        var wrap = add.parentNode;
        var idx = wrap.querySelectorAll('[data-item-pick]').length;
        var div = document.createElement('div');
        div.className = 'block-card';
        div.style.cssText = 'margin-top:8px;box-shadow:none';
        div.innerHTML = '<div class="block-head" style="padding:8px 12px"><span class="block-type">第 ' + (idx + 1) + ' 张</span></div><div style="padding:0 12px 12px"><div class="form-grid">' +
          '<div class="field"><label>图片</label><div class="row" style="flex-wrap:nowrap;gap:6px"><input data-item="' + idx + '" data-ik="image" value=""><button type="button" class="btn btn-ghost btn-sm" data-item-pick="' + idx + '">选择</button></div></div>' +
          '<div class="field"><label>标题</label><input data-item="' + idx + '" data-ik="title" value=""></div>' +
          '<div class="field full"><label>链接</label><input data-item="' + idx + '" data-ik="link" value=""></div></div></div>';
        wrap.insertBefore(div, add);
        div.querySelector('[data-item-pick]').addEventListener('click', function () {
          A.pickMedia({ type: 'image' }).then(function (url) { if (url) div.querySelector('[data-ik="image"]').value = url; });
        });
      });
    }

    function collectConfig(body, type) {
      var cfg = {};
      A.$$('[data-cfg]', body).forEach(function (el) {
        var k = el.getAttribute('data-cfg');
        cfg[k] = el.type === 'number' ? Number(el.value) : el.value;
      });
      if (type === 'carousel') {
        var items = [];
        var idxs = {};
        A.$$('[data-item]', body).forEach(function (el) {
          var i = el.getAttribute('data-item');
          idxs[i] = idxs[i] || {};
          idxs[i][el.getAttribute('data-ik')] = el.value;
        });
        Object.keys(idxs).forEach(function (k) { items.push(idxs[k]); });
        cfg.items = items.filter(function (it) { return it.image; });
      }
      return cfg;
    }

    var nb = document.getElementById('btnNewComp');
    if (nb) nb.addEventListener('click', function () { edit(null); });
    load();
  });

  /* =====================================================================
     表单与留言
     ===================================================================== */
  A.route('forms', function (params, root) {
    A.setHeader('表单 / 留言', '前台表单字段配置与留言查看');
    A.renderTopbarActions(A.can('forms', 'write') ? '<button class="btn btn-primary btn-sm" id="btnNewForm">+ 新建表单</button>' : '');

    var tab = 'forms';
    var body = document.createElement('div');
    root.innerHTML = '<div class="tabs"><button class="tab is-active" data-t="forms">表单配置</button><button class="tab" data-t="leads">留言（<span id="leadCount">-</span>）</button></div>';
    root.appendChild(body);

    A.$$('[data-t]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        tab = b.getAttribute('data-t');
        A.$$('[data-t]', root).forEach(function (x) { x.classList.toggle('is-active', x === b); });
        render();
      });
    });

    A.api('GET', '/api/submissions').then(function (r) {
      var el = document.getElementById('leadCount');
      if (el) el.textContent = r.items.filter(function (x) { return !x.is_read; }).length;
    });

    function render() {
      body.innerHTML = A.loading();
      if (tab === 'forms') renderForms();
      else renderLeads();
    }

    function renderForms() {
      A.api('GET', '/api/forms').then(function (r) {
        A.state.forms = r.items;
        body.innerHTML = '<div class="panel">' + A.table([
          { label: '表单名称', render: function (x) { return '<span class="cell-title">' + esc(x.name) + '</span><div class="cell-sub">#' + x.id + '</div>'; } },
          { label: '字段数', width: '90px', render: function (x) { var f = []; try { f = JSON.parse(x.fields || '[]'); } catch (e) {} return f.length; } },
          { label: '提交按钮', width: '120px', render: function (x) { return esc(x.submit_text); } },
          { label: '成功提示', render: function (x) { return '<span class="small muted">' + esc(x.success_text) + '</span>'; } },
          { label: '', cls: 'actions', render: function (x) { return A.can('forms', 'write') ? '<button class="link-btn" data-edit="' + x.id + '">编辑</button><button class="link-btn danger" data-del="' + x.id + '">删除</button>' : ''; } }
        ], r.items, { emptyTitle: '还没有表单' }) + '</div>';

        A.$$('[data-edit]', body).forEach(function (b) { b.addEventListener('click', function () { editForm(r.items.filter(function (x) { return String(x.id) === b.getAttribute('data-edit'); })[0]); }); });
        A.$$('[data-del]', body).forEach(function (b) {
          b.addEventListener('click', function () {
            A.confirm('删除表单会同时删除其留言，确定？', true).then(function (ok) {
              if (!ok) return;
              A.api('DELETE', '/api/forms/' + b.getAttribute('data-del')).then(function () { A.toast('已删除', 'ok'); renderForms(); }).catch(function (e) { A.toast(e.message, 'err'); });
            });
          });
        });
      });
    }

    function editForm(item) {
      var isNew = !item;
      item = item || { name: '', fields: [], submit_text: '提交', success_text: '提交成功，我们会尽快与您联系。' };
      var fields = [];
      try { fields = typeof item.fields === 'string' ? JSON.parse(item.fields) : (item.fields || []); } catch (e) { fields = []; }

      function rowsHtml() {
        return fields.map(function (f, i) {
          return '<div class="block-card" style="box-shadow:none;margin-bottom:8px"><div class="block-head" style="padding:8px 12px"><span class="block-type">字段 ' + (i + 1) + '</span><div class="block-tools"><button type="button" data-fup="' + i + '">↑</button><button type="button" data-fdel="' + i + '">✕</button></div></div>' +
            '<div style="padding:0 12px 12px"><div class="form-grid">' +
            '<div class="field"><label>字段 key</label><input data-fi="' + i + '" data-fk="key" value="' + esc(f.key || '') + '"></div>' +
            '<div class="field"><label>显示名称</label><input data-fi="' + i + '" data-fk="label" value="' + esc(f.label || '') + '"></div>' +
            '<div class="field"><label>类型</label><select data-fi="' + i + '" data-fk="type">' +
            ['text', 'tel', 'email', 'textarea', 'select'].map(function (t) { return '<option value="' + t + '"' + (f.type === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') +
            '</select></div>' +
            '<div class="field"><label>占位提示</label><input data-fi="' + i + '" data-fk="placeholder" value="' + esc(f.placeholder || '') + '"></div>' +
            '<div class="field"><label class="checkbox"><input type="checkbox" data-fi="' + i + '" data-fk="required" ' + (f.required ? 'checked' : '') + '> 必填</label></div>' +
            '</div></div></div>';
        }).join('');
      }

      var bodyEl = document.createElement('div');
      bodyEl.innerHTML = '<div class="form-grid">' +
        '<div class="field"><label>表单名称</label><input id="fmName" value="' + esc(item.name) + '"></div>' +
        '<div class="field"><label>提交按钮文字</label><input id="fmBtn" value="' + esc(item.submit_text) + '"></div>' +
        '<div class="field full"><label>提交成功提示</label><input id="fmOk" value="' + esc(item.success_text) + '"></div>' +
        '</div><div style="margin-top:16px"><div class="row" style="justify-content:space-between"><label style="font-size:12.5px;font-weight:600">字段</label><button type="button" class="btn btn-ghost btn-sm" id="addField">+ 添加字段</button></div><div id="fieldRows" class="drawer-body" style="margin-top:8px">' + rowsHtml() + '</div></div>';

      var m = A.modal({
        title: isNew ? '新建表单' : '编辑表单', wide: true, body: bodyEl,
        buttons: [
          { label: '取消' },
          {
            label: '保存', className: 'btn-primary', onClick: function (close) {
              var nameEl = bodyEl.querySelector('#fmName');
              if (!nameEl.value.trim()) { A.toast('请填写表单名称', 'err'); return false; }
              A.api(isNew ? 'POST' : 'PUT', isNew ? '/api/forms' : '/api/forms/' + item.id, {
                name: nameEl.value.trim(),
                submit_text: bodyEl.querySelector('#fmBtn').value,
                success_text: bodyEl.querySelector('#fmOk').value,
                fields: fields
              }).then(function () { close(); A.toast('已保存', 'ok'); renderForms(); }).catch(function (e) { A.toast(e.message, 'err'); });
            }
          }
        ]
      });

      bodyEl.addEventListener('input', function (e) {
        var i = e.target.getAttribute('data-fi');
        if (i === null) return;
        var k = e.target.getAttribute('data-fk');
        fields[Number(i)][k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      });
      bodyEl.addEventListener('click', function (e) {
        var up = e.target.getAttribute('data-fup');
        var del = e.target.getAttribute('data-fdel');
        if (up !== null) {
          var i = Number(up);
          if (i > 0) { fields.splice(i - 1, 0, fields.splice(i, 1)[0]); bodyEl.querySelector('#fieldRows').innerHTML = rowsHtml(); }
        }
        if (del !== null) {
          fields.splice(Number(del), 1);
          bodyEl.querySelector('#fieldRows').innerHTML = rowsHtml();
        }
        if (e.target.id === 'addField') {
          fields.push({ key: 'field' + (fields.length + 1), label: '新字段', type: 'text', required: false, placeholder: '' });
          bodyEl.querySelector('#fieldRows').innerHTML = rowsHtml();
        }
      });
    }

    function renderLeads() {
      A.api('GET', '/api/submissions').then(function (r) {
        body.innerHTML = '<div class="panel">' + A.table([
          { label: '留言人', render: function (x) { var d = {}; try { d = JSON.parse(x.data); } catch (e) {} return '<span class="cell-title">' + esc(d.name || '-') + '</span><div class="cell-sub">' + esc(d.company || '') + '</div>'; } },
          { label: '联系方式', render: function (x) { var d = {}; try { d = JSON.parse(x.data); } catch (e) {} return esc(d.phone || d.email || '-'); } },
          { label: '内容', render: function (x) { var d = {}; try { d = JSON.parse(x.data); } catch (e) {} return '<span class="small muted">' + esc((d.need || '').slice(0, 40)) + '</span>'; } },
          { label: '来源', width: '110px', render: function (x) { return '<span class="badge">' + esc(x.form_name || '表单#' + x.form_id) + '</span>'; } },
          { label: '状态', width: '80px', render: function (x) { return x.is_read ? '<span class="badge">已读</span>' : '<span class="badge warn">未读</span>'; } },
          { label: '时间', width: '140px', render: function (x) { return '<span class="small muted">' + esc(String(x.created_at).slice(0, 16).replace('T', ' ')) + '</span>'; } },
          { label: '', cls: 'actions', render: function (x) { return '<button class="link-btn" data-view="' + x.id + '">查看</button>' + (A.can('forms', 'write') ? '<button class="link-btn danger" data-del="' + x.id + '">删除</button>' : ''); } }
        ], r.items, { emptyTitle: '还没有留言', emptyDesc: '前台提交表单后会出现在这里' }) + '</div>';

        A.$$('[data-view]', body).forEach(function (b) {
          b.addEventListener('click', function () {
            var it = r.items.filter(function (x) { return String(x.id) === b.getAttribute('data-view'); })[0];
            var d = {};
            try { d = JSON.parse(it.data); } catch (e) {}
            var rows = Object.keys(d).map(function (k) { return '<div class="meta-row"><span>' + esc(k) + '</span><b>' + esc(d[k]) + '</b></div>'; }).join('');
            A.modal({
              title: '留言详情', body: '<div class="drawer-body">' + rows +
                '<div class="meta-row"><span>来源</span><b>' + esc(it.form_name || '-') + '</b></div>' +
                '<div class="meta-row"><span>IP</span><b>' + esc(it.ip) + '</b></div>' +
                '<div class="meta-row"><span>时间</span><b>' + esc(String(it.created_at).replace('T', ' ').slice(0, 19)) + '</b></div></div>',
              buttons: [{ label: '关闭' }]
            });
            if (!it.is_read && A.can('forms', 'write')) A.api('POST', '/api/submissions/' + it.id + '/read').then(function () { render(); });
          });
        });
        A.$$('[data-del]', body).forEach(function (b) {
          b.addEventListener('click', function () {
            A.confirm('删除这条留言？', true).then(function (ok) {
              if (!ok) return;
              A.api('DELETE', '/api/submissions/' + b.getAttribute('data-del')).then(function () { A.toast('已删除', 'ok'); renderLeads(); }).catch(function (e) { A.toast(e.message, 'err'); });
            });
          });
        });
      });
    }

    var nb = document.getElementById('btnNewForm');
    if (nb) nb.addEventListener('click', function () { editForm(null); });
    render();
  });

  /* =====================================================================
     管理员
     ===================================================================== */
  A.route('admins', function (params, root) {
    A.setHeader('管理员', '账号、密码与权限角色');
    A.renderTopbarActions(A.can('admins', 'write') ? '<button class="btn btn-primary btn-sm" id="btnNewAdmin">+ 新建管理员</button>' : '');

    function load() {
      A.api('GET', '/api/admins').then(function (r) {
        var roleMap = {};
        r.roles.forEach(function (x) { roleMap[x.key] = x.label; });
        root.innerHTML = '<div class="notice" style="margin-bottom:16px">选择预设角色后，可逐项调整该账号的查看与管理权限。权限变更会立即注销该账号的现有会话；超级管理员始终保留全部权限。</div>' +
          '<div class="panel">' + A.table([
            { label: '账号', render: function (x) { return '<span class="cell-title">' + esc(x.username) + '</span><div class="cell-sub">' + esc(x.display_name || '') + '</div>'; } },
            { label: '角色', width: '130px', render: function (x) { return '<span class="badge info">' + esc(roleMap[x.role] || x.role) + '</span>'; } },
            { label: '已授权模块', render: function (x) { return x.role === 'super' ? '全部模块' : x.permissions.read.map(function (key) { var module = r.modules.filter(function (m) { return m.key === key; })[0]; return module ? esc(module.label) : ''; }).filter(Boolean).join('、') || '无'; } },
            { label: '状态', width: '90px', render: function (x) { return x.status ? '<span class="badge ok">正常</span>' : '<span class="badge danger">停用</span>'; } },
            { label: '最后登录', width: '160px', render: function (x) { return '<span class="small muted">' + esc(x.last_login_at ? String(x.last_login_at).slice(0, 16).replace('T', ' ') : '从未登录') + '</span>'; } },
            {
              label: '', cls: 'actions', render: function (x) {
                if (!A.can('admins', 'write')) return '';
                return '<button class="link-btn" data-edit="' + x.id + '">编辑</button><button class="link-btn" data-pwd="' + x.id + '">重置密码</button>' +
                  (x.id === 1 ? '' : '<button class="link-btn danger" data-del="' + x.id + '">删除</button>');
              }
            }
          ], r.items) + '</div>';

        A.$$('[data-edit]', root).forEach(function (b) { b.addEventListener('click', function () { edit(r.items.filter(function (x) { return String(x.id) === b.getAttribute('data-edit'); })[0], r.roles, r.modules); }); });
        A.$$('[data-pwd]', root).forEach(function (b) {
          b.addEventListener('click', function () {
            var id = b.getAttribute('data-pwd');
            A.modal({
              title: '重置密码', body: '<div class="field"><label>新密码（至少 8 位）</label><input id="newPwd" type="text"></div><p class="small muted" style="margin-top:10px">重置后该账号的所有登录会话会立即失效。</p>',
              buttons: [{ label: '取消' }, {
                label: '确定重置', className: 'btn-primary', onClick: function (close, body) {
                  var v = body.querySelector('#newPwd').value;
                  if (v.length < 8) { A.toast('密码至少 8 位', 'err'); return false; }
                  A.api('PUT', '/api/admins/' + id, { password: v }).then(function () { close(); A.toast('密码已重置', 'ok'); }).catch(function (e) { A.toast(e.message, 'err'); });
                }
              }]
            });
          });
        });
        A.$$('[data-del]', root).forEach(function (b) {
          b.addEventListener('click', function () {
            A.confirm('删除该管理员账号？其登录会话会立即失效。', true).then(function (ok) {
              if (!ok) return;
              A.api('DELETE', '/api/admins/' + b.getAttribute('data-del')).then(function () { A.toast('已删除', 'ok'); load(); }).catch(function (e) { A.toast(e.message, 'err'); });
            });
          });
        });
      });
    }

    function edit(item, roles, modules) {
      var isNew = !item;
      item = item || { username: '', display_name: '', role: 'editor', status: 1 };
      var selectedRole = roles.filter(function (role) { return role.key === item.role; })[0] || roles[0];
      var selectedPermissions = item.permissions || { read: selectedRole.read, write: selectedRole.write };
      function permissionsHtml(permissions, roleKey) {
        return '<div class="panel full" style="grid-column:1/-1"><div class="panel-head"><h3>模块授权</h3></div><div class="panel-body">' +
          '<p class="small muted">' + (roleKey === 'super' ? '超级管理员始终拥有全部权限。' : '未勾选的模块不会显示在后台菜单中，直接访问对应页面或 API 也会被拒绝。管理权限包含查看权限。') + '</p>' +
          '<div class="table-wrap"><table class="table"><thead><tr><th>模块</th><th>查看</th><th>管理 / 修改</th></tr></thead><tbody>' +
          modules.map(function (module) {
            var read = permissions.read.indexOf(module.key) >= 0;
            var write = permissions.write.indexOf(module.key) >= 0;
            var restricted = roleKey === 'super' || module.key === 'admins';
            return '<tr><td>' + esc(module.label) + (module.key === 'admins' && roleKey !== 'super' ? '（超级管理员专属）' : '') + '</td><td><input type="checkbox" data-module-read="' + esc(module.key) + '"' + (read ? ' checked' : '') + (restricted ? ' disabled' : '') + '></td>' +
              '<td><input type="checkbox" data-module-write="' + esc(module.key) + '"' + (write ? ' checked' : '') + (!read || restricted ? ' disabled' : '') + '></td></tr>';
          }).join('') + '</tbody></table></div></div></div>';
      }
      A.modal({
        title: isNew ? '新建管理员' : '编辑管理员',
        wide: true,
        body: '<div class="form-grid">' +
          '<div class="field"><label>登录账号</label><input id="aUser" value="' + esc(item.username) + '" ' + (isNew ? '' : 'disabled') + '></div>' +
          '<div class="field"><label>显示名称</label><input id="aName" value="' + esc(item.display_name || '') + '"></div>' +
          (isNew ? '<div class="field"><label>初始密码（至少 8 位）</label><input id="aPwd" type="text"></div>' : '') +
          '<div class="field"><label>预设角色</label><select id="aRole">' + roles.map(function (role) {
            return '<option value="' + esc(role.key) + '"' + (item.role === role.key ? ' selected' : '') + '>' + esc(role.label) + '</option>';
          }).join('') + '</select></div>' +
          '<div class="field"><label class="checkbox"><input type="checkbox" id="aStatus" ' + (item.status ? 'checked' : '') + '> 允许登录</label></div>' +
          '<div id="aPermissions" style="grid-column:1/-1">' + permissionsHtml(selectedPermissions, item.role) + '</div></div>',
        buttons: [
          { label: '取消' },
          {
            label: '保存', className: 'btn-primary', onClick: function (close, body) {
              var roleKey = body.querySelector('#aRole').value;
              var payload = {
                display_name: body.querySelector('#aName').value,
                role: roleKey,
                status: body.querySelector('#aStatus').checked ? 1 : 0,
                permissions: {
                  read: A.$$('[data-module-read]:checked', body).map(function (el) { return el.getAttribute('data-module-read'); }),
                  write: A.$$('[data-module-write]:checked', body).map(function (el) { return el.getAttribute('data-module-write'); })
                }
              };
              if (isNew) {
                payload.username = body.querySelector('#aUser').value.trim();
                payload.password = body.querySelector('#aPwd').value;
              }
              var req = isNew ? A.api('POST', '/api/admins', payload) : A.api('PUT', '/api/admins/' + item.id, payload);
              req.then(function () { close(); A.toast('已保存', 'ok'); load(); }).catch(function (e) { A.toast(e.message, 'err'); });
            }
          }
        ]
      });
      var modalBody = document.querySelector('#modalRoot .modal-mask:last-child .modal-body');
      if (modalBody) {
        modalBody.addEventListener('change', function (event) {
          var target = event.target;
          if (target.id === 'aRole') {
            var role = roles.filter(function (entry) { return entry.key === target.value; })[0];
            var container = modalBody.querySelector('#aPermissions');
            container.innerHTML = permissionsHtml({ read: role.read.slice(), write: role.write.slice() }, role.key);
          } else if (target.hasAttribute('data-module-read')) {
            var moduleKey = target.getAttribute('data-module-read');
            var writeBox = modalBody.querySelector('[data-module-write="' + moduleKey + '"]');
            writeBox.disabled = !target.checked;
            if (!target.checked) writeBox.checked = false;
          } else if (target.hasAttribute('data-module-write') && target.checked) {
            var readBox = modalBody.querySelector('[data-module-read="' + target.getAttribute('data-module-write') + '"]');
            readBox.checked = true;
          }
        });
      }
    }

    var nb = document.getElementById('btnNewAdmin');
    if (nb) nb.addEventListener('click', function () {
      A.api('GET', '/api/admins').then(function (r) {
        edit(null, r.roles, r.modules);
      });
    });
    load();
  });

  /* =====================================================================
     系统设置
     ===================================================================== */
  A.route('settings', function (params, root) {
    A.setHeader('系统设置', '站点名称、Logo、SEO、域名与联系方式');
    A.renderTopbarActions('');
    var canWriteSettings = A.can('settings', 'write');

    A.api('GET', '/api/settings').then(function (r) {
      var s = r.settings || {};
      var rewardTiers = [];
      try { rewardTiers = JSON.parse(s.activation_reward_tiers || '[]'); } catch (error) {
        A.toast('积分奖励分档配置格式错误', 'err');
      }
      if (!Array.isArray(rewardTiers) || !rewardTiers.length) {
        rewardTiers = [
          { maxPoints: 100, minPercent: 20, maxPercent: 30 },
          { maxPoints: 500, minPercent: 30, maxPercent: 50 },
          { maxPoints: null, minPercent: 0, maxPercent: 0 }
        ];
      }
      function f(k, label, opts) {
        opts = opts || {};
        var v = s[k] == null ? '' : s[k];
        if (opts.type === 'textarea') return '<div class="field' + (opts.full ? ' full' : '') + '"><label>' + esc(label) + '</label><textarea data-s="' + k + '" rows="' + (opts.rows || 3) + '"' + (canWriteSettings ? '' : ' readonly') + '>' + esc(v) + '</textarea></div>';
        return '<div class="field' + (opts.full ? ' full' : '') + '"><label>' + esc(label) + '</label><input data-s="' + k + '" value="' + esc(v) + '"' + (canWriteSettings ? '' : ' readonly') + (opts.placeholder ? ' placeholder="' + esc(opts.placeholder) + '"' : '') + '>' + (opts.hint ? '<span class="hint">' + esc(opts.hint) + '</span>' : '') + '</div>';
      }
      function packageRow(platform, label, current, accept) {
        return '<div class="field full"><label>' + label + '</label><div class="row" style="gap:8px;align-items:center">' +
          (current
            ? '<a href="' + esc(current) + '" class="small" download>' + esc(current.split('/').pop()) + '</a>'
            : '<span class="small muted">尚未上传</span>') +
          (canWriteSettings
            ? '<input type="file" id="packageFile-' + platform + '" accept="' + accept + '" style="max-width:250px">' +
              '<button type="button" class="btn btn-ghost btn-sm" data-package-upload="' + platform + '">上传 / 替换</button>' +
              (current ? '<button type="button" class="btn btn-ghost btn-sm" data-package-delete="' + platform + '">移除</button>' : '')
            : '') +
          '</div><span class="hint">' + (platform === 'android' ? '仅支持 APK，最大 500 MB。' : '支持 EXE 或 MSI，最大 500 MB。') + '</span></div>';
      }
      function rewardTierRows() {
        return rewardTiers.map(function (tier, index) {
          return '<div class="form-grid reward-tier-row" data-reward-tier style="padding:12px 0;border-top:1px solid #eef1f6">' +
            '<div class="field"><label>积分上限（最后一档留空表示无上限）</label><input data-reward-max type="number" min="1" max="1000000" value="' +
            (tier.maxPoints === null ? '' : esc(tier.maxPoints)) + '"' + (canWriteSettings ? '' : ' readonly') + '></div>' +
            '<div class="field"><label>最低额外返还（%）</label><input data-reward-min type="number" min="0" max="100" value="' +
            esc(tier.minPercent) + '"' + (canWriteSettings ? '' : ' readonly') + '></div>' +
            '<div class="field"><label>最高额外返还（%）</label><input data-reward-max-percent type="number" min="0" max="100" value="' +
            esc(tier.maxPercent) + '"' + (canWriteSettings ? '' : ' readonly') + '></div>' +
            (canWriteSettings ? '<div class="field"><label>&nbsp;</label><button type="button" class="btn btn-ghost btn-sm" data-remove-reward-tier="' + index + '">移除分档</button></div>' : '') +
            '</div>';
        }).join('');
      }
      function readRewardTierRows() {
        return A.$$('[data-reward-tier]', root).map(function (row) {
          var maxValue = row.querySelector('[data-reward-max]').value.trim();
          return {
            maxPoints: maxValue === '' ? null : Number(maxValue),
            minPercent: Number(row.querySelector('[data-reward-min]').value),
            maxPercent: Number(row.querySelector('[data-reward-max-percent]').value)
          };
        });
      }
      root.innerHTML =
        '<div class="editor-layout"><div style="display:flex;flex-direction:column;gap:16px">' +
        '<div class="panel"><div class="panel-head"><h2>基本信息</h2></div><div class="panel-body form-grid">' +
        f('site_name', '网站名称') + f('site_full_name', '网站全名', { hint: '用于弹窗、页脚等正式场合' }) +
        f('site_slogan', '站点标语') +
        f('logo_text', 'Logo 文字') +
        '<div class="field"><label>Logo 图片地址</label><div class="row" style="flex-wrap:nowrap;gap:6px"><input data-s="logo_url" value="' + esc(s.logo_url || '') + '"' + (canWriteSettings ? '' : ' readonly') + '>' + (canWriteSettings ? '<button type="button" class="btn btn-ghost btn-sm" id="logoPick">选择</button>' : '') + '</div><span class="hint">留空则使用文字 Logo</span></div>' +
        f('domain', '站点域名', { placeholder: 'https://www.example.com' }) +
        f('theme_color', '主题色', { placeholder: '#1a56ff' }) +
        '</div></div>' +

        '<div class="panel"><div class="panel-head"><h2>SEO</h2></div><div class="panel-body form-grid">' +
        f('seo_title', '默认 SEO 标题', { full: true }) +
        f('seo_keywords', '关键词', { full: true, hint: '英文逗号分隔' }) +
        f('seo_description', '站点描述', { type: 'textarea', full: true, rows: 3 }) +
        '</div></div>' +

        '<div class="panel"><div class="panel-head"><h2>会员与四入口</h2></div><div class="panel-body form-grid">' +
        f('points_label', '积分名称', { hint: '例如：积分 / 成长值 / 云豆' }) +
        f('member_welcome_points', '注册赠送数量', { hint: '0 表示不赠送；积分只能在站内使用' }) +
        '<div class="field"><label>开放注册</label><select data-s="member_register_open"' + (canWriteSettings ? '' : ' disabled') + '>' +
        '<option value="1"' + (String(s.member_register_open || '1') === '1' ? ' selected' : '') + '>开放（访客可自行注册）</option>' +
        '<option value="0"' + (String(s.member_register_open || '1') === '0' ? ' selected' : '') + '>关闭（仅管理员开通）</option>' +
        '</select></div>' +
        f('support_url', '在线客服地址', { full: true, placeholder: 'https://你的客服系统地址' , hint: '填 https 链接，访客点击 Support 后会跳转到该地址' }) +
        f('live_url', '直播间地址', { full: true, placeholder: 'https://直播页地址', hint: '填 https 链接；会员点击 Live 后会跳转到此地址' }) +
        f('member_notice', '会员页提示语', { type: 'textarea', full: true, rows: 2, hint: '留空则前台不显示提示语' }) +
        '<div class="field full"><label>激活积分额外返还规则</label><p class="hint">按本次扣除总积分分档；上限递增且最后一档必须留空。返还包含原积分本金，并额外随机返还所设百分比（0–100%）。</p><div id="rewardTierRows">' +
        rewardTierRows() + '</div>' +
        (canWriteSettings ? '<button type="button" class="btn btn-ghost btn-sm" id="addRewardTier">+ 添加分档</button>' : '') + '</div>' +
        '</div></div>' +

        '<div class="panel"><div class="panel-head"><h2>IP 地区与国家白名单</h2></div><div class="panel-body form-grid">' +
        '<div class="field full"><label>GeoIP 数据库状态</label><span class="badge ' + (r.geoip && r.geoip.ready ? 'ok' : 'warn') + '">' +
        esc(r.geoip && r.geoip.message || '未检测到本地国家数据库') + '</span><span class="hint">需先运行 npm run geoip:update 获取本地离线库；访问者 IP 不会发送到定位服务。</span></div>' +
        '<div class="field full"><label>允许访问的国家代码</label><textarea data-s="geoip_allowed_countries" rows="2"' +
        (canWriteSettings ? '' : ' readonly') + ' placeholder="例如：US, CA, GB">' + esc(s.geoip_allowed_countries || '') +
        '</textarea><span class="hint">填写 ISO 3166-1 alpha-2 两位代码，以逗号或空格分隔。留空时不按国家告警；数据库识别出未列入白名单的国家后，访问记录和告警会标红并进入人工核查，不会自动封禁。</span></div>' +
        '</div></div>' +

        '<div class="panel"><div class="panel-head"><h2>前台软件下载横幅</h2></div><div class="panel-body form-grid">' +
        f('download_banner_title', '横幅标题', { full: true, hint: '留空时使用默认标题' }) +
        '<div class="field"><label>显示横幅</label><select data-s="download_banner_enabled"' + (canWriteSettings ? '' : ' disabled') + '>' +
        '<option value="1"' + (String(s.download_banner_enabled == null ? '1' : s.download_banner_enabled) === '1' ? ' selected' : '') + '>开启</option>' +
        '<option value="0"' + (String(s.download_banner_enabled) === '0' ? ' selected' : '') + '>关闭</option></select></div>' +
        packageRow('windows', 'Windows 安装包', s.download_windows_url, '.exe,.msi') +
        packageRow('android', 'Android 安装包', s.download_android_url, '.apk') +
        '<p class="small muted full">安装包存储在本站上传目录，并以附件方式提供下载。上传前请确认文件来源可信且已完成安全检查。</p>' +
        '</div></div>' +

        '<div class="panel"><div class="panel-head"><h2>联系方式与私密弹窗</h2></div><div class="panel-body form-grid">' +
        f('contact_address', '地址', { full: true, hint: '显示在页脚 Contact 一栏' }) +
        f('contact_modal_link_label', '页脚链接文案', { hint: '点击它打开弹窗，例如 Speak with a private advisor' }) +
        f('contact_modal_title', '弹窗标题') +
        f('contact_modal_lead', '弹窗引导语', { type: 'textarea', full: true, rows: 2 }) +
        f('contact_modal_body', '弹窗正文（可写 HTML，例如 <ul><li>条目</li></ul>）', { type: 'textarea', full: true, rows: 6 }) +
        f('contact_modal_note', '弹窗结尾语', { type: 'textarea', full: true, rows: 2 }) +
        f('contact_modal_link_url', '弹窗按钮链接', { full: true, placeholder: 'https://…', hint: '留空则弹窗不显示按钮；建议填预约/咨询表单地址' }) +
        f('footer_text', '页脚一句话', { full: true }) +
        f('copyright', '版权信息') + f('icp', '备案号') +
        '</div></div>' +
        '</div>' +

        '<div class="editor-aside"><div class="panel"><div class="panel-head"><h2>保存</h2></div><div class="aside-actions">' +
        (canWriteSettings ? '<button class="btn btn-primary" id="btnSaveSettings">保存设置</button>' : '<span class="small muted">当前账号仅可查看设置。</span>') +
        '<a class="btn btn-ghost" href="/" target="_blank" rel="noopener">查看前台效果</a>' +
        '</div><div style="padding:0 16px 16px"><p class="small muted">设置保存后立即生效，无需发布页面。域名用于生成 canonical 与 sitemap。</p></div></div>' +
        '<div class="panel"><div class="panel-head"><h2>SEO 预览</h2></div><div class="panel-body"><div style="border:1px solid #e4e7ec;border-radius:8px;padding:12px"><div style="color:#1a0dab;font-size:15px">' + esc(s.seo_title || '') + '</div><div style="color:#006621;font-size:12px;margin:2px 0">' + esc((s.domain || '') + '/') + '</div><div class="small muted">' + esc(s.seo_description || '') + '</div></div></div></div>' +
        '</div></div>';

      var pick = document.getElementById('logoPick');
      if (pick) pick.addEventListener('click', function () {
        A.pickMedia({ type: 'image' }).then(function (url) {
          if (url) root.querySelector('[data-s="logo_url"]').value = url;
        });
      });

      root.querySelectorAll('[data-package-upload]').forEach(function (button) {
        button.addEventListener('click', function () {
          var platform = button.getAttribute('data-package-upload');
          var input = document.getElementById('packageFile-' + platform);
          var file = input && input.files && input.files[0];
          if (!file) { A.toast('请先选择安装包文件', 'err'); return; }
          var expected = platform === 'android' ? /\.apk$/i : /\.(exe|msi)$/i;
          if (!expected.test(file.name)) { A.toast('文件扩展名与目标平台不匹配', 'err'); return; }
          var form = new FormData();
          form.append('package', file);
          button.disabled = true;
          A.api('POST', '/api/downloads/' + platform, form).then(function () {
            A.toast('安装包已上传并生效', 'ok');
            A.render();
          }).catch(function (error) {
            A.toast(error.message, 'err');
            button.disabled = false;
          });
        });
      });
      root.querySelectorAll('[data-package-delete]').forEach(function (button) {
        button.addEventListener('click', function () {
          var platform = button.getAttribute('data-package-delete');
          A.confirm('移除当前 ' + (platform === 'android' ? 'Android' : 'Windows') + ' 安装包？前台将不再显示该下载按钮。', true).then(function (confirmed) {
            if (!confirmed) return;
            A.api('DELETE', '/api/downloads/' + platform).then(function () {
              A.toast('安装包已移除', 'ok');
              A.render();
            }).catch(function (error) { A.toast(error.message, 'err'); });
          });
        });
      });

      var btn = document.getElementById('btnSaveSettings');
      if (btn) btn.addEventListener('click', function () {
        var payload = {};
        A.$$('[data-s]', root).forEach(function (el) { payload[el.getAttribute('data-s')] = el.value; });
        payload.activation_reward_tiers = A.$$('[data-reward-tier]', root).map(function (row) {
          var maxValue = row.querySelector('[data-reward-max]').value.trim();
          return {
            maxPoints: maxValue === '' ? null : Number(maxValue),
            minPercent: Number(row.querySelector('[data-reward-min]').value),
            maxPercent: Number(row.querySelector('[data-reward-max-percent]').value)
          };
        });
        A.api('PUT', '/api/settings', payload).then(function (res) {
          A.state.settings = res.settings;
          document.getElementById('brandName').textContent = res.settings.site_name;
          A.toast('设置已保存', 'ok');
        }).catch(function (e) { A.toast(e.message, 'err'); });
      });
      var rewardRows = document.getElementById('rewardTierRows');
      if (rewardRows && canWriteSettings) {
        rewardRows.addEventListener('click', function (event) {
          var remove = event.target.closest('[data-remove-reward-tier]');
          if (!remove) return;
          if (rewardTiers.length <= 1) { A.toast('至少保留一个奖励分档', 'err'); return; }
          rewardTiers = readRewardTierRows();
          var index = Number(remove.getAttribute('data-remove-reward-tier'));
          rewardTiers.splice(index, 1);
          if (index === rewardTiers.length) rewardTiers[rewardTiers.length - 1].maxPoints = null;
          rewardRows.innerHTML = rewardTierRows();
        });
        document.getElementById('addRewardTier').addEventListener('click', function () {
          rewardTiers = readRewardTierRows();
          var last = rewardTiers[rewardTiers.length - 1];
          if (last.maxPoints !== null) { A.toast('最后一档需留空作为无上限分档', 'err'); return; }
          var previousLimit = rewardTiers.length > 1 ? Number(rewardTiers[rewardTiers.length - 2].maxPoints) : 0;
          last.maxPoints = Math.max(1000, previousLimit + 1);
          rewardTiers.push({ maxPoints: null, minPercent: 0, maxPercent: 0 });
          rewardRows.innerHTML = rewardTierRows();
        });
      }
    });
  });

  /* =====================================================================
     操作日志
     ===================================================================== */
  A.route('audit', function (params, root) {
    A.setHeader('操作日志', '后台关键操作留痕');
    A.renderTopbarActions('');
    A.api('GET', '/api/audit?limit=200').then(function (r) {
      root.innerHTML = '<div class="panel">' + A.table([
        { label: '时间', width: '160px', render: function (x) { return '<span class="small muted">' + esc(String(x.created_at).slice(0, 19).replace('T', ' ')) + '</span>'; } },
        { label: '操作人', width: '120px', render: function (x) { return '<span class="cell-title">' + esc(x.username || 'system') + '</span>'; } },
        { label: '动作', width: '140px', render: function (x) { return '<span class="badge">' + esc(x.action) + '</span>'; } },
        { label: '对象', width: '120px', render: function (x) { return '<span class="small">' + esc(x.target) + '</span>'; } },
        { label: '详情', render: function (x) { return '<span class="small muted">' + esc(x.detail) + '</span>'; } },
        { label: 'IP', width: '130px', render: function (x) { return '<span class="small muted">' + esc(x.ip) + '</span>'; } }
      ], r.items, { emptyTitle: '暂无日志' }) + '</div>';
    });
  });
})();