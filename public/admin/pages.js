/* 友见 CMS · 工作台 / 页面编辑 / 栏目 / 发布 */
(function () {
  'use strict';
  var A = window.Admin;
  var esc = A.esc;

  /* =====================================================================
     区块定义（字段驱动，渲染器与前台 lib/site.js 一一对应）
     ===================================================================== */
  function colOptions() {
    return (A.state.columns || []).map(function (c) { return { value: c.slug, label: c.name + '（' + c.slug + '）' }; });
  }
  function formOptions() {
    return (A.state.forms || []).map(function (f) { return { value: String(f.id), label: f.name }; });
  }

  var BLOCKS = [
    {
      type: 'hero', label: '首屏横幅', icon: '▭',
      fields: [
        { k: 'title', label: '主标题', full: true },
        { k: 'subtitle', label: '副标题', type: 'textarea' },
        { k: 'image', label: '背景图', type: 'image' },
        { k: 'overlay', label: '遮罩透明度（0-1）', type: 'number', step: '0.05', default: 0.55 },
        { k: 'align', label: '对齐', type: 'select', options: [{ value: 'left', label: '左对齐' }, { value: 'center', label: '居中' }], default: 'left' },
        { k: 'height', label: '高度', type: 'select', options: [{ value: 'large', label: '大' }, { value: 'medium', label: '中' }, { value: 'small', label: '小' }], default: 'large' },
        {
          k: 'buttons', label: '按钮', type: 'list', itemLabel: '按钮', fields: [
            { k: 'label', label: '文字' }, { k: 'url', label: '链接' },
            { k: 'target', label: '打开方式', type: 'select', options: [{ value: '_self', label: '当前窗口' }, { value: '_blank', label: '新窗口' }] },
            { k: 'variant', label: '样式', type: 'select', options: [{ value: 'primary', label: '主按钮' }, { value: 'ghost', label: '透明按钮' }] }
          ]
        }
      ]
    },
    {
      type: 'banner', label: 'Banner 轮播',
      fields: [],
      note: '使用「首页 Banner」模块中排序靠前、且可见的横幅，无需在此重复填写。'
    },
    {
      type: 'heading', label: '标题段落', icon: 'H',
      fields: [
        { k: 'title', label: '标题', full: true },
        { k: 'subtitle', label: '说明文字', type: 'textarea' },
        { k: 'align', label: '对齐', type: 'select', options: [{ value: 'left', label: '左对齐' }, { value: 'center', label: '居中' }], default: 'left' }
      ]
    },
    {
      type: 'richText', label: '富文本', icon: '¶',
      fields: [{ k: 'html', label: '正文 HTML', type: 'html', full: true }]
    },
    {
      type: 'cards', label: '卡片组', icon: '▦',
      fields: [
        { k: 'title', label: '区块标题' },
        { k: 'subtitle', label: '区块说明' },
        { k: 'columns', label: '每行数量', type: 'select', options: [{ value: '2', label: '2 列' }, { value: '3', label: '3 列' }, { value: '4', label: '4 列' }], default: '3' },
        {
          k: 'items', label: '卡片', type: 'list', itemLabel: '卡片', fields: [
            { k: 'image', label: '图片', type: 'image' }, { k: 'title', label: '标题' },
            { k: 'desc', label: '描述', type: 'textarea' }, { k: 'link', label: '链接' }, { k: 'linkText', label: '链接文字' }
          ]
        }
      ]
    },
    {
      type: 'grid', label: '入口宫格', icon: '⊞',
      fields: [
        { k: 'title', label: '区块标题' }, { k: 'subtitle', label: '区块说明' },
        { k: 'columns', label: '每行数量', type: 'select', options: [{ value: '2', label: '2 列' }, { value: '3', label: '3 列' }, { value: '4', label: '4 列' }], default: '4' },
        {
          k: 'items', label: '入口', type: 'list', itemLabel: '入口', fields: [
            { k: 'icon', label: '图标（图片地址或一个 emoji）' },
            { k: 'title', label: '名称' },
            { k: 'desc', label: '说明' },
            { k: 'link', label: '跳转地址', hint: '如 /account、/support、/live、/p/news' },
            { k: 'badge', label: '角标文字（可留空）' }
          ]
        }
      ]
    },
    {
      type: 'imageText', label: '图文分栏', icon: '▤',
      fields: [
        { k: 'title', label: '标题', full: true },
        { k: 'html', label: '正文 HTML', type: 'html' },
        { k: 'image', label: '图片', type: 'image' },
        { k: 'side', label: '图片位置', type: 'select', options: [{ value: 'right', label: '右侧' }, { value: 'left', label: '左侧' }], default: 'right' },
        { k: 'buttonLabel', label: '按钮文字' },
        { k: 'buttonUrl', label: '按钮链接' }
      ]
    },
    {
      type: 'stats', label: '数据指标', icon: '№',
      fields: [{
        k: 'items', label: '指标', type: 'list', itemLabel: '指标', fields: [
          { k: 'value', label: '数值' }, { k: 'label', label: '说明' }
        ]
      }]
    },
    {
      type: 'gallery', label: '图片画廊', icon: '▩',
      fields: [
        { k: 'title', label: '标题', full: true },
        {
          k: 'images', label: '图片', type: 'list', itemLabel: '图片', fields: [
            { k: 'url', label: '图片', type: 'image' }, { k: 'alt', label: '替代文字' }
          ]
        }
      ]
    },
    {
      type: 'video', label: '视频', icon: '▶',
      fields: [
        { k: 'title', label: '标题' }, { k: 'desc', label: '说明' },
        { k: 'url', label: '视频文件', type: 'video' }, { k: 'cover', label: '封面图', type: 'image' },
        { k: 'autoplay', label: '自动播放', type: 'checkbox', checkboxLabel: '进入视口自动播放' },
        { k: 'loop', label: '循环', type: 'checkbox', checkboxLabel: '循环播放' },
        { k: 'muted', label: '静音', type: 'checkbox', checkboxLabel: '默认静音' }
      ]
    },
    {
      type: 'newsList', label: '文章列表', icon: '≡',
      fields: [
        { k: 'title', label: '区块标题' }, { k: 'subtitle', label: '区块说明' },
        { k: 'columnSlug', label: '栏目', type: 'select', options: colOptions, default: 'news' },
        { k: 'limit', label: '显示数量', type: 'number', default: 3 }
      ]
    },
    {
      type: 'contact', label: '联系方式', icon: '☎',
      fields: [
        { k: 'address', label: '地址', full: true }, { k: 'phone', label: '电话' },
        { k: 'email', label: '邮箱' }, { k: 'hours', label: '工作时间' }
      ]
    },
    {
      type: 'form', label: '表单', icon: '✉',
      fields: [
        { k: 'formId', label: '表单', type: 'select', options: formOptions, default: '1' },
        { k: 'title', label: '标题' }, { k: 'desc', label: '说明' }
      ]
    },
    {
      type: 'buttons', label: '按钮组', icon: '⊕',
      fields: [{
        k: 'items', label: '按钮', type: 'list', itemLabel: '按钮', fields: [
          { k: 'label', label: '文字' }, { k: 'url', label: '链接' },
          { k: 'target', label: '打开方式', type: 'select', options: [{ value: '_self', label: '当前窗口' }, { value: '_blank', label: '新窗口' }] },
          { k: 'variant', label: '样式', type: 'select', options: [{ value: 'primary', label: '主按钮' }, { value: 'ghost', label: '透明按钮' }] }
        ]
      }]
    },
    {
      type: 'carousel', label: '轮播图', icon: '⇄',
      fields: [
        { k: 'interval', label: '切换间隔（秒）', type: 'number', default: 5 },
        {
          k: 'items', label: '轮播项', type: 'list', itemLabel: '图片', fields: [
            { k: 'image', label: '图片', type: 'image' }, { k: 'title', label: '标题' }, { k: 'link', label: '链接' }
          ]
        }
      ]
    }
  ];

  function blockDef(type) {
    for (var i = 0; i < BLOCKS.length; i++) if (BLOCKS[i].type === type) return BLOCKS[i];
    return null;
  }

  function resolveOptions(field) {
    if (typeof field.options === 'function') return field.options();
    return field.options || [];
  }

  /* =====================================================================
     工作台
     ===================================================================== */
  A.route('dashboard', function (params, root) {
    A.setHeader('工作台', '站点运行概览');
    A.renderTopbarActions('<a class="btn btn-ghost btn-sm" href="/" target="_blank" rel="noopener">打开前台 ↗</a>');
    A.api('GET', '/api/stats').then(function (r) {
      var c = r.counts;
      var cards = [];
      if (A.can('pages')) {
        cards.push({ label: '页面总数', value: c.pages, foot: c.published + ' 个已发布' });
        cards.push({ label: '待发布变更', value: c.drafts, foot: c.drafts ? '建议尽快发布' : '内容已同步' });
      }
      if (A.can('members')) cards.push({ label: '会员', value: c.members, foot: c.members_active + ' 个正常 · 活跃值 ' + c.points_total });
      if (A.can('forms')) cards.push({ label: '表单留言', value: c.leads, foot: c.unread ? c.unread + ' 条未读' : '全部已读' });
      var html = '<div class="stat-grid">' + cards.map(function (x) {
        return '<div class="stat-card"><div class="label">' + esc(x.label) + '</div><div class="value">' + x.value + '</div><div class="foot">' + esc(x.foot) + '</div></div>';
      }).join('') + '</div>';

      html += '<div class="dash-grid">';
      var quick = [];
      if (A.can('pages', 'write')) quick.push('<button class="quick-card" data-go="#/pages/new"><b>新建页面</b><span>空白页，自由编排区块</span></button>');
      if (A.can('media', 'write')) quick.push('<button class="quick-card" data-go="#/media"><b>上传图片 / 视频</b><span>用于横幅、卡片与视频区块</span></button>');
      if (A.can('banners', 'write')) quick.push('<button class="quick-card" data-go="#/banners"><b>更换首页横幅</b><span>Banner 图文与排序</span></button>');
      if (A.can('publish', 'write')) quick.push('<button class="quick-card" data-go="#/publish"><b>发布与回滚</b><span>草稿确认后再对外生效</span></button>');
      if (quick.length || A.can('pages')) {
        html += '<div class="panel">';
        if (quick.length) {
          html += '<div class="panel-head"><h2>快速开始</h2>' + (A.can('pages') ? '<a class="link-btn" href="#/pages">全部页面</a>' : '') + '</div><div class="quick-grid">' + quick.join('') + '</div>';
        }
        if (A.can('pages')) {
          html += '<div class="panel-head" style="border-top:1px solid #e4e7ec"><h2>最近编辑</h2></div>' +
            '<div class="table-wrap"><table class="table"><tbody>' +
            (r.recent.length ? r.recent.map(function (p) {
              return '<tr><td><a class="cell-title" href="#/pages/' + p.id + '">' + esc(p.title) + '</a><div class="cell-sub">/' + esc(p.slug) + '</div></td>' +
                '<td style="width:90px">' + (p.status === 'published' ? '<span class="badge ok">已发布</span>' : p.status === 'offline' ? '<span class="badge">已下线</span>' : '<span class="badge warn">草稿</span>') + '</td>' +
                '<td class="small muted" style="width:130px">' + esc(String(p.updated_at || '').slice(0, 16).replace('T', ' ')) + '</td></tr>';
            }).join('') : '<tr><td class="muted">暂无页面</td></tr>') + '</tbody></table></div>';
        }
        html += '</div>';
      }

      var right = '';
      if (A.can('forms')) {
        right += '<div class="panel"><div class="panel-head"><h2>最新留言</h2><a class="link-btn" href="#/forms">查看全部</a></div><div class="panel-body" style="padding:8px 20px 16px">' +
        (r.leads.length ? '<ul class="timeline">' + r.leads.map(function (l) {
          var d = {};
          try { d = JSON.parse(l.data); } catch (e) {}
          return '<li><span class="dot"></span><div><b>' + esc(d.name || '访客') + '</b> · ' + esc(d.phone || '未留电话') + '<div class="small muted">' + esc(d.need || l.form_name || '') + '</div></div><time>' + esc(String(l.created_at).slice(5, 16).replace('T', ' ')) + '</time></li>';
        }).join('') + '</ul>' : '<p class="muted small">还没有收到留言</p>') + '</div></div>';
      }

      if (A.can('publish') || A.can('audit')) right += '<div class="panel"><div class="panel-head"><h2>发布记录</h2>' + (A.can('publish') ? '<a class="link-btn" href="#/publish">发布中心</a>' : '') + '</div><div class="panel-body" style="padding:8px 20px 16px">' +
        (r.publishLog.length ? '<ul class="timeline">' + r.publishLog.map(function (l) {
          return '<li><span class="dot"></span><div><b>' + esc(l.note || l.kind) + '</b><div class="small muted">' + esc(l.username || 'system') + '</div></div><time>' + esc(String(l.created_at).slice(5, 16).replace('T', ' ')) + '</time></li>';
        }).join('') + '</ul>' : '<p class="muted small">暂无发布记录</p>') + '</div></div>';
      if (right) html += '<div style="display:flex;flex-direction:column;gap:16px">' + right + '</div>';
      html += '</div>';

      root.innerHTML = html;
      A.$$('[data-go]', root).forEach(function (el) {
        el.addEventListener('click', function () { location.hash = el.getAttribute('data-go'); });
      });
    }).catch(function (e) {
      root.innerHTML = '<div class="panel"><div class="panel-body">' + esc(e.message) + '</div></div>';
    });
  });

  /* =====================================================================
     页面列表
     ===================================================================== */
  var pageFilter = { q: '', column: '', status: '' };

  A.route('pages', function (params, root) {
    if (params && params[0] === 'new') {
      if (!A.can('pages', 'write')) { A.setHeader('无权操作', '当前账号没有页面管理权限'); root.innerHTML = A.empty('未授权', '请联系超级管理员调整账号权限'); return; }
      newPage(); return;
    }
    if (params && params[0]) {
      if (!A.can('pages', 'write')) { A.setHeader('无权操作', '当前账号没有页面编辑权限'); root.innerHTML = A.empty('未授权', '请联系超级管理员调整账号权限'); return; }
      openEditor(params[0], root); return;
    }

    A.setHeader('页面管理', '新建、编辑、发布与下线页面');
    A.renderTopbarActions(A.can('pages', 'write') ? '<button class="btn btn-primary btn-sm" id="btnNewPage">+ 新建页面</button>' : '');
    var btn = document.getElementById('btnNewPage');
    if (btn) btn.addEventListener('click', newPage);

    Promise.all([A.api('GET', '/api/columns'), A.api('GET', '/api/pages')]).then(function (res) {
      A.state.columns = res[0].items;
      renderList(res[1].items);
    });

    function renderList(items) {
      root.innerHTML =
        '<div class="toolbar">' +
        '<input class="search-input" id="pageSearch" placeholder="搜索标题 / 路径" value="' + esc(pageFilter.q) + '">' +
        '<select class="search-input" id="pageCol" style="width:160px"><option value="">全部栏目</option>' +
        (A.state.columns || []).map(function (c) { return '<option value="' + c.id + '"' + (String(pageFilter.column) === String(c.id) ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select>' +
        '<select class="search-input" id="pageStatus" style="width:140px">' +
        ['', 'published', 'draft', 'offline'].map(function (s) {
          var labels = { '': '全部状态', published: '已发布', draft: '草稿', offline: '已下线' };
          return '<option value="' + s + '"' + (pageFilter.status === s ? ' selected' : '') + '>' + labels[s] + '</option>';
        }).join('') + '</select>' +
        '<span class="grow"></span><span class="small muted">共 ' + items.length + ' 个页面</span></div>' +
        '<div class="panel">' + A.table([
          {
            label: '页面', render: function (r) {
              return '<a class="cell-title" href="#/pages/' + r.id + '">' + esc(r.title) + (r.is_home ? ' <span class="badge info">首页</span>' : '') + '</a><div class="cell-sub">/' + (r.slug === 'home' ? '' : 'p/' + esc(r.slug)) + '</div>';
            }
          },
          { label: '栏目', width: '120px', render: function (r) { return esc(r.column_name || '未分类'); } },
          {
            label: '状态', width: '150px', render: function (r) {
              var s = r.status === 'published' ? '<span class="badge ok">已发布</span>' : r.status === 'offline' ? '<span class="badge">已下线</span>' : '<span class="badge warn">草稿</span>';
              if (r.has_draft_changes && r.status === 'published') s += ' <span class="badge warn">有未发布修改</span>';
              return s;
            }
          },
          { label: '更新时间', width: '150px', render: function (r) { return '<span class="small muted">' + esc(String(r.updated_at || '').slice(0, 16).replace('T', ' ')) + '</span>'; } },
          {
            label: '', cls: 'actions', render: function (r) {
              var acts = '';
              if (A.can('pages', 'write')) acts += '<a class="link-btn" href="#/pages/' + r.id + '">编辑</a>';
              if (A.can('publish')) acts += '<a class="link-btn" href="/preview/p/' + r.id + '" target="_blank" rel="noopener">预览</a>';
              if (A.can('publish', 'write')) acts += '<button class="link-btn" data-publish="' + r.id + '">发布</button>';
              if (A.can('pages', 'write')) acts += '<button class="link-btn danger" data-del="' + r.id + '">删除</button>';
              return acts;
            }
          }
        ], items, { emptyTitle: '还没有页面', emptyDesc: '点击右上角「新建页面」开始搭建', }) + '</div>';

      var timer;
      A.$('#pageSearch', root).addEventListener('input', function (e) {
        clearTimeout(timer);
        var v = e.target.value;
        timer = setTimeout(function () { pageFilter.q = v; reload(); }, 300);
      });
      A.$('#pageCol', root).addEventListener('change', function (e) { pageFilter.column = e.target.value; reload(); });
      A.$('#pageStatus', root).addEventListener('change', function (e) { pageFilter.status = e.target.value; reload(); });

      A.$$('[data-publish]', root).forEach(function (b) {
        b.addEventListener('click', function () {
          var id = b.getAttribute('data-publish');
          A.api('POST', '/api/pages/' + id + '/publish').then(function () { A.toast('已发布到前台', 'ok'); reload(); }).catch(function (e) { A.toast(e.message, 'err'); });
        });
      });
      A.$$('[data-del]', root).forEach(function (b) {
        b.addEventListener('click', function () {
          var id = b.getAttribute('data-del');
          A.confirm('删除后该页面的历史版本也会一并删除，且不可恢复。确定删除吗？', true).then(function (ok) {
            if (!ok) return;
            A.api('DELETE', '/api/pages/' + id).then(function () { A.toast('已删除', 'ok'); reload(); }).catch(function (e) { A.toast(e.message, 'err'); });
          });
        });
      });
    }

    function reload() {
      var qs = [];
      if (pageFilter.q) qs.push('q=' + encodeURIComponent(pageFilter.q));
      if (pageFilter.column) qs.push('column=' + pageFilter.column);
      if (pageFilter.status) qs.push('status=' + pageFilter.status);
      A.api('GET', '/api/pages' + (qs.length ? '?' + qs.join('&') : '')).then(function (r) { renderList(r.items); });
    }
  });

  function newPage() {
    A.modal({
      title: '新建页面',
      body: '<div class="form-grid">' +
        '<div class="field full"><label>页面标题</label><input id="npTitle" placeholder="例如：服务支持"></div>' +
        '<div class="field"><label>路径（可选）</label><input id="npSlug" placeholder="support，留空自动生成"></div>' +
        '<div class="field"><label>所属栏目</label><select id="npCol"><option value="">未分类</option>' +
        (A.state.columns || []).map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + '</option>'; }).join('') + '</select></div>' +
        '</div><p class="small muted" style="margin-top:12px">创建后进入编辑器，可自由添加横幅、图文、视频、卡片等区块。</p>',
      buttons: [
        { label: '取消' },
        {
          label: '创建并编辑', className: 'btn-primary', keepOpen: true, onClick: function (close, body) {
            var title = body.querySelector('#npTitle').value.trim();
            if (!title) { A.toast('请填写页面标题', 'err'); return false; }
            A.api('POST', '/api/pages', {
              title: title,
              slug: body.querySelector('#npSlug').value.trim(),
              column_id: body.querySelector('#npCol').value || null
            }).then(function (r) {
              close();
              A.toast('已创建', 'ok');
              location.hash = '#/pages/' + r.id;
            }).catch(function (e) { A.toast(e.message, 'err'); });
            return false;
          }
        }
      ]
    });
  }

  /* =====================================================================
     页面编辑器
     ===================================================================== */
  function openEditor(id, root) {
    A.api('GET', '/api/pages/' + id).then(function (r) {
      if (!A.state.columns.length) return A.reloadMeta().then(function () { return r; });
      return r;
    }).then(function (r) {
      var page = r.item;
      var revisions = r.revisions;
      var blocks = [];
      try { blocks = JSON.parse(page.blocks || '[]'); } catch (e) { blocks = []; }
      var dirty = false;
      var writable = A.can('pages', 'write');

      A.setHeader('编辑：' + page.title, '区块可视化编辑 · 保存草稿后需发布才对外生效');
      A.renderTopbarActions('<a class="btn btn-ghost btn-sm" href="#/pages">← 返回列表</a>');

      var statusHtml = page.status === 'published'
        ? (JSON.stringify(blocks) !== (page.published_blocks || '[]') ? '<span class="badge warn">已发布 · 有未发布修改</span>' : '<span class="badge ok">已发布</span>')
        : page.status === 'offline' ? '<span class="badge">已下线</span>' : '<span class="badge warn">草稿未发布</span>';

      root.innerHTML =
        '<div class="editor-layout">' +
        '<div>' +
        '<div class="panel" style="margin-bottom:14px"><div class="panel-head"><h2>页面区块</h2><div class="row">' + statusHtml + '</div></div>' +
        '<div class="panel-body" style="padding:16px"><div class="block-list" id="blockList"></div></div></div>' +
        '<div class="panel"><div class="panel-head"><h2>添加区块</h2><span class="small muted">点击插入到页面末尾</span></div><div class="add-block" id="addBlock"></div></div>' +
        '</div>' +

        '<div class="editor-aside">' +
        '<div class="panel"><div class="panel-head"><h2>操作</h2></div><div class="aside-actions">' +
        '<button class="btn btn-primary" id="btnSave"' + (writable ? '' : ' disabled') + '>保存草稿</button>' +
        '<button class="btn btn-ghost" id="btnPreview">预览草稿</button>' +
        '<button class="btn btn-ghost" id="btnPublish"' + (A.can('publish', 'write') ? '' : ' disabled') + '>发布到前台</button>' +
        (A.can('publish', 'write') ? '<button class="btn btn-ghost" id="btnOffline">下线此页</button>' : '') +
        '<button class="btn btn-ghost" id="btnRevisions">版本历史（' + revisions.length + '）</button>' +
        '</div><div style="padding:0 16px 14px">' +
        '<div class="meta-row"><span>页面 ID</span><b>#' + page.id + '</b></div>' +
        '<div class="meta-row"><span>最后发布</span><b>' + esc(page.published_at ? String(page.published_at).slice(0, 10) : '未发布') + '</b></div>' +
        '<div class="meta-row"><span>前台地址</span><b>/' + (page.slug === 'home' ? '' : 'p/' + esc(page.slug)) + '</b></div>' +
        '</div></div>' +

        '<div class="panel"><div class="panel-head"><h2>基础信息</h2></div><div class="panel-body" style="display:grid;gap:12px" id="baseInfo">' +
        '<div class="field"><label>页面标题</label><input data-base="title" value="' + esc(page.title) + '"></div>' +
        '<div class="field"><label>路径 slug</label><input data-base="slug" value="' + esc(page.slug) + '"><span class="hint">仅字母、数字、短横线</span></div>' +
        '<div class="field"><label>所属栏目</label><select data-base="column_id"><option value="">未分类</option>' +
        (A.state.columns || []).map(function (c) { return '<option value="' + c.id + '"' + (String(page.column_id) === String(c.id) ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>摘要</label><textarea data-base="summary" rows="3">' + esc(page.summary || '') + '</textarea></div>' +
        '<div class="field"><label>封面图</label><input data-base="cover_url" value="' + esc(page.cover_url || '') + '" placeholder="/uploads/..."></div>' +
        '</div></div>' +

        '<div class="panel"><div class="panel-head"><h2>SEO</h2></div><div class="panel-body" style="display:grid;gap:12px">' +
        '<div class="field"><label>SEO 标题</label><input data-base="seo_title" value="' + esc(page.seo_title || '') + '"></div>' +
        '<div class="field"><label>关键词</label><input data-base="seo_keywords" value="' + esc(page.seo_keywords || '') + '"></div>' +
        '<div class="field"><label>描述</label><textarea data-base="seo_desc" rows="3">' + esc(page.seo_desc || '') + '</textarea></div>' +
        '</div></div>' +
        '</div></div>';

      var listEl = A.$('#blockList', root);

      /* ---- render blocks ---- */
      function fieldHtml(spec, values, bi, listKey, li) {
        var v = values || {};
        var attr = ' data-bi="' + bi + '"' + (listKey ? ' data-list="' + esc(listKey) + '" data-li="' + li + '"' : '');
        var key = listKey ? 'data-lk="' + esc(spec.k) + '"' : 'data-k="' + esc(spec.k) + '"';
        var t = spec.type || 'text';
        var label = '<label>' + esc(spec.label) + '</label>';
        if (t === 'textarea') {
          return '<div class="field' + (spec.full ? ' full' : '') + '">' + label + '<textarea rows="2" ' + attr + ' ' + key + '>' + esc(v[spec.k] || '') + '</textarea></div>';
        }
        if (t === 'html') {
          return '<div class="field full">' + label + '<textarea rows="' + (spec.rows || 7) + '" ' + attr + ' ' + key + '>' + esc(v[spec.k] || '') + '</textarea><span class="hint">支持 p / h2 / h3 / ul / li / strong / a / img</span></div>';
        }
        if (t === 'select') {
          var opts = resolveOptions(spec);
          return '<div class="field">' + label + '<select ' + attr + ' ' + key + '>' + opts.map(function (o) {
            return '<option value="' + esc(o.value) + '"' + (String(o.value) === String(v[spec.k]) ? ' selected' : '') + '>' + esc(o.label) + '</option>';
          }).join('') + '</select></div>';
        }
        if (t === 'number') {
          return '<div class="field">' + label + '<input type="number" step="' + (spec.step || '1') + '" ' + attr + ' ' + key + ' value="' + esc(v[spec.k] != null ? v[spec.k] : '') + '"></div>';
        }
        if (t === 'checkbox') {
          return '<div class="field"><label class="checkbox"><input type="checkbox" ' + attr + ' ' + key + ' ' + (v[spec.k] ? 'checked' : '') + '> ' + esc(spec.checkboxLabel || spec.label) + '</label></div>';
        }
        if (t === 'image' || t === 'video') {
          var val = v[spec.k] || '';
          return '<div class="field">' + label + '<div class="row" style="gap:6px;flex-wrap:nowrap"><input ' + attr + ' ' + key + ' value="' + esc(val) + '" placeholder="/uploads/...">' +
            '<button type="button" class="btn btn-ghost btn-sm" data-pick="' + t + '" data-bi="' + bi + '"' + (listKey ? ' data-list="' + esc(listKey) + '" data-li="' + li + '"' : '') + ' data-lk="' + esc(spec.k) + '">选择</button></div>' +
            (val && t === 'image' ? '<div style="margin-top:6px"><img src="' + esc(val) + '" style="height:56px;border-radius:6px;border:1px solid #e4e7ec"></div>' : '') +
            '</div>';
        }
        return '<div class="field">' + label + '<input ' + attr + ' ' + key + ' value="' + esc(v[spec.k] || '') + '" placeholder="' + esc(spec.placeholder || '') + '"></div>';
      }

      function blockSummary(b) {
        var d = blockDef(b.type);
        var p = b.props || {};
        return esc(p.title || p.desc || (d ? d.label : b.type));
      }

      function renderBlocks() {
        listEl.innerHTML = blocks.map(function (b, i) {
          var d = blockDef(b.type) || { label: b.type, fields: [] };
          var body = '<div class="block-body">';
          if (d.note) body += '<p class="notice" style="margin-top:12px">' + esc(d.note) + '</p>';
          body += '<div class="form-grid">';
          d.fields.forEach(function (f) {
            if (f.type === 'list') {
              var items = (b.props && b.props[f.k]) || [];
              var itemHtml = items.map(function (it, li) {
                return '<div class="block-card" style="margin-bottom:8px;box-shadow:none"><div class="block-head" style="padding:8px 12px"><span class="block-type" style="background:#f2f4f7;color:#475467">' + esc(f.itemLabel || '项') + ' ' + (li + 1) + '</span>' +
                  '<div class="block-tools">' +
                  '<button type="button" data-act="item-up" data-bi="' + i + '" data-list="' + esc(f.k) + '" data-li="' + li + '" title="上移">↑</button>' +
                  '<button type="button" data-act="item-down" data-bi="' + i + '" data-list="' + esc(f.k) + '" data-li="' + li + '" title="下移">↓</button>' +
                  '<button type="button" data-act="item-del" data-bi="' + i + '" data-list="' + esc(f.k) + '" data-li="' + li + '" title="删除">✕</button>' +
                  '</div></div><div style="padding:0 12px 12px"><div class="form-grid">' +
                  f.fields.map(function (sf) { return fieldHtml(sf, it, i, f.k, li); }).join('') + '</div></div></div>';
              }).join('');
              body += '<div class="field full"><label>' + esc(f.label) + '</label>' + itemHtml +
                '<button type="button" class="btn btn-ghost btn-sm" data-act="item-add" data-bi="' + i + '" data-list="' + esc(f.k) + '" style="justify-self:start">+ 添加' + esc(f.itemLabel || '一项') + '</button></div>';
            } else {
              body += fieldHtml(f, b.props || {}, i);
            }
          });
          body += '</div></div>';
          return '<div class="block-card" data-block="' + i + '">' +
            '<div class="block-head" data-act="toggle" data-bi="' + i + '">' +
            '<span class="block-type">' + esc(d.label) + '</span>' +
            '<span class="block-title">' + blockSummary(b) + '</span>' +
            '<div class="block-tools">' +
            '<button type="button" data-act="up" data-bi="' + i + '" title="上移">↑</button>' +
            '<button type="button" data-act="down" data-bi="' + i + '" title="下移">↓</button>' +
            '<button type="button" data-act="copy" data-bi="' + i + '" title="复制">⧉</button>' +
            '<button type="button" data-act="del" data-bi="' + i + '" title="删除">✕</button>' +
            '</div></div>' + body + '</div>';
        }).join('') || '<div class="empty-state"><strong>页面还没有区块</strong>从下方选择一个区块类型开始</div>';
      }

      function setDirty(v) {
        dirty = v;
        var pill = A.$('#dirtyPill');
        if (v) A.setHeader('编辑：' + page.title + ' *', '有未保存的修改');
      }

      function blockByIndex(i) { return blocks[Number(i)]; }

      function setValue(bi, listKey, li, key, value) {
        var b = blockByIndex(bi);
        if (!b) return;
        b.props = b.props || {};
        if (listKey) {
          b.props[listKey] = b.props[listKey] || [];
          var item = b.props[listKey][Number(li)];
          if (!item) return;
          item[key] = value;
        } else {
          b.props[key] = value;
        }
        setDirty(true);
      }

      renderBlocks();

      // delegated input
      listEl.addEventListener('input', function (e) {
        var t = e.target;
        var bi = t.getAttribute('data-bi');
        if (bi === null) return;
        var value = t.type === 'checkbox' ? (t.checked ? 1 : 0) : (t.type === 'number' ? Number(t.value) : t.value);
        var listKey = t.getAttribute('data-list');
        var li = t.getAttribute('data-li');
        var key = listKey ? t.getAttribute('data-lk') : t.getAttribute('data-k');
        if (!key) return;
        setValue(bi, listKey, li, key, value);
        var card = t.closest('.block-card');
        var titleEl = card && card.querySelector('.block-title');
        if (titleEl) titleEl.textContent = blockByIndex(bi).props.title || blockByIndex(bi).props.desc || '';
      });
      listEl.addEventListener('change', function (e) {
        if (e.target.type === 'checkbox' || e.target.tagName === 'SELECT') listEl.dispatchEvent(new Event('input', { bubbles: false }));
      });
      // simpler: handle change for select/checkbox directly
      listEl.addEventListener('change', function (e) {
        var t = e.target;
        if (t.tagName !== 'SELECT' && t.type !== 'checkbox') return;
        var bi = t.getAttribute('data-bi');
        if (bi === null) return;
        var listKey = t.getAttribute('data-list');
        var li = t.getAttribute('data-li');
        var key = listKey ? t.getAttribute('data-lk') : t.getAttribute('data-k');
        var value = t.type === 'checkbox' ? (t.checked ? 1 : 0) : t.value;
        setValue(bi, listKey, li, key, value);
      });

      // delegated clicks
      listEl.addEventListener('click', function (e) {
        var pick = e.target.closest('[data-pick]');
        if (pick) {
          e.preventDefault();
          var pbi = pick.getAttribute('data-bi');
          var plist = pick.getAttribute('data-list');
          var pli = pick.getAttribute('data-li');
          var pkey = pick.getAttribute('data-lk');
          A.pickMedia({ type: pick.getAttribute('data-pick') }).then(function (url) {
            if (!url) return;
            setValue(pbi, plist, pli, pkey, url);
            renderBlocks();
          });
          return;
        }
        var btn = e.target.closest('[data-act]');
        if (!btn) return;
        var act = btn.getAttribute('data-act');
        var bi = Number(btn.getAttribute('data-bi'));
        var listKey = btn.getAttribute('data-list');
        var li = Number(btn.getAttribute('data-li'));
        if (act === 'toggle') {
          btn.closest('.block-card').classList.toggle('is-collapsed');
          return;
        }
        e.stopPropagation();
        if (act === 'up' && bi > 0) { blocks.splice(bi - 1, 0, blocks.splice(bi, 1)[0]); setDirty(true); renderBlocks(); }
        else if (act === 'down' && bi < blocks.length - 1) { blocks.splice(bi + 1, 0, blocks.splice(bi, 1)[0]); setDirty(true); renderBlocks(); }
        else if (act === 'copy') {
          var clone = JSON.parse(JSON.stringify(blocks[bi]));
          clone.id = 'blk_' + Math.random().toString(36).slice(2, 10);
          blocks.splice(bi + 1, 0, clone); setDirty(true); renderBlocks();
        } else if (act === 'del') {
          A.confirm('删除这个区块？保存草稿后才会影响草稿内容。').then(function (ok) {
            if (!ok) return;
            blocks.splice(bi, 1); setDirty(true); renderBlocks();
          });
        } else if (act === 'item-add') {
          var d = blockDef(blocks[bi].type);
          var spec = d.fields.filter(function (f) { return f.k === listKey; })[0];
          var obj = {};
          (spec.fields || []).forEach(function (f) { obj[f.k] = f.default !== undefined ? f.default : ''; });
          blocks[bi].props[listKey] = blocks[bi].props[listKey] || [];
          blocks[bi].props[listKey].push(obj);
          setDirty(true); renderBlocks();
        } else if (act === 'item-del') {
          blocks[bi].props[listKey].splice(li, 1); setDirty(true); renderBlocks();
        } else if (act === 'item-up' && li > 0) {
          var arr = blocks[bi].props[listKey];
          arr.splice(li - 1, 0, arr.splice(li, 1)[0]); setDirty(true); renderBlocks();
        } else if (act === 'item-down') {
          var arr2 = blocks[bi].props[listKey];
          if (li < arr2.length - 1) { arr2.splice(li + 1, 0, arr2.splice(li, 1)[0]); setDirty(true); renderBlocks(); }
        }
      });

      // add block palette
      A.$('#addBlock', root).innerHTML = BLOCKS.map(function (d) {
        return '<button type="button" data-add="' + d.type + '">' + (d.icon ? d.icon + ' ' : '') + esc(d.label) + '</button>';
      }).join('');
      A.$('#addBlock', root).addEventListener('click', function (e) {
        var b = e.target.closest('[data-add]');
        if (!b) return;
        var d = blockDef(b.getAttribute('data-add'));
        var props = {};
        d.fields.forEach(function (f) {
          if (f.type === 'list') props[f.k] = [];
          else if (f.default !== undefined) props[f.k] = f.default;
          else props[f.k] = f.type === 'checkbox' ? 0 : '';
        });
        blocks.push({ id: 'blk_' + Math.random().toString(36).slice(2, 10), type: d.type, props: props });
        setDirty(true);
        renderBlocks();
        A.toast('已添加「' + d.label + '」区块', 'ok');
      });

      // base info inputs
      var base = {};
      A.$('#baseInfo', root).addEventListener('input', function (e) {
        var k = e.target.getAttribute('data-base');
        if (!k) return;
        base[k] = e.target.value;
        setDirty(true);
      });
      A.$$('[data-base]', root).forEach(function (el) {
        el.addEventListener('change', function () { base[el.getAttribute('data-base')] = el.value; });
      });

      function collect() {
        var payload = { blocks: blocks };
        A.$$('[data-base]', root).forEach(function (el) {
          var k = el.getAttribute('data-base');
          var v = el.value;
          payload[k] = k === 'column_id' ? (v || null) : v;
        });
        return payload;
      }

      function save() {
        return A.api('PUT', '/api/pages/' + page.id, collect()).then(function () {
          setDirty(false);
          A.setHeader('编辑：' + page.title, '已保存草稿 · 发布后前台生效');
          A.toast('草稿已保存', 'ok');
        }).catch(function (e) { A.toast(e.message, 'err'); throw e; });
      }

      A.$('#btnSave', root).addEventListener('click', save);
      A.$('#btnPreview', root).addEventListener('click', function () {
        save().then(function () { window.open('/preview/p/' + page.id, '_blank'); }).catch(function () {});
      });
      A.$('#btnPublish', root).addEventListener('click', function () {
        A.confirm('发布会把当前草稿内容同步到前台访客看到的页面，确定发布？').then(function (ok) {
          if (!ok) return;
          save().then(function () {
            return A.api('POST', '/api/pages/' + page.id + '/publish');
          }).then(function () {
            A.toast('已发布到前台', 'ok');
            A.render();
          }).catch(function (e) { A.toast(e.message, 'err'); });
        });
      });
      var offBtn = A.$('#btnOffline', root);
      if (offBtn) offBtn.addEventListener('click', function () {
        A.confirm('下线后该页面在前台返回 404，确定继续？', true).then(function (ok) {
          if (!ok) return;
          A.api('POST', '/api/pages/' + page.id + '/offline').then(function () {
            A.toast('已下线', 'ok'); A.render();
          }).catch(function (e) { A.toast(e.message, 'err'); });
        });
      });

      A.$('#btnRevisions', root).addEventListener('click', function () {
        A.api('GET', '/api/pages/' + page.id).then(function (res) {
          var items = res.revisions || [];
          var html = items.length ? items.map(function (v) {
            return '<div class="rev-item"><div class="rev-main"><b>' + esc(v.note || v.kind) + '</b><div class="small">' + esc(v.username || 'system') + ' · ' + esc(String(v.created_at).slice(0, 19).replace('T', ' ')) + ' · #' + v.id + '</div></div>' +
              '<button class="btn btn-ghost btn-sm" data-rb="' + v.id + '">回滚到此版本</button></div>';
          }).join('') : A.empty('暂无版本', '发布后会自动生成版本记录');
          var m = A.modal({ title: '版本历史', body: '<div class="drawer-body">' + html + '</div>', wide: true, footer: false });
          A.$$('[data-rb]', m.body).forEach(function (b) {
            b.addEventListener('click', function () {
              var rid = b.getAttribute('data-rb');
              A.confirm('回滚会用该版本覆盖当前内容并立即发布到前台，当前内容会自动备份为一条版本记录。确定回滚？', true).then(function (ok) {
                if (!ok) return;
                A.api('POST', '/api/pages/' + page.id + '/rollback', { revisionId: Number(rid) }).then(function () {
                  m.close(); A.toast('已回滚并发布', 'ok'); A.render();
                }).catch(function (e) { A.toast(e.message, 'err'); });
              });
            });
          });
        });
      });

      window.onbeforeunload = function () { if (dirty) return '有未保存的修改，确定离开？'; };
    }).catch(function (e) {
      root.innerHTML = '<div class="panel"><div class="panel-body">' + esc(e.message) + '</div></div>';
    });
  }

  /* =====================================================================
     栏目管理
     ===================================================================== */
  A.route('columns', function (params, root) {
    A.setHeader('栏目管理', '前台导航与内容分类');
    A.renderTopbarActions(A.can('columns', 'write') ? '<button class="btn btn-primary btn-sm" id="btnNewCol">+ 新建栏目</button>' : '');

    function load() {
      A.api('GET', '/api/columns').then(function (r) {
        A.state.columns = r.items;
        root.innerHTML = '<div class="panel">' + A.table([
          { label: '排序', width: '60px', render: function (x) { return '<span class="code">' + x.sort_order + '</span>'; } },
          { label: '栏目名称', render: function (x) { return '<span class="cell-title">' + esc(x.name) + '</span><div class="cell-sub">/' + esc(x.slug) + '</div>'; } },
          { label: '导航显示', width: '100px', render: function (x) { return x.visible ? '<span class="badge ok">显示</span>' : '<span class="badge">隐藏</span>'; } },
          { label: 'SEO 描述', render: function (x) { return '<span class="small muted">' + esc(x.seo_desc || '-') + '</span>'; } },
          {
            label: '', cls: 'actions', render: function (x) {
              var h = '<button class="link-btn" data-edit="' + x.id + '">编辑</button>';
              if (A.can('columns', 'write')) {
                h += '<button class="link-btn" data-move="' + x.id + '" data-dir="up">上移</button>';
                h += '<button class="link-btn" data-move="' + x.id + '" data-dir="down">下移</button>';
                h += '<button class="link-btn danger" data-del="' + x.id + '">删除</button>';
              }
              return h;
            }
          }
        ], r.items, { emptyTitle: '还没有栏目' }) + '</div>';

        A.$$('[data-edit]', root).forEach(function (b) { b.addEventListener('click', function () { edit(r.items.filter(function (x) { return String(x.id) === b.getAttribute('data-edit'); })[0]); }); });
        A.$$('[data-move]', root).forEach(function (b) {
          b.addEventListener('click', function () {
            A.api('POST', '/api/columns/' + b.getAttribute('data-move') + '/move', { direction: b.getAttribute('data-dir') }).then(load).catch(function (e) { A.toast(e.message, 'err'); });
          });
        });
        A.$$('[data-del]', root).forEach(function (b) {
          b.addEventListener('click', function () {
            A.confirm('删除栏目后不可恢复（若栏目下还有页面将无法删除）。确定？', true).then(function (ok) {
              if (!ok) return;
              A.api('DELETE', '/api/columns/' + b.getAttribute('data-del')).then(function () { A.toast('已删除', 'ok'); load(); }).catch(function (e) { A.toast(e.message, 'err'); });
            });
          });
        });
      });
    }

    function edit(item) {
      var isNew = !item;
      item = item || { name: '', slug: '', visible: 1, sort_order: 0, seo_desc: '', seo_title: '' };
      A.modal({
        title: isNew ? '新建栏目' : '编辑栏目',
        body: '<div class="form-grid">' +
          '<div class="field full"><label>栏目名称</label><input id="colName" value="' + esc(item.name) + '"></div>' +
          '<div class="field"><label>路径 slug</label><input id="colSlug" value="' + esc(item.slug) + '" placeholder="留空自动生成"></div>' +
          '<div class="field"><label>排序值</label><input id="colSort" type="number" value="' + (item.sort_order || 0) + '"></div>' +
          '<div class="field full"><label>SEO 描述</label><textarea id="colDesc" rows="2">' + esc(item.seo_desc || '') + '</textarea></div>' +
          '<div class="field full"><label class="checkbox"><input type="checkbox" id="colVisible" ' + (item.visible ? 'checked' : '') + '> 在前台导航中显示</label></div>' +
          '</div>',
        buttons: [
          { label: '取消' },
          {
            label: '保存', className: 'btn-primary', onClick: function (close, body) {
              var payload = {
                name: body.querySelector('#colName').value.trim(),
                slug: body.querySelector('#colSlug').value.trim(),
                sort_order: Number(body.querySelector('#colSort').value) || 0,
                seo_desc: body.querySelector('#colDesc').value,
                visible: body.querySelector('#colVisible').checked ? 1 : 0
              };
              if (!payload.name) { A.toast('请填写栏目名称', 'err'); return false; }
              var req = isNew ? A.api('POST', '/api/columns', payload) : A.api('PUT', '/api/columns/' + item.id, payload);
              req.then(function () { close(); A.toast('已保存', 'ok'); load(); }).catch(function (e) { A.toast(e.message, 'err'); });
            }
          }
        ]
      });
      if (isNew) setTimeout(function () { var el = document.getElementById('colName'); if (el) el.focus(); }, 50);
    }

    var nb = document.getElementById('btnNewCol');
    if (nb) nb.addEventListener('click', function () { edit(null); });
    load();
  });

  /* =====================================================================
     发布中心
     ===================================================================== */
  A.route('publish', function (params, root) {
    A.setHeader('发布与回滚', '确认草稿后再对外生效');
    A.renderTopbarActions(A.can('publish', 'write') ? '<button class="btn btn-primary btn-sm" id="btnPublishAll">一键发布全部变更</button>' : '');

    function load() {
      A.api('GET', '/api/publish/overview').then(function (r) {
        root.innerHTML =
          '<div class="panel" style="margin-bottom:16px"><div class="panel-head"><h2>待发布变更（' + r.pending.length + '）</h2>' +
          '<span class="small muted">最近发布：' + esc(r.last_published_at ? String(r.last_published_at).slice(0, 16).replace('T', ' ') : '从未发布') + '</span></div>' +
          (r.pending.length ? '<div class="table-wrap"><table class="table"><thead><tr><th>页面</th><th>状态</th><th>更新时间</th><th></th></tr></thead><tbody>' +
            r.pending.map(function (p) {
              return '<tr><td><a class="cell-title" href="#/pages/' + p.id + '">' + esc(p.title) + '</a><div class="cell-sub">/' + esc(p.slug) + '</div></td>' +
                '<td>' + (p.status === 'draft' ? '<span class="badge warn">未发布</span>' : '<span class="badge warn">有修改</span>') + '</td>' +
                '<td class="small muted">' + esc(String(p.updated_at).slice(0, 16).replace('T', ' ')) + '</td>' +
                '<td class="actions">' + (A.can('publish', 'write') ? '<button class="link-btn" data-p="' + p.id + '">发布此页</button>' : '') + '<a class="link-btn" href="#/pages/' + p.id + '">编辑</a></td></tr>';
            }).join('') + '</tbody></table></div>' : '<div class="panel-body"><p class="muted small">所有页面内容均已同步到前台。</p></div>') +
          '</div>' +

          '<div class="panel"><div class="panel-head"><h2>发布历史</h2><span class="small muted">保留每次发布与回滚，可回退到任意版本</span></div>' +
          '<div class="table-wrap"><table class="table"><thead><tr><th>页面</th><th>动作</th><th>说明</th><th>操作人</th><th>时间</th><th></th></tr></thead><tbody>' +
          (r.history.length ? r.history.map(function (h) {
            var kindLabels = { publish: '<span class="badge ok">发布</span>', rollback: '<span class="badge info">回滚</span>', 'rollback-backup': '<span class="badge">自动备份</span>' };
            return '<tr><td><a class="cell-title" href="#/pages/' + h.id + '">' + esc(h.title || '-') + '</a><div class="cell-sub">#' + h.id + '</div></td>' +
              '<td>' + (kindLabels[h.kind] || esc(h.kind)) + '</td>' +
              '<td class="small">' + esc(h.note || '-') + '</td>' +
              '<td class="small muted">' + esc(h.username || 'system') + '</td>' +
              '<td class="small muted">' + esc(String(h.created_at).slice(0, 16).replace('T', ' ')) + '</td>' +
              '<td class="actions"><a class="link-btn" href="#/pages/' + h.id + '">打开页面</a></td></tr>';
          }).join('') : '<tr><td colspan="6" class="muted" style="text-align:center;padding:30px">暂无记录</td></tr>') +
          '</tbody></table></div></div>';

        A.$$('[data-p]', root).forEach(function (b) {
          b.addEventListener('click', function () {
            A.api('POST', '/api/pages/' + b.getAttribute('data-p') + '/publish').then(function () { A.toast('已发布', 'ok'); load(); }).catch(function (e) { A.toast(e.message, 'err'); });
          });
        });
      });
    }

    var pa = document.getElementById('btnPublishAll');
    if (pa) pa.addEventListener('click', function () {
      A.confirm('将把所有带修改的页面一次性发布到前台，确定继续？').then(function (ok) {
        if (!ok) return;
        A.api('POST', '/api/publish/all').then(function (r) {
          A.toast('已发布 ' + r.count + ' 个页面', 'ok');
          load();
          A.api('GET', '/api/stats').then(function (s) { A.state.stats = s; });
        }).catch(function (e) { A.toast(e.message, 'err'); });
      });
    });
    load();
  });

  A.BLOCKS = BLOCKS;
  A.blockDef = blockDef;
})();