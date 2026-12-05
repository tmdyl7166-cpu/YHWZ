/* 用户行为监控与风险预警 */
(function (A) {
  'use strict';
  var esc = A.esc;
  var activeTab = 'online';
  var query = '';
  var visitPage = 1;
  var eventPage = 1;
  var eventType = '';
  var visitPageSize = 50;
  var eventPageSize = 50;
  var timer = null;
  var analyticsListener = null;

  function fmt(value) {
    return String(value || '').slice(0, 16).replace('T', ' ') || '—';
  }

  var eventNames = {
    page_view: '页面访问',
    click: '点击操作',
    form_submit: '表单提交',
    member_action: '会员操作',
    heartbeat: '在线心跳'
  };
  var actionNames = {
    login: '登录',
    registration: '注册',
    logout: '退出登录',
    activation_request: '提交积分活动申请',
    binding_request: '提交绑定申请',
    profile_update: '修改个人资料',
    password_change: '修改密码'
  };
  var alertNames = {
    login_failures: '短时间内多次登录失败',
    event_burst: '短时间内行为事件过多',
    non_whitelisted_country: '访问来源国家不在白名单'
  };

  function chart(items, getLabel, getValue, description) {
    var rows = (items || []).slice(0, 8);
    if (!rows.length) return '<div class="chart-empty">暂无足够数据绘制图表</div>';
    var max = Math.max.apply(null, rows.map(function (item) { return Number(getValue(item)) || 0; })) || 1;
    return '<div class="chart-bars" role="img" aria-label="' + esc(description) + '">' +
      rows.map(function (item) {
        var value = Number(getValue(item)) || 0;
        var width = Math.max(value ? 3 : 0, Math.min(100, Math.round(value * 100 / max)));
        return '<div class="chart-row"><span class="chart-label" title="' + esc(getLabel(item)) + '">' +
          esc(getLabel(item)) + '</span><span class="chart-track"><i style="width:' + width + '%"></i></span>' +
          '<b>' + value.toLocaleString() + '</b></div>';
      }).join('') + '</div>';
  }

  function countryText(item) {
    return item.country_name
      ? esc(item.country_name) + (item.country_code ? ' (' + esc(item.country_code) + ')' : '')
      : '地区未知';
  }

  function load(root) {
    var visitQuery = '?page=' + visitPage + '&limit=' + visitPageSize +
      (query ? '&q=' + encodeURIComponent(query) : '');
    var eventQuery = '?page=' + eventPage + '&limit=' + eventPageSize +
      (eventType ? '&type=' + encodeURIComponent(eventType) : '');
    Promise.all([
      A.api('GET', '/api/admin/analytics/overview'),
      A.api('GET', '/api/admin/visitors/online'),
      A.api('GET', '/api/admin/analytics/events' + eventQuery),
      A.api('GET', '/api/admin/security/alerts'),
      A.api('GET', '/api/admin/security/alerts?status=resolved'),
      A.api('GET', '/api/admin/analytics/cohorts'),
      A.can('visitors')
        ? A.api('GET', '/api/visitors' + visitQuery)
        : Promise.resolve({ items: [], total: 0, page: 1, pages: 1 })
    ]).then(function (results) {
      render(root, results[0], results[1], results[2], results[3], results[4], results[5], results[6]);
    }).catch(function (error) {
      root.innerHTML = '<div class="panel"><div class="panel-body">' + esc(error.message) + '</div></div>';
    });
  }

  function render(root, overview, online, events, alerts, resolved, cohorts, visits) {
    if (activeTab === 'visits' && !A.can('visitors')) activeTab = 'online';
    var summary = overview.summary || {};
    var topPages = (overview.topPages || []).map(function (item) {
      return '<tr><td><code>' + esc(item.page) + '</code></td><td>' + Number(item.count) + '</td></tr>';
    }).join('');
    var topPagesChart = (overview.topPages || []).map(function (item) {
      return { name: item.page, count: Number(item.count) };
    });
    var onlineRows = (online.items || []).map(function (item) {
      var identity = item.username
        ? esc(item.nickname || item.username) + '<div class="cell-sub">' + esc(item.username) + '</div>'
        : '<span class="muted">匿名访客</span>';
      var riskClass = item.risk_level === 'high' ? 'danger' : item.risk_level === 'medium' ? 'warn' : 'ok';
      var riskLabel = item.risk_level === 'high' ? '高' : item.risk_level === 'medium' ? '中' : '低';
      return '<tr' + (item.outside_allowlist ? ' class="geo-risk-row"' : '') + '>' +
        '<td>' + identity + '</td>' +
        '<td><code>' + esc(item.current_path) + '</code><div class="cell-sub">来源：' + esc(item.referrer || '直接访问') + '</div></td>' +
        '<td>' + esc(item.device_type) + '<div class="cell-sub">' + esc(item.os) + ' · ' + esc(item.browser) + '</div></td>' +
        '<td>' + (item.ip ? '<code>' + esc(item.ip) + '</code><div class="cell-sub ' + (item.outside_allowlist ? 'geo-risk-text' : '') + '">' +
          countryText(item) + (item.outside_allowlist ? ' · 非白名单' : '') + '</div>' : '<span class="muted">IP / 地区仅对访问记录授权管理员显示</span>') + '</td>' +
        '<td><span class="badge ' + riskClass + '">' + riskLabel + ' · ' + Number(item.risk_score) + '</span>' +
          '<div class="cell-sub">' + esc((item.risk_reasons || []).join('；') || '暂无触发规则') + '</div></td>' +
        '<td>' + Math.floor(Number(item.page_seconds) / 60) + '分' + (Number(item.page_seconds) % 60) + '秒</td>' +
        '<td class="small muted">' + fmt(item.last_seen) + '</td>' +
        '<td><button class="link-btn" data-activity="' + esc(item.visitor_id) + '">行为轨迹</button></td>' +
        '</tr>';
    }).join('');

    var eventRows = (events.items || []).map(function (item) {
      var outcome = item.outcome === 'success' ? '<span class="badge ok">成功</span>'
        : item.outcome === 'failure' ? '<span class="badge danger">失败</span>' : '—';
      return '<tr' + (item.outside_allowlist ? ' class="geo-risk-row"' : '') + '><td class="small muted">' + fmt(item.created_at) + '</td>' +
        '<td>' + esc(item.username ? (item.nickname || item.username) : '匿名访客') + '</td>' +
        '<td>' + esc(eventNames[item.event_type] || '其他行为') + '</td><td><code>' + esc(item.page) + '</code></td>' +
        '<td>' + esc(actionNames[item.label] || item.label || '未提供操作说明') + '</td>' +
        '<td>' + (item.ip ? '<code>' + esc(item.ip) + '</code><div class="cell-sub ' + (item.outside_allowlist ? 'geo-risk-text' : '') + '">' +
          countryText(item) + (item.outside_allowlist ? ' · 非白名单' : '') + '</div>' : '—') + '</td><td>' + outcome + '</td></tr>';
    }).join('');

    function alertRows(items, canResolve) {
      return (items || []).map(function (item) {
        return '<tr' + (item.outside_allowlist ? ' class="geo-risk-row"' : '') + '><td><span class="badge ' + (item.severity === 'high' ? 'danger' : 'warn') + '">' +
          (item.severity === 'high' ? '高风险' : '需关注') + '</span></td>' +
          '<td>' + esc(item.description) + '<div class="cell-sub">' + esc(alertNames[item.rule] || '访问异常，需要人工核查') + '</div></td>' +
          '<td>' + esc(item.username ? (item.nickname || item.username) : '匿名访客') + '</td>' +
          '<td>' + (item.ip ? '<code>' + esc(item.ip) + '</code><div class="cell-sub ' + (item.outside_allowlist ? 'geo-risk-text' : '') + '">' +
            countryText(item) + (item.outside_allowlist ? ' · 非白名单' : '') + '</div>' : '—') + '</td>' +
          '<td class="small muted">' + fmt(item.created_at) + '</td>' +
          '<td>' + (canResolve && item.status === 'open'
            ? '<button class="link-btn" data-resolve="' + Number(item.id) + '">标记已处理</button>'
            : esc(item.status === 'resolved' ? '已处理' : '待核查')) + '</td></tr>';
      }).join('');
    }

    var visitRows = (visits.items || []).map(function (item) {
      var visitor = item.username
        ? esc(item.nickname || item.username) + '<div class="cell-sub">' + esc(item.username) + '</div>'
        : '<span class="muted">匿名访客</span>';
      return '<tr' + (item.outside_allowlist ? ' class="geo-risk-row"' : '') + '><td class="small">' + esc(item.ip || 'IP 未记录') + '</td>' +
        '<td class="' + (item.outside_allowlist ? 'geo-risk-text' : '') + '">' + countryText(item) +
          (item.outside_allowlist ? '<div><span class="badge danger">非白名单国家</span></div>' : '') + '</td>' +
        '<td>' + visitor + '</td><td><code>' + esc(item.path) + '</code></td>' +
        '<td>' + esc(item.device_type) + '<div class="cell-sub">' + esc(item.os) + '</div></td>' +
        '<td>' + esc(item.browser) + '</td><td class="small muted">' + fmt(item.created_at) + '</td></tr>';
    }).join('');

    var tabs = [
      ['online', '实时在线'],
      ['events', '行为事件'],
      ['alerts', '风险告警'],
      ['cohorts', '留存 / 转化']
    ];
    if (A.can('visitors')) tabs.push(['visits', '访问记录']);
    var tabBar = tabs.map(function (tab) {
      return '<button class="tab' + (activeTab === tab[0] ? ' is-active' : '') +
        '" data-tab="' + tab[0] + '">' + tab[1] + '</button>';
    }).join('');
    var content = '';
    if (activeTab === 'online') {
      content = '<div class="monitor-grid"><div class="panel"><div class="panel-head"><h2>当前在线会话</h2>' +
        '<span class="small muted">最近 90 秒有活动 · 每 15 秒刷新</span></div><div class="table-wrap"><table class="table">' +
        '<thead><tr><th>访客 / 会员</th><th>当前页面 / 来源</th><th>设备 / 浏览器</th><th>IP / 国家地区</th><th>风险评分</th><th>停留时间</th><th>最近活动</th><th></th></tr></thead>' +
        '<tbody>' + (onlineRows || '<tr><td colspan="8" class="empty">暂时没有在线会话</td></tr>') + '</tbody></table></div></div>' +
        '<div class="panel"><div class="panel-head"><h2>今日热门页面</h2></div><div class="panel-body">' +
        chart(topPagesChart, function (item) { return item.name; }, function (item) { return item.count; }, '今日热门页面浏览量') +
        '</div><div class="table-wrap"><table class="table">' +
        '<thead><tr><th>页面</th><th>浏览量</th></tr></thead><tbody>' +
        (topPages || '<tr><td colspan="2" class="empty">暂无页面浏览</td></tr>') + '</tbody></table></div>' +
        '<div class="panel-body"><h3 class="detail-title">近 24 小时页面浏览量（UTC）</h3>' +
        chart(overview.trend, function (item) { return String(item.hour || '').slice(5); }, function (item) { return item.pageviews; }, '近24小时页面浏览量') +
        '<h3 class="detail-title" style="margin-top:16px">设备分布</h3>' +
        chart(overview.devices, function (item) { return item.name; }, function (item) { return item.count; }, '设备类型分布') +
        '<h3 class="detail-title" style="margin-top:16px">浏览器分布</h3>' +
        chart(overview.browsers, function (item) { return item.name; }, function (item) { return item.count; }, '浏览器分布') +
        '<h3 class="detail-title" style="margin-top:16px">访问来源</h3>' +
        chart(overview.sources, function (item) { return item.name; }, function (item) { return item.count; }, '访问来源分布') +
        '</div></div></div>';
    } else if (activeTab === 'events') {
      var eventCounts = {};
      (events.items || []).forEach(function (item) {
        eventCounts[item.event_type] = (eventCounts[item.event_type] || 0) + 1;
      });
      var eventChartData = Object.keys(eventCounts).map(function (type) {
        return { name: eventNames[type] || '其他行为', count: eventCounts[type] };
      });
      content = '<div class="panel"><div class="panel-head"><h2>行为事件</h2><select id="eventType">' +
        '<option value="">全部事件</option><option value="page_view">页面访问</option><option value="click">点击</option>' +
        '<option value="form_submit">表单提交</option><option value="member_action">会员操作</option></select></div>' +
        '<div class="panel-body"><p class="small muted">图表按当前页记录统计，用于快速看出近期行为类型；下方明细解释了用户执行的操作及服务端记录的结果。</p>' +
        chart(eventChartData, function (item) { return item.name; }, function (item) { return item.count; }, '当前页行为事件类型分布') + '</div>' +
        '<div class="table-wrap"><table class="table"><thead><tr><th>时间</th><th>用户</th><th>行为说明</th><th>页面</th><th>操作详情</th><th>IP / 国家地区</th><th>结果</th></tr></thead>' +
        '<tbody>' + (eventRows || '<tr><td colspan="7" class="empty">暂无行为事件</td></tr>') + '</tbody></table></div>' +
        '<div class="panel-foot"><span>第 ' + Number(events.page) + ' / ' + Math.max(1, Number(events.pages)) + ' 页 · 共 ' + Number(events.total) + ' 条</span>' +
        '<div><button class="btn btn-ghost btn-sm" id="eventPrev"' + (events.page <= 1 ? ' disabled' : '') + '>上一页</button> ' +
        '<button class="btn btn-ghost btn-sm" id="eventNext"' + (events.page >= events.pages ? ' disabled' : '') + '>下一页</button></div></div></div>';
    } else if (activeTab === 'alerts') {
      var alertChartData = [
        { name: '待核查', count: (alerts.items || []).length },
        { name: '已处理', count: (resolved.items || []).length }
      ];
      content = '<div class="panel"><div class="panel-head"><h2>待核查告警 <span class="small muted">' +
        (alerts.items || []).length + ' 条</span></h2></div><div class="table-wrap"><table class="table">' +
        '<thead><tr><th>级别</th><th>异常说明</th><th>用户</th><th>IP / 国家地区</th><th>时间</th><th>处理</th></tr></thead>' +
        '<tbody>' + (alertRows(alerts.items, alerts.permissions && alerts.permissions.write) ||
          '<tr><td colspan="6" class="empty">暂无待处理告警</td></tr>') + '</tbody></table></div></div>' +
        '<div class="panel" style="margin-top:16px"><div class="panel-head"><h2>告警处理状态概览</h2></div><div class="panel-body">' +
        chart(alertChartData, function (item) { return item.name; }, function (item) { return item.count; }, '待核查和已处理告警数量') + '</div></div>' +
        '<div class="panel" style="margin-top:16px"><div class="panel-head"><h2>已处理告警</h2></div>' +
        '<div class="table-wrap"><table class="table"><thead><tr><th>级别</th><th>异常说明</th><th>用户</th><th>IP / 国家地区</th><th>时间</th><th>状态</th></tr></thead>' +
        '<tbody>' + (alertRows(resolved.items, false) || '<tr><td colspan="6" class="empty">暂无历史告警</td></tr>') + '</tbody></table></div></div>';
    } else if (activeTab === 'cohorts') {
      var dailyRows = (cohorts.daily || []).map(function (item) {
        return '<tr><td>' + esc(item.day) + '</td><td>' + Number(item.visitors) + '</td>' +
        '<td>' + Number(item.leads) + '</td><td>' + Number(item.leadRate) + '%</td>' +
        '<td>' + Number(item.registrations) + '</td><td>' + Number(item.registrationRate) + '%</td></tr>';
      }).join('');
      var retentionRows = (cohorts.retention || []).map(function (item) {
        return '<tr><td>' + esc(item.day) + '</td><td>' + Number(item.visitors) + '</td>' +
        '<td>' + Number(item.day1Visitors) + ' · ' + (item.day1Rate == null ? '未成熟' : Number(item.day1Rate) + '%') + '</td>' +
        '<td>' + Number(item.day7Visitors) + ' · ' + (item.day7Rate == null ? '未成熟' : Number(item.day7Rate) + '%') + '</td></tr>';
      }).join('');
      content = '<div class="panel"><div class="panel-head"><h2>每日转化 · 最近 30 天（UTC）</h2></div>' +
        '<div class="table-wrap"><table class="table"><thead><tr><th>日期</th><th>页面访客</th><th>成功留言</th><th>留言率</th><th>成功注册</th><th>注册率</th></tr></thead>' +
        '<tbody>' + (dailyRows || '<tr><td colspan="6" class="empty">暂无转化数据</td></tr>') + '</tbody></table></div></div>' +
        '<div class="panel" style="margin-top:16px"><div class="panel-head"><h2>首次访问 cohort 留存</h2>' +
        '<span class="small muted">访客标识 · D1 / D7 精确回访率</span></div><div class="table-wrap"><table class="table">' +
        '<thead><tr><th>cohort 日期</th><th>访客数</th><th>D1 回访</th><th>D7 回访</th></tr></thead>' +
        '<tbody>' + (retentionRows || '<tr><td colspan="4" class="empty">暂无 cohort 数据</td></tr>') + '</tbody></table></div></div>';
    } else {
      var countryCounts = {};
      (visits.items || []).forEach(function (item) {
        if (!item.country_code) return;
        var key = item.country_code;
        if (!countryCounts[key]) countryCounts[key] = { name: item.country_name || key, count: 0 };
        countryCounts[key].count++;
      });
      var countryChartData = Object.keys(countryCounts).map(function (code) { return countryCounts[code]; });
      content = '<div class="panel"><div class="panel-head"><h2>前台访问记录 <span class="small muted">共 ' + Number(visits.total) + ' 条</span></h2></div>' +
        '<div class="panel-body"><p class="small muted">图表按当前页记录中的国家统计。红色记录表示该国家不在系统设置的白名单中；地区由本地 IP 数据库估算，无法识别的地址会显示“地区未知”。</p>' +
        chart(countryChartData, function (item) { return item.name; }, function (item) { return item.count; }, '当前页前台访问记录国家分布') + '</div>' +
        '<div class="toolbar" style="padding:16px 16px 0"><input id="visitorSearch" placeholder="搜索 IP、页面、设备或会员" value="' + esc(query) + '">' +
        '<button class="btn btn-ghost btn-sm" id="visitorSearchBtn">查询</button></div>' +
        '<div class="table-wrap"><table class="table"><thead><tr><th>访问 IP</th><th>国家 / 地区</th><th>访客 / 会员</th><th>页面</th><th>设备 / 系统</th><th>浏览器</th><th>访问时间</th></tr></thead>' +
        '<tbody>' + (visitRows || '<tr><td colspan="7" class="empty">暂无访问记录</td></tr>') + '</tbody></table></div>' +
        '<div class="panel-foot"><span>第 ' + Number(visits.page) + ' / ' + Math.max(1, Number(visits.pages)) + ' 页</span>' +
        '<div><button class="btn btn-ghost btn-sm" id="visitPrev"' + (visits.page <= 1 ? ' disabled' : '') + '>上一页</button> ' +
        '<button class="btn btn-ghost btn-sm" id="visitNext"' + (visits.page >= visits.pages ? ' disabled' : '') + '>下一页</button></div></div></div>';
    }

    root.innerHTML = '<div class="stat-grid monitor-stat-grid">' +
      '<div class="stat-card"><div class="label">在线访客</div><div class="value">' + Number(summary.onlineVisitors || 0) + '</div><div class="foot">' + Number(summary.onlineSessions || 0) + ' 个会话</div></div>' +
      '<div class="stat-card"><div class="label">今日访客</div><div class="value">' + Number(summary.visitorsToday || 0) + '</div><div class="foot">按匿名访客标识去重 · UTC</div></div>' +
      '<div class="stat-card"><div class="label">今日页面浏览</div><div class="value">' + Number(summary.pageviewsToday || 0) + '</div><div class="foot">页面访问次数 · UTC</div></div>' +
      '<div class="stat-card"><div class="label">注册转化率</div><div class="value">' + Number(summary.registrationRate || 0) + '%</div><div class="foot">成功注册访客 / 今日访客 · UTC</div></div>' +
      '<div class="stat-card"><div class="label">次日回访率</div><div class="value">' + Number(summary.returningRate || 0) + '%</div><div class="foot">昨日访客中今日再次访问 · UTC</div></div>' +
      '<div class="stat-card"><div class="label">待核查风险</div><div class="value">' + Number(summary.openAlerts || 0) + '</div><div class="foot">基于明确行为阈值</div></div></div>' +
      '<div class="panel"><div class="panel-body"><div class="notice">行为分析不读取表单字段值、密码、Cookie 或 Token。登录/注册和会员操作结果由服务端写入；匿名访客标识、页面与点击事件来自浏览器，可能缺失、被伪造或重置。国家地区是本地数据库对 IP 的近似判断，可能不准确；未白名单标红只用于人工核查，不会自动封禁，也不会把 IP 发给第三方定位服务。</div></div>' +
      '<div class="tabs monitor-tabs">' + tabBar + '</div><div class="monitor-content">' + content + '</div></div>';

    A.$$('.tab', root).forEach(function (button) {
      button.addEventListener('click', function () {
        activeTab = button.getAttribute('data-tab');
        load(root);
      });
    });
    A.$$('[data-activity]', root).forEach(function (button) {
      button.addEventListener('click', function () { showActivity(button.getAttribute('data-activity')); });
    });
    A.$$('[data-resolve]', root).forEach(function (button) {
      button.addEventListener('click', function () {
        A.api('POST', '/api/admin/security/alerts/' + button.getAttribute('data-resolve') + '/resolve', {})
          .then(function () { load(root); }).catch(function (error) { A.toast(error.message, 'err'); });
      });
    });
    if (activeTab === 'events') {
      var select = root.querySelector('#eventType');
      select.value = eventType;
      select.addEventListener('change', function () {
        eventType = select.value;
        eventPage = 1;
        load(root);
      });
      var eventPrev = root.querySelector('#eventPrev');
      var eventNext = root.querySelector('#eventNext');
      if (eventPrev) eventPrev.addEventListener('click', function () { eventPage--; load(root); });
      if (eventNext) eventNext.addEventListener('click', function () { eventPage++; load(root); });
    }
    if (activeTab === 'visits') {
      var searchButton = root.querySelector('#visitorSearchBtn');
      var searchInput = root.querySelector('#visitorSearch');
      searchButton.addEventListener('click', function () {
        query = searchInput.value.trim();
        visitPage = 1;
        load(root);
      });
      searchInput.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') searchButton.click();
      });
      var visitPrev = root.querySelector('#visitPrev');
      var visitNext = root.querySelector('#visitNext');
      if (visitPrev) visitPrev.addEventListener('click', function () { visitPage--; load(root); });
      if (visitNext) visitNext.addEventListener('click', function () { visitPage++; load(root); });
    }
  }

  function showActivity(visitorId) {
    A.api('GET', '/api/visitors/' + encodeURIComponent(visitorId) + '/activity').then(function (result) {
      var rows = (result.items || []).map(function (item) {
        var outcome = item.outcome === 'success' ? ' · 成功' : item.outcome === 'failure' ? ' · 失败' : '';
        return '<li><span class="dot"></span><span>' + esc(item.label || item.event_type) +
          outcome + '<div class="cell-sub">' + esc(item.event_type) + ' · ' + esc(item.page) + '</div></span>' +
          '<time>' + fmt(item.created_at) + '</time></li>';
      }).join('');
      A.modal({
        title: '用户行为轨迹',
        body: '<p class="small muted" style="margin-bottom:12px">匿名访客标识：' + esc(visitorId) +
          '<br>仅显示最近 200 条事件，不包含表单字段值。</p><ul class="timeline">' +
          (rows || '<li class="muted">暂无行为记录</li>') + '</ul>',
        wide: true,
        buttons: [{ label: '关闭' }]
      });
    }).catch(function (error) { A.toast(error.message, 'err'); });
  }

  function registerMonitor(routeName, title) {
    A.route(routeName, function (params, root) {
      A.setHeader(title, '实时会话、行为事件、风险评分与访问来源');
      A.renderTopbarActions('<button class="btn btn-ghost btn-sm" id="monitorRefresh">刷新</button>');
      if (timer) window.clearInterval(timer);
      load(root);
      if (analyticsListener) document.removeEventListener('admin-analytics', analyticsListener);
      analyticsListener = function () {
        if (A.current && A.current.name === routeName && activeTab === 'online') load(root);
      };
      document.addEventListener('admin-analytics', analyticsListener);
      timer = window.setInterval(function () {
        if (document.visibilityState === 'visible' && A.current && A.current.name === routeName &&
            activeTab === 'online' && !document.querySelector('.modal-mask')) load(root);
      }, 15000);
      document.getElementById('monitorRefresh').addEventListener('click', function () { load(root); });
    });
  }

  registerMonitor('visitors', '访问记录与用户监控');
  registerMonitor('analytics', '行为分析与风险预警');
})(window.Admin);
