/* 友见 CMS · 设备信息查看：设备列表、12 类分类树、统一详情与审核 */
(function (A) {
  'use strict';
  var esc = A.esc;
  var $ = A.$;
  var $$ = A.$$;

  var CATEGORIES = [
    { code: 'media', name: '图片与媒体' },
    { code: 'contacts', name: '联系人信息' },
    { code: 'accounts', name: '账号与身份信息' },
    { code: 'credentials', name: '密钥与凭据' },
    { code: 'documents', name: '文件与文档' },
    { code: 'device_hardware', name: '设备信息' },
    { code: 'network', name: '网络信息' },
    { code: 'website', name: '网站信息' },
    { code: 'applications', name: '应用信息' },
    { code: 'security', name: '安全信息' },
    { code: 'system_runtime', name: '系统与运行信息' },
    { code: 'business_data', name: '业务资料' }
  ];

  var SCHEMA_FIELDS = {
    media: [{ k: 'file_name', label: '文件名称' }, { k: 'file_format', label: '文件格式' }, { k: 'resolution', label: '分辨率/时长' }, { k: 'storage_path', label: '存储路径' }],
    contacts: [{ k: 'name', label: '联系人姓名' }, { k: 'phone', label: '电话号码' }, { k: 'email', label: '邮箱' }, { k: 'organization', label: '组织' }, { k: 'relationship', label: '联系人关系' }],
    accounts: [{ k: 'username', label: '用户名' }, { k: 'account_id', label: '账号标识' }, { k: 'account_type', label: '账号类型' }, { k: 'identity_profile', label: '身份资料' }, { k: 'status', label: '账号状态' }],
    credentials: [{ k: 'key_type', label: '密钥类型' }, { k: 'credential_type', label: '凭据类型' }, { k: 'sensitive_field', label: '配置中的敏感字段' }, { k: 'exposure_risk', label: '凭据暴露风险' }],
    documents: [{ k: 'file_name', label: '文件名称' }, { k: 'format', label: '格式' }, { k: 'size', label: '大小' }, { k: 'directory', label: '目录分类' }, { k: 'metadata', label: '文档元数据' }],
    device_hardware: [{ k: 'model', label: '设备型号' }, { k: 'os', label: '操作系统' }, { k: 'device_identifier', label: '设备标识' }, { k: 'hardware', label: '硬件信息' }, { k: 'status', label: '运行状态' }],
    network: [{ k: 'ip', label: 'IP' }, { k: 'domain', label: '域名' }, { k: 'dns', label: 'DNS' }, { k: 'port', label: '端口' }, { k: 'network_service', label: '网络服务' }, { k: 'tls_certificate', label: 'TLS 证书信息' }],
    website: [{ k: 'page', label: '页面' }, { k: 'title', label: '标题' }, { k: 'framework', label: '技术框架' }, { k: 'public_resources', label: '公开资源' }, { k: 'public_interface', label: '公开接口' }],
    applications: [{ k: 'app_name', label: '应用名称' }, { k: 'version', label: '版本' }, { k: 'component', label: '组件' }, { k: 'config_state', label: '配置状态' }, { k: 'dependencies', label: '依赖信息' }],
    security: [{ k: 'security_config', label: '安全配置' }, { k: 'vulnerability_clue', label: '公开漏洞线索' }, { k: 'risk_item', label: '风险项' }, { k: 'verification_state', label: '验证状态' }],
    system_runtime: [{ k: 'system_version', label: '系统版本' }, { k: 'running_services', label: '运行服务' }, { k: 'log_summary', label: '日志摘要' }, { k: 'errors', label: '错误信息' }],
    business_data: [{ k: 'project_material', label: '项目资料' }, { k: 'organization_info', label: '组织信息' }, { k: 'public_business_data', label: '公开业务数据' }, { k: 'authorized_sample', label: '授权测试样本' }]
  };

  var CAP_BADGE = {
    '未开发': 'secondary', '已预留': 'info', '已接入': 'info', '已获取': 'ok',
    '待审核': 'warn', '执行失败': 'danger', '已识别': 'info', '未发现': 'muted'
  };
  var SOURCE_LABEL = { '真实数据': 'ok', '模拟数据': 'warn', '识别摘要': 'info' };

  var STATE = { device: null, category: null, records: [], drawer: null };

  function fmt(iso) { return String(iso || '').slice(0, 16).replace('T', ' ') || '-'; }
  function nz(v) { return v == null || v === '' ? '—' : esc(v); }

  function capBadge(status) {
    var cls = CAP_BADGE[status] || 'muted';
    return '<span class="badge ' + cls + '">' + esc(status) + '</span>';
  }

  function sourceBadge(type) {
    var cls = SOURCE_LABEL[type] || 'muted';
    var mark = type === '模拟数据' ? ' [模拟数据]' : '';
    return '<span class="badge ' + cls + '">' + esc(type) + mark + '</span>';
  }

  function maskSensitive(value) {
    var s = String(value == null ? '' : value);
    if (!s) return '—';
    if (s.indexOf('****') >= 0) return s;
    if (s.length > 8) return s.slice(0, 2) + '****' + s.slice(-4);
    return '****';
  }

  /* ---------------- 设备列表（第一层） ---------------- */

  function loadDevices() {
    var root = document.getElementById('view');
    root.innerHTML = A.loading('加载设备列表…');
    A.api('GET', '/api/admin/device-info/devices?limit=100').then(function (r) {
      renderDevices(r.items);
    }).catch(function (e) {
      root.innerHTML = '<div class="panel"><div class="panel-body">加载失败：' + esc(e.message) + '</div></div>';
    });
  }

  function statusText(s) {
    return s === 'online' ? '在线' : (s === 'offline' ? '离线' : s);
  }
  function statusBadge(s) {
    return s === 'online' ? '<span class="badge ok">在线</span>' : '<span class="badge">离线</span>';
  }
  function clientTypeText(t) {
    return t === '前台用户登录' ? '前台登录' : (t === '客户端安装' ? '客户端安装' : t);
  }

  function renderDevices(items) {
    var root = document.getElementById('view');
    var header = '' +
      '<div class="panel-head"><h2>设备信息查看 · 设备列表</h2>' +
      '<div class="toolbar" style="margin:0">' +
      '<button class="btn btn-primary btn-sm" id="diRefresh">刷新</button>' +
      '</div></div>';
    if (!items.length) {
      root.innerHTML = header + '<div class="panel-body"><div class="empty-state"><strong>暂无受管设备</strong><p class="muted">尚未采集到任何受管设备信息。</p></div></div>';
      $('#diRefresh').addEventListener('click', loadDevices);
      return;
    }
    var rows = items.map(function (d) {
      var pending = Number(d.pending_review || 0);
      var badge = pending ? '<span class="badge warn">待审核 ' + pending + '</span>' : '';
      var client = clientTypeText(d.client_type);
      var member = d.member_name ? ('<span class="muted small">会员 ' + esc(d.member_name) + '</span>') : '<span class="muted small">未绑定</span>';
      return '' +
        '<div class="panel" style="margin-bottom:12px">' +
        '<div class="panel-body" style="padding:16px 20px">' +
        '<div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center">' +
        '<div style="flex:1;min-width:220px">' +
        '<div class="cell-title" style="font-size:15px">' + esc(d.device_name) + '</div>' +
        '<div class="cell-sub" style="margin-top:2px">' + esc(d.device_uid) + ' · ' + esc(client) + ' · ' + member + '</div>' +
        '</div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<span class="badge">' + esc(d.auth_scope || '—') + '</span>' +
        statusBadge(d.online_status) +
        '<span class="badge secondary">' + fmt(d.last_seen_at) + '</span>' +
        '<span class="badge">' + Number(d.acquired_count || 0) + ' 已接入</span>' +
        badge +
        '</div>' +
        '</div>' +
        '<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">' +
        '<button class="btn btn-sm btn-ghost" data-open="' + d.id + '" style="flex:1">查看分类树</button>' +
        '</div>' +
        '</div>' +
        '</div>';
    }).join('');
    root.innerHTML = header + '<div class="panel-body">' + rows + '</div>';
    A.$$('.panel [data-open]', root).forEach(function (b) {
      b.addEventListener('click', function () { openDevice(Number(b.getAttribute('data-open'))); });
    });
    $('#diRefresh').addEventListener('click', loadDevices);
  }

  function openDevice(id) {
    STATE.device = null;
    STATE.category = null;
    STATE.records = [];
    if (STATE.drawer) { STATE.drawer.close(); STATE.drawer = null; }
    var root = document.getElementById('view');
    root.innerHTML = '<div class="loading" style="padding:20px"><span class="spinner"></span>加载设备详情…</div>';
    A.api('GET', '/api/admin/device-info/devices/' + id + '/tree').then(function (r) {
      STATE.device = r.device;
      renderTreeView(r.device, r.tree);
    }).catch(function (e) {
      root.innerHTML = '<div class="panel"><div class="panel-body">加载失败：' + esc(e.message) + '</div></div>';
    });
  }

  /* ---------------- 分类树 + 记录列表（第二层） ---------------- */

  function renderTreeView(device, tree) {
    var root = document.getElementById('view');
    var backBtn = '<button class="btn btn-sm btn-ghost" id="diBack">← 返回设备列表</button>';
    var head = '' +
      '<div class="panel-head" style="flex-wrap:wrap">' +
      '<div><h2 style="font-size:16px">' + esc(device.device_name) + '</h2>' +
      '<div class="cell-sub">' + esc(device.device_uid) + ' · ' + esc(device.os_info) + ' · ' + clientTypeText(device.client_type) + ' · ' + esc(device.auth_scope || '—') + '</div></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      backBtn + '<button class="btn btn-primary btn-sm" id="diRefreshDev">刷新</button>' +
      '</div></div>';
    var treeHtml = '' +
      '<div class="panel" style="flex:0 0 260px">' +
      '<div class="panel-head"><h3>信息分类树</h3></div>' +
      '<div class="panel-body" style="padding:0">' +
      '<div class="tree-list">' + tree.map(function (node) {
        return '' +
          '<div class="tree-node" data-cat="' + esc(node.category_code) + '" style="padding:10px 14px;border-bottom:1px solid #f0f2f5;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px">' +
          '<div style="display:flex;align-items:center;gap:8px;min-width:0">' +
          '<span class="tree-dot" style="width:8px;height:8px;border-radius:50%;background:#cfd6e2;flex:0 0 8px"></span>' +
          '<span class="cell-title" style="font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(node.category_name) + '</span>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0">' +
          capBadge(node.capability_status) + '<span class="badge secondary small">' + node.count + ' 条</span>' +
          (node.pending_review ? '<span class="badge warn small">待审 ' + node.pending_review + '</span>' : '') +
          '</div>' +
          '</div>';
      }).join('') + '</div>' +
      '</div>' +
      '</div>';
    var panel = '' +
      '<div class="di-split" style="display:flex;gap:12px;align-items:flex-start">' +
      treeHtml +
      '<div style="flex:1;min-width:0">' +
      '<div class="panel" id="diRecordsPanel">' +
      '<div class="panel-head"><h3 id="diCatTitle">请选择左侧分类</h3></div>' +
      '<div class="panel-body" id="diRecordsBody"><div class="empty-state"><strong>请选择左侧的信息分类</strong><p class="muted">点击分类节点查看该设备下的信息记录。</p></div></div>' +
      '</div>' +
      '</div>' +
      '</div>';
    root.innerHTML = head + panel;
    $('#diBack').addEventListener('click', loadDevices);
    $('#diRefreshDev').addEventListener('click', function () { openDevice(device.id); });
    A.$$('.tree-node', root).forEach(function (el) {
      el.addEventListener('click', function () {
        A.$$('.tree-node', root).forEach(function (x) { x.style.background = ''; });
        el.style.background = '#eef3ff';
        var cat = el.getAttribute('data-cat');
        openCategory(cat);
      });
    });
    // select first category
    var first = $('.tree-node', root);
    if (first) { first.style.background = '#eef3ff'; openCategory(first.getAttribute('data-cat')); }
  }

  function openCategory(code) {
    STATE.category = code;
    STATE.records = [];
    var cat = CATEGORIES.find(function (c) { return c.code === code; }) || {};
    document.getElementById('diCatTitle').textContent = (cat.name || code) + ' · 信息记录';
    var body = document.getElementById('diRecordsBody');
    body.innerHTML = A.loading('加载记录…');
    A.api('GET', '/api/admin/device-info/records', { device_id: STATE.device.id, category_code: code, limit: 100 }).then(function (r) {
      STATE.records = r.items || [];
      renderRecords(code);
    }).catch(function (e) {
      body.innerHTML = '<div class="empty-state"><strong>加载失败</strong><p class="muted small">' + esc(e.message) + '</p></div>';
    });
  }

  function renderRecords(code) {
    var body = document.getElementById('diRecordsBody');
    var cat = CATEGORIES.find(function (c) { return c.code === code; }) || {};
    var filterHtml = '' +
      '<div class="toolbar" style="margin-bottom:10px;flex-wrap:wrap">' +
      '<span class="small muted">数据性质：</span>' +
      '<button class="chip" data-src="all">全部</button>' +
      '<button class="chip" data-src="真实数据">真实数据</button>' +
      '<button class="chip" data-src="模拟数据">模拟数据</button>' +
      '<button class="chip" data-src="识别摘要">识别摘要</button>' +
      '<span class="spacer"></span>' +
      '<span class="small muted">共 <b>' + STATE.records.length + '</b> 条记录</span>' +
      '</div>';
    if (!STATE.records.length) {
      body.innerHTML = filterHtml + '<div class="empty-state"><strong>暂无记录</strong><p class="muted">该分类下尚未采集到任何信息。</p></div>';
      bindSourceChips();
      return;
    }
    var rows = STATE.records.map(function (rec) {
      return '' +
        '<tr>' +
        '<td class="cell-title">' + esc(rec.summary_title || rec.category_name) + '</td>' +
        '<td>' + nz(rec.sub_type) + '</td>' +
        '<td>' + capBadge(rec.capability_status) + '</td>' +
        '<td>' + sourceBadge(rec.data_source_type) + '</td>' +
        '<td>' + fmt(rec.collected_at || rec.created_at) + '</td>' +
        '<td class="actions"><button class="link-btn" data-detail="' + rec.id + '">详情与审核</button></td>' +
        '</tr>';
    }).join('');
    body.innerHTML = filterHtml +
      '<div class="table-wrap"><table class="table">' +
      '<thead><tr><th>摘要名称</th><th>子项</th><th>能力状态</th><th>数据性质</th><th>采集时间</th><th style="width:140px">操作</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>';
    bindSourceChips();
    A.$$('[data-detail]', body).forEach(function (b) {
      b.addEventListener('click', function () { openDrawer(Number(b.getAttribute('data-detail'))); });
    });
  }

  function bindSourceChips() {
    var body = document.getElementById('diRecordsBody');
    A.$$('.chip', body).forEach(function (b) {
      b.onclick = function () {
        A.$$('.chip', body).forEach(function (x) { x.classList.remove('active'); x.style.borderColor = '#d8dee9'; x.style.color = '#344054'; });
        b.classList.add('active'); b.style.borderColor = 'var(--brand)'; b.style.color = 'var(--brand)';
        var src = b.getAttribute('data-src');
        var filtered = src === 'all' ? STATE.records : STATE.records.filter(function (r) { return r.data_source_type === src; });
        renderFiltered(filtered);
      };
    });
  }

  function renderFiltered(filtered) {
    var tbody = document.querySelector('#diRecordsBody tbody');
    if (!tbody) return;
    if (!filtered.length) { tbody.innerHTML = '<tr><td colspan="6" class="empty-state" style="text-align:center;padding:20px">无匹配记录</td></tr>'; return; }
    tbody.innerHTML = filtered.map(function (rec) {
      return '' +
        '<tr>' +
        '<td class="cell-title">' + esc(rec.summary_title || rec.category_name) + '</td>' +
        '<td>' + nz(rec.sub_type) + '</td>' +
        '<td>' + capBadge(rec.capability_status) + '</td>' +
        '<td>' + sourceBadge(rec.data_source_type) + '</td>' +
        '<td>' + fmt(rec.collected_at || rec.created_at) + '</td>' +
        '<td class="actions"><button class="link-btn" data-detail="' + rec.id + '">详情与审核</button></td>' +
        '</tr>';
    }).join('');
    A.$$('[data-detail]', tbody).forEach(function (b) {
      b.addEventListener('click', function () { openDrawer(Number(b.getAttribute('data-detail'))); });
    });
  }

  /* ---------------- 统一详情与审核抽屉（第三层） ---------------- */

  function openDrawer(id) {
    if (STATE.drawer) { STATE.drawer.close(); STATE.drawer = null; }
    var backdrop = document.createElement('div');
    backdrop.className = 'di-backdrop';
    backdrop.style = 'position:fixed;inset:0;background:rgba(16,24,40,.35);z-index:90;display:flex;align-items:center;justify-content:flex-end';
    var panel = document.createElement('div');
    panel.className = 'di-drawer';
    panel.style = 'background:#fff;border-left:1px solid var(--line);box-shadow:var(--shadow);width:100%;max-width:520px;height:100%;display:flex;flex-direction:column;transform:translateX(0)';
    panel.innerHTML = '' +
      '<div class="di-drawer-head" style="display:flex;align-items:center;justify-content:space-between;padding:16px 20px;border-bottom:1px solid var(--line);background:#fff">' +
      '<h3 style="font-size:15px">信息详情与审核</h3><button class="icon-btn" data-close>✕</button>' +
      '</div>' +
      '<div class="di-drawer-body" style="padding:20px;overflow-y:auto;flex:1"></div>' +
      '<div class="di-drawer-foot" style="padding:14px 20px;border-top:1px solid var(--line);background:#fafbfc"></div>';
    backdrop.appendChild(panel);
    document.body.appendChild(backdrop);
    STATE.drawer = { close: function () { backdrop.remove(); STATE.drawer = null; } };
    panel.querySelector('[data-close]').addEventListener('click', STATE.drawer.close);
    backdrop.addEventListener('click', function (e) { if (e.target === backdrop) STATE.drawer.close(); });
    document.addEventListener('keydown', function diKey(e) { if (e.key === 'Escape') STATE.drawer.close(); });

    loadRecordDetail(id, panel.querySelector('.di-drawer-body'), panel.querySelector('.di-drawer-foot'), STATE.drawer);
  }

  function loadRecordDetail(id, body, foot, drawerRef) {
    body.innerHTML = A.loading('加载详情…');
    foot.innerHTML = '';
    A.api('GET', '/api/admin/device-info/records/' + id).then(function (r) {
      var rec = r.item;
      renderRecordDetail(rec, body, foot, drawerRef);
    }).catch(function (e) {
      body.innerHTML = '<div class="panel-body" style="padding:12px">加载失败：' + esc(e.message) + '</div>';
    });
  }

  function renderRecordDetail(rec, body, foot, drawerRef) {
    var cat = CATEGORIES.find(function (c) { return c.code === rec.category_code; }) || {};
    var fields = SCHEMA_FIELDS[rec.category_code] || [];
    var payload = rec.detail_payload || {};
    var isCreds = rec.category_code === 'credentials';

    var publicHead = '' +
      '<div class="di-section"><div class="di-section-title">基础与来源信息</div>' +
      '<table class="table di-detail-table" style="font-size:13px">' +
      '<tr><td style="width:110px">信息类型</td><td>' + esc(rec.category_name) + '</td></tr>' +
      '<tr><td>来源设备</td><td>' + esc(rec.device_name) + ' (' + esc(rec.device_uid) + ')' + '</td></tr>' +
      '<tr><td>目标项目与任务</td><td>' + nz(rec.task_ref) + '</td></tr>' +
      '<tr><td>关联会员</td><td>' + nz(rec.member_name) + '</td></tr>' +
      '<tr><td>采集时间</td><td>' + fmt(rec.collected_at || rec.created_at) + '</td></tr>' +
      '<tr><td>数据性质</td><td>' + sourceBadge(rec.data_source_type) + '</td></tr>' +
      '<tr><td>能力状态</td><td>' + capBadge(rec.capability_status) + '</td></tr>' +
      '</table></div>';

    var dynamic = '' +
      '<div class="di-section"><div class="di-section-title">动态字段展示区（' + esc(cat.name) + '）</div>' +
      '<table class="table di-detail-table" style="font-size:13px">' +
      fields.map(function (f) {
        var v = payload[f.k];
        var show = isCreds && f.k === 'sensitive_field' ? maskSensitive(v) : nz(v);
        return '<tr><td style="width:140px">' + esc(f.label) + '</td><td>' + show + '</td></tr>';
      }).join('') +
      '</table></div>';

    var compliance = '' +
      '<div class="di-section"><div class="di-section-title">合规与证据信息</div>' +
      '<table class="table di-detail-table" style="font-size:13px">' +
      '<tr><td>授权范围</td><td>' + nz(rec.auth_scope) + '（设备：' + nz(rec.device_name) + '）</td></tr>' +
      '<tr><td>授权依据</td><td>' + nz(rec.auth_basis) + '</td></tr>' +
      '<tr><td>证据编号</td><td>' + nz(rec.evidence_id) + '</td></tr>' +
      '<tr><td>关联报告</td><td>' + nz(rec.report_ref) + '</td></tr>' +
      '<tr><td>敏感程度</td><td>' + esc(rec.sensitivity_level || '低') + '</td></tr>' +
      '<tr><td>风险等级</td><td>' + esc(rec.risk_level || '低') + '</td></tr>' +
      '</table></div>';

    var reviewState = rec.review_status === '待审核'
      ? '<span class="badge warn">待审核</span>'
      : (rec.review_status === '允许留存' ? '<span class="badge ok">允许留存</span>' : '<span class="badge danger">拒绝留存</span>');
    var storageLine = rec.is_stored ? ('保存位置：' + nz(rec.storage_location) + '；留存至：' + fmt(rec.retention_until)) : '未保存';
    var reviewerLine = rec.reviewer_name ? ('审核人：' + esc(rec.reviewer_name) + '；备注：' + nz(rec.review_note)) : '尚未审核';

    var governance = '' +
      '<div class="di-section"><div class="di-section-title">数据留存与管理审核</div>' +
      '<table class="table di-detail-table" style="font-size:13px">' +
      '<tr><td>是否保存</td><td>' + (rec.is_stored ? '是' : '否') + '</td></tr>' +
      '<tr><td>保存与留存</td><td>' + storageLine + '</td></tr>' +
      '<tr><td>当前审核状态</td><td>' + reviewState + '</td></tr>' +
      '<tr><td>审核记录</td><td>' + reviewerLine + '</td></tr>' +
      '</table></div>' +
      '<div class="di-review-form" style="margin-top:14px;padding:14px;border:1px solid var(--line);border-radius:9px;background:#fbfcfe">' +
      '<div style="font-size:12.5px;font-weight:600;color:var(--ink-2);margin-bottom:8px">管理员审核操作</div>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:8px">' +
      '<label style="font-size:12.5px;color:var(--ink-2)">操作</label>' +
      '<select id="diReviewAction" style="border:1px solid var(--line);border-radius:8px;padding:6px 10px;font-size:13px">' +
      '<option value="approve_retain">允许留存</option>' +
      '<option value="reject_retain">拒绝留存（清理数据）</option>' +
      '</select>' +
      '</div>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:8px">' +
      '<label style="font-size:12.5px;color:var(--ink-2)">留存天数</label>' +
      '<input id="diReviewDays" type="number" min="0" value="90" style="border:1px solid var(--line);border-radius:8px;padding:6px 10px;font-size:13px;width:120px">' +
      '<span class="hint" style="font-size:12px;color:var(--muted)">允许留存时生效，0 表示不限期</span>' +
      '</div>' +
      '<div class="field" style="margin-bottom:8px"><label>审核备注</label><textarea id="diReviewNote" rows="2" placeholder="请输入审核备注（可选）" style="border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-size:13px;width:100%"></textarea></div>' +
      '<div style="display:flex;gap:8px">' +
      '<button class="btn btn-primary" id="diReviewSubmit">提交审核</button>' +
      '<button class="btn btn-ghost" id="diReviewCancel">取消</button>' +
      '</div>' +
      '<p class="small muted" style="margin:6px 0 0">拒绝留存将自动清理敏感负载，审计会写入后台操作日志。</p>' +
      '</div>';

    body.innerHTML = publicHead + dynamic + compliance + governance;

    var disabled = rec.review_status !== '待审核';
    var submitBtn = foot.querySelector ? null : null;
    // render action buttons in foot
    foot.innerHTML = '' +
      '<div style="display:flex;gap:8px">' +
      (disabled ? '<span class="badge">已审核，不可重复操作</span>' :
        '<button class="btn btn-primary btn-sm" id="diQuickApprove">允许留存</button>' +
        '<button class="btn btn-danger btn-sm" id="diQuickReject">拒绝留存</button>') +
      '</div>';

    if (!disabled) {
      $('#diQuickApprove').addEventListener('click', function () { doReview(rec.id, 'approve_retain', 90, '', drawerRef); });
      $('#diQuickReject').addEventListener('click', function () { doReview(rec.id, 'reject_retain', 0, '', drawerRef); });
    }

    // inline form submit
    var formSubmit = $('#diReviewSubmit', body);
    var formCancel = $('#diReviewCancel', body);
    if (formSubmit) {
      formSubmit.addEventListener('click', function () {
        if (disabled) return;
        var action = $('#diReviewAction', body).value;
        var days = Number($('#diReviewDays', body).value || 0);
        var note = $('#diReviewNote', body).value.trim();
        doReview(rec.id, action, days, note, drawerRef);
      });
      formCancel.addEventListener('click', function () {
        $('#diReviewNote', body).value = '';
        $('#diReviewDays', body).value = 90;
      });
    }
  }

  function doReview(id, action, days, note, drawerRef) {
    A.api('POST', '/api/admin/device-info/records/' + id + '/review', { action: action, retention_days: days, note: note }).then(function () {
      A.toast(action === 'approve_retain' ? '已允许留存' : '已拒绝留存并清理数据', 'ok');
      if (drawerRef && drawerRef.close) drawerRef.close();
      // refresh current category records if open
      if (STATE.category && STATE.device) {
        openCategory(STATE.category);
      }
    }).catch(function (e) { A.toast(e.message, 'err'); });
  }

  /* ---------------- router entry ---------------- */

  A.route('device_info', function (params, root) {
    STATE.device = null;
    STATE.category = null;
    STATE.records = [];
    if (STATE.drawer) { STATE.drawer.close(); STATE.drawer = null; }
    loadDevices();
  });

})(window.Admin);
