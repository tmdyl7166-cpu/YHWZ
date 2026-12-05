/* 管理员告警通知中心 */
(function (A) {
  'use strict';
  var esc = A.esc;
  var status = 'unread';
  var refreshListener = null;

  function fmt(value) {
    return String(value || '').slice(0, 16).replace('T', ' ') || '—';
  }

  A.route('notifications', function (params, root) {
    A.setHeader('告警通知', '安全事件与后台提醒');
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
        var type = item.category === 'security' ? '安全告警' : item.category;
        return '<tr><td class="small muted">' + fmt(item.created_at) + '</td>' +
          '<td><span class="badge danger">' + esc(type) + '</span></td>' +
          '<td><b>' + esc(item.title) + '</b><div class="cell-sub">' + esc(item.body) + '</div></td>' +
          '<td>' + (item.status === 'read' ? '<span class="badge">已读</span>' :
            '<span class="badge warn">未读</span>') + '</td>' +
          '<td>' + (result.permissions && result.permissions.write && item.status === 'unread'
            ? '<button class="link-btn" data-read="' + Number(item.id) + '">标为已读</button>'
            : '—') + '</td></tr>';
      }).join('');
      root.innerHTML = '<div class="panel"><div class="panel-head"><h2>通知收件箱</h2>' +
        '<span class="small muted">未读 ' + Number(result.unreadCount || 0) + ' 条</span></div>' +
        '<div class="tabs"><button class="tab' + (status === 'unread' ? ' is-active' : '') +
        '" data-status="unread">未读</button><button class="tab' + (status === 'all' ? ' is-active' : '') +
        '" data-status="all">全部</button></div><div class="table-wrap"><table class="table">' +
        '<thead><tr><th>时间</th><th>类别</th><th>内容</th><th>状态</th><th>操作</th></tr></thead>' +
        '<tbody>' + (rows || '<tr><td colspan="5" class="empty">暂无通知</td></tr>') + '</tbody></table></div></div>';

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
