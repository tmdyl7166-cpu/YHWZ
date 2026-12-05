/* 管理员告警通知中心 */
(function (A) {
  'use strict';
  var esc = A.esc;
  var status = 'unread';
  var refreshListener = null;

  function fmt(value) {
    return String(value || '').slice(0, 16).replace('T', ' ') || '—';
  }

  function chart(items) {
    var counts = {};
    (items || []).forEach(function (item) {
      var label = item.category === 'security' ? '安全风险提醒' : '后台运营提醒';
      counts[label] = (counts[label] || 0) + 1;
    });
    var rows = Object.keys(counts).map(function (name) { return { name: name, count: counts[name] }; });
    if (!rows.length) return '<div class="chart-empty">当前筛选没有通知数据</div>';
    var max = Math.max.apply(null, rows.map(function (row) { return row.count; })) || 1;
    return '<div class="chart-bars" role="img" aria-label="当前通知类别分布">' +
      rows.map(function (row) {
        return '<div class="chart-row"><span class="chart-label">' + esc(row.name) + '</span>' +
          '<span class="chart-track"><i style="width:' + Math.max(3, Math.round(row.count * 100 / max)) + '%"></i></span>' +
          '<b>' + row.count + '</b></div>';
      }).join('') + '</div>';
  }

  A.route('notifications', function (params, root) {
    A.setHeader('告警通知', '用清楚的文字说明需要关注的事件；红色表示来源国家不在白名单中');
    A.renderTopbarActions(A.can('notifications', 'write')
      ? '<button class="btn btn-ghost btn-sm" id="markAllNotifications">全部标为已读</button>'
      : '');
    if (refreshListener) document.removeEventListener('admin-notification', refreshListener);
    refreshListener = function () {
      if (A.current && A.current.name === 'notifications') load(root);
    };
    document.addEventListener('admin-notification', refreshListener);
    load(root);

    var markAll = document.getElementById('markAllNotifications');
    if (markAll) markAll.addEventListener('click', function () {
      A.api('POST', '/api/admin/notifications/read-all', {}).then(function (result) {
        A.toast('已标记 ' + Number(result.count) + ' 条通知', 'ok');
        load(root);
      }).catch(function (error) { A.toast(error.message, 'err'); });
    });
  });

  function load(root) {
    root.innerHTML = A.loading();
    A.api('GET', '/api/admin/notifications?status=' + status).then(function (result) {
      var rows = (result.items || []).map(function (item) {
        var type = item.category === 'security' ? '安全风险提醒' : '后台运营提醒';
        var country = item.country_name
          ? esc(item.country_name) + (item.country_code ? ' (' + esc(item.country_code) + ')' : '')
          : '地区未知';
        return '<tr' + (item.outside_allowlist ? ' class="geo-risk-row"' : '') + '><td class="small muted">' + fmt(item.created_at) + '</td>' +
          '<td><span class="badge danger">' + esc(type) + '</span></td>' +
          '<td><b>' + esc(item.title) + '</b><div class="cell-sub">' + esc(item.body || '暂无补充说明') + '</div></td>' +
          '<td>' + (item.ip
            ? '<code>' + esc(item.ip) + '</code><div class="cell-sub ' + (item.outside_allowlist ? 'geo-risk-text' : '') + '">' +
              country + (item.outside_allowlist ? ' · 非白名单国家' : '') + '</div>'
            : '<span class="muted">IP 仅对访问记录授权管理员显示</span>') + '</td>' +
          '<td>' + (item.status === 'read' ? '<span class="badge">已读</span>' :
            '<span class="badge warn">未读</span>') + '</td>' +
          '<td>' + (result.permissions && result.permissions.write && item.status === 'unread'
            ? '<button class="link-btn" data-read="' + Number(item.id) + '">标为已读</button>'
            : '—') + '</td></tr>';
      }).join('');
      root.innerHTML = '<div class="panel"><div class="panel-head"><h2>通知收件箱</h2>' +
        '<span class="small muted">未读 ' + Number(result.unreadCount || 0) + ' 条</span></div>' +
        '<div class="panel-body"><p class="small muted">图表统计当前筛选条件下加载到的通知；逐条内容会说明异常是什么、发生时间及建议人工核查的线索。</p>' +
        chart(result.items || []) + '</div>' +
        '<div class="tabs"><button class="tab' + (status === 'unread' ? ' is-active' : '') +
        '" data-status="unread">未读</button><button class="tab' + (status === 'all' ? ' is-active' : '') +
        '" data-status="all">全部</button></div><div class="table-wrap"><table class="table">' +
        '<thead><tr><th>时间</th><th>类别</th><th>发生了什么</th><th>IP / 国家地区</th><th>状态</th><th>操作</th></tr></thead>' +
        '<tbody>' + (rows || '<tr><td colspan="6" class="empty">暂无通知</td></tr>') + '</tbody></table></div></div>';

      A.$$('[data-status]', root).forEach(function (button) {
        button.addEventListener('click', function () {
          status = button.getAttribute('data-status');
          load(root);
        });
      });
      A.$$('[data-read]', root).forEach(function (button) {
        button.addEventListener('click', function () {
          A.api('POST', '/api/admin/notifications/' + button.getAttribute('data-read') + '/read', {})
            .then(function () { load(root); })
            .catch(function (error) { A.toast(error.message, 'err'); });
        });
      });
    }).catch(function (error) {
      root.innerHTML = '<div class="panel"><div class="panel-body">' + esc(error.message) + '</div></div>';
    });
  }
})(window.Admin);
