/* 友见 CMS · 会员管理：列表、详情、资料、活跃值调整、重置密码 */
(function (A) {
  'use strict';
  var esc = A.esc;

  function fmt(iso) {
    return String(iso || '').slice(0, 16).replace('T', ' ') || '-';
  }

  function statusBadge(m) {
    return Number(m.status)
      ? '<span class="badge ok">正常</span>'
      : '<span class="badge">已停用</span>';
  }

  /* ---------------- 调整活跃值 ---------------- */
  function adjustModal(member, onDone) {
    var html = '' +
      '<div class="member-adj-head">' +
      '<div><b>' + esc(member.nickname || member.username) + '</b> <span class="muted small">' + esc(member.username) + ' · ' + esc(member.code || '') + '</span></div>' +
      '<div class="member-adj-balance">当前 <b>' + member.points + '</b> 活跃值</div>' +
      '</div>' +
      '<div class="quick-chips" id="adjChips">' +
      [10, 50, 100, 500, -10, -50, -100].map(function (v) {
        return '<button type="button" class="chip" data-v="' + v + '">' + (v > 0 ? '+' : '') + v + '</button>';
      }).join('') +
      '</div>' +
      '<div class="form-grid">' +
      '<div class="field"><label>变动活跃值（正数增加，负数扣减）</label><input type="number" id="adjDelta" step="1" placeholder="例如 100 或 -50"></div>' +
      '<div class="field"><label>变动后余额</label><input type="text" id="adjAfter" disabled value="' + member.points + '"></div>' +
      '<div class="field full"><label>说明（会写进会员的活跃值明细）</label><input type="text" id="adjNote" placeholder="例如：活动奖励 / 客服补偿 / 违规扣减"></div>' +
      '</div>' +
      '<p class="small muted" style="margin:0">活跃值变动会同时写入活跃值流水与后台操作日志，会员在「我的」里立即能看到。余额不足时扣减会被拒绝。</p>';

    var m = A.modal({
      title: '调整活跃值',
      body: html,
      buttons: [
        { label: '取消' },
        {
          label: '确认调整', className: 'btn-primary', onClick: function (close, body) {
            var delta = Number(body.querySelector('#adjDelta').value);
            var note = body.querySelector('#adjNote').value.trim();
            if (!delta) { A.toast('请填写非 0 的活跃值变动', 'err'); return false; }
            A.api('POST', '/api/members/' + member.id + '/points', { delta: delta, note: note }).then(function (r) {
              close();
              A.toast('已调整，当前余额 ' + r.balance, 'ok');
              if (onDone) onDone();
            }).catch(function (e) { A.toast(e.message, 'err'); });
          }
        }
      ]
    });

    var input = m.body.querySelector('#adjDelta');
    var after = m.body.querySelector('#adjAfter');
    function refresh() {
      var d = Number(input.value) || 0;
      after.value = Number(member.points) + d;
    }
    input.addEventListener('input', refresh);
    A.$$('#adjChips .chip', m.body).forEach(function (b) {
      b.addEventListener('click', function () {
        input.value = Number(b.getAttribute('data-v'));
        refresh();
      });
    });
  }

  /* ---------------- 重置密码 ---------------- */
  function resetPwdModal(member, onDone) {
    var m = A.modal({
      title: '重置登录密码',
      body: '<div class="form-grid"><div class="field full"><label>新密码（至少 8 位）</label>' +
        '<input type="text" id="newMemberPwd" value="' + esc(randomPwd()) + '"></div></div>' +
        '<p class="small muted" style="margin:0">重置后该会员在其它设备上的登录状态会立即失效，请把新密码通过其他渠道告知本人。</p>',
      buttons: [
        { label: '取消' },
        {
          label: '确认重置', className: 'btn-primary', onClick: function (close, body) {
            var pwd = body.querySelector('#newMemberPwd').value.trim();
            if (pwd.length < 8) { A.toast('密码至少 8 位', 'err'); return false; }
            A.api('POST', '/api/members/' + member.id + '/password', { password: pwd }).then(function () {
              close();
              A.toast('密码已重置为 ' + pwd, 'ok');
              if (onDone) onDone();
            }).catch(function (e) { A.toast(e.message, 'err'); });
          }
        }
      ]
    });
  }

  function randomPwd() {
    var s = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    var out = '';
    for (var i = 0; i < 10; i++) out += s[Math.floor(Math.random() * s.length)];
    return out;
  }

  /* ---------------- 编辑资料 ---------------- */
  function editModal(member, onDone) {
    var html = '<div class="form-grid">' +
      '<div class="field"><label>昵称</label><input id="edNick" value="' + esc(member.nickname || '') + '" maxlength="24"></div>' +
      '<div class="field"><label>等级</label><input id="edLevel" type="number" min="1" max="99" value="' + member.level + '"></div>' +
      '<div class="field full"><label>备注（仅后台可见）</label><input id="edNote" value="' + esc(member.note || '') + '" placeholder="例如：线下活动会员 / 渠道来源"></div>' +
      '<div class="field full"><label>账号状态</label><select id="edStatus">' +
      '<option value="1"' + (Number(member.status) ? ' selected' : '') + '>正常</option>' +
      '<option value="0"' + (Number(member.status) ? '' : ' selected') + '>停用（禁止登录）</option>' +
      '</select></div>' +
      '</div>';
    A.modal({
      title: '编辑资料 · ' + (member.username || ''),
      body: html,
      buttons: [
        { label: '取消' },
        {
          label: '保存', className: 'btn-primary', onClick: function (close, body) {
            var payload = {
              nickname: body.querySelector('#edNick').value.trim(),
              level: Number(body.querySelector('#edLevel').value) || 1,
              note: body.querySelector('#edNote').value.trim(),
              status: Number(body.querySelector('#edStatus').value)
            };
            A.api('PUT', '/api/members/' + member.id, payload).then(function () {
              close();
              A.toast('资料已保存', 'ok');
              if (onDone) onDone();
            }).catch(function (e) { A.toast(e.message, 'err'); });
          }
        }
      ]
    });
  }

  /* ---------------- 详情 ---------------- */
  function detailModal(id, onDone) {
    A.api('GET', '/api/members/' + id).then(function (r) {
      var mem = r.member;
      var points = r.points || [];
      var actions = r.actions || [];
      var activationRequests = r.activationRequests || [];
      var head = '<div class="member-detail-head">' +
        '<div class="member-detail-avatar">' + esc((mem.nickname || mem.username).slice(0, 1)) + '</div>' +
        '<div style="flex:1"><h3 style="margin:0 0 4px">' + esc(mem.nickname || mem.username) + ' ' + statusBadge(mem) + '</h3>' +
        '<div class="small muted">' + esc(mem.username) + ' · ' + esc(mem.code) + ' · Lv.' + mem.level + ' · 注册 ' + fmt(mem.created_at) + '</div></div>' +
        '<div class="member-detail-points"><b>' + mem.points + '</b><span>活跃值</span></div>' +
        '</div>';

      var pointsTable = A.table([
        { label: '时间', width: '130px', render: function (x) { return '<span class="small muted">' + fmt(x.created_at) + '</span>'; } },
        { label: '变动', width: '80px', render: function (x) { return '<b class="' + (x.delta > 0 ? 'plus' : 'minus') + '">' + (x.delta > 0 ? '+' : '') + x.delta + '</b>'; } },
        { label: '余额', width: '80px', key: 'balance_after' },
        { label: '说明', render: function (x) { return esc(x.note) + '<div class="small muted">' + esc(x.operator || '') + '</div>'; } }
      ], points, { emptyTitle: '暂无活跃值记录' });

      var actionTable = A.table([
        { label: '时间', width: '130px', render: function (x) { return '<span class="small muted">' + fmt(x.created_at) + '</span>'; } },
        { label: '操作', width: '110px', key: 'action' },
        { label: '说明', render: function (x) { return esc(x.detail) + '<div class="small muted">' + esc(x.ip || '') + '</div>'; } }
      ], actions, { emptyTitle: '暂无操作记录' });

      var activationTable = A.table([
        { label: '时间', width: '130px', render: function (x) { return '<span class="small muted">' + fmt(x.created_at) + '</span>'; } },
        { label: '期号 / TimeID', render: function (x) { return x.cycle_id ? 'TimeID ' + Number(x.cycle_id) : '—'; } },
        { label: '类别', key: 'category' },
        { label: '评价', render: function (x) { return esc((x.ratings || [x.rating]).join('、')); } },
        {
          label: '数量 / 单项积分',
          render: function (x) {
            var count = (x.ratings || [x.rating]).length;
            return x.unit_points ? count + ' ratings × ' + Number(x.unit_points) + ' = ' + Number(x.points) : count + ' rating(s)';
          }
        },
        { label: '扣除 / 本金+额外返还', render: function (x) { return x.cycle_id ? Number(x.points) + ' / ' + Number(x.points) + ' + ' + Number(x.bonus_points || 0) + ' (' + Number(x.bonus_percent || 0) + '%)' : Number(x.points); } },
        { label: '预计 / 实际总返还', render: function (x) { return x.cycle_id ? Number(x.reward_points) : (x.status === 'approved' ? Number(x.reward_points) : '—'); } },
        { label: '说明', render: function (x) { return esc(x.detail || x.review_note || ''); } },
        { label: '状态', render: function (x) { return esc(x.cycle_id && x.status === 'pending' ? '本轮待自动返还' : ({ pending: '待审核', approved: '已自动返还', rejected: '已驳回' })[x.status] || x.status); } },
        {
          label: '审核操作',
          render: function (x) {
            if (x.status !== 'pending' || x.cycle_id || !A.can('members', 'write')) return '';
            return '<button type="button" class="btn btn-sm btn-primary" data-activation-decision="approved" data-activation-id="' + Number(x.id) + '">批准并发放</button> ' +
              '<button type="button" class="btn btn-sm btn-ghost" data-activation-decision="rejected" data-activation-id="' + Number(x.id) + '">驳回</button>';
          }
        }
      ], activationRequests, { emptyTitle: '暂无激活赠送申请' });

      var body = head +
        '<div class="detail-cols">' +
        '<div><h4 class="detail-title">活跃值明细</h4>' + pointsTable + '</div>' +
        '<div><h4 class="detail-title">操作记录</h4>' + actionTable + '</div>' +
        '</div>' +
        '<div style="margin-top:16px"><h4 class="detail-title">激活赠送申请</h4>' + activationTable + '</div>' +
        (A.can('sessions') ? '<div style="margin-top:16px"><h4 class="detail-title">登录会话</h4><div id="memberSessions" class="small muted">正在加载会话…</div></div>' : '');

      var detailButtons = [];
      if (A.can('members', 'write')) {
        detailButtons.push(
          { label: '调整活跃值', onClick: function (close) { close(); adjustModal(mem, function () { detailModal(id, onDone); }); }, keepOpen: false },
          { label: '重置密码', onClick: function (close) { close(); resetPwdModal(mem, onDone); } },
          { label: '编辑资料', className: 'btn-primary', onClick: function (close) { close(); editModal(mem, function () { detailModal(id, onDone); }); } }
        );
      }
      detailButtons.push({ label: '关闭' });
      var m = A.modal({
        title: '会员详情',
        wide: true,
        body: body,
        buttons: detailButtons
      });
      if (A.can('sessions')) {
        var sessionsRoot = m.body.querySelector('#memberSessions');
        A.api('GET', '/api/members/' + mem.id + '/sessions').then(function (result) {
          var sessions = result.items || [];
          var rows = sessions.map(function (session) {
            return '<tr><td>' + (session.is_current ? '<span class="badge ok">当前请求</span>' : '—') +
              '<div class="cell-sub">' + fmt(session.created_at) + ' · 到期 ' +
              fmt(new Date(Number(session.expires_at)).toISOString()) + '</div></td>' +
              '<td>' + esc(session.ip || 'Unknown') + '</td><td class="small">' + esc(session.user_agent || 'Unknown') + '</td>' +
              '<td>' + (A.can('sessions', 'write')
                ? '<button class="link-btn danger" type="button" data-revoke-session="' + esc(session.session_id) + '">注销</button>'
                : '—') + '</td></tr>';
          }).join('');
          sessionsRoot.innerHTML = '<div class="table-wrap"><table class="table"><thead><tr><th>创建 / 到期</th><th>IP</th><th>设备信息</th><th>操作</th></tr></thead><tbody>' +
            (rows || '<tr><td colspan="4" class="empty">没有有效登录会话</td></tr>') + '</tbody></table></div>';
          A.$$('[data-revoke-session]', sessionsRoot).forEach(function (button) {
            button.addEventListener('click', function () {
              var sessionId = button.getAttribute('data-revoke-session');
              A.confirm('立即注销该会员的此设备会话？', true).then(function (confirmed) {
                if (!confirmed) return;
                A.api('POST', '/api/members/' + mem.id + '/sessions/' + encodeURIComponent(sessionId) + '/revoke', {})
                  .then(function () {
                    A.toast('会员会话已注销', 'ok');
                    m.close();
                    detailModal(id, onDone);
                  })
                  .catch(function (error) { A.toast(error.message, 'err'); });
              });
            });
          });
        }).catch(function (error) {
          sessionsRoot.innerHTML = '<span class="text-danger">' + esc(error.message) + '</span>';
        });
      }
      m.body.querySelectorAll('[data-activation-decision]').forEach(function (button) {
        button.addEventListener('click', function () {
          var requestId = Number(button.getAttribute('data-activation-id'));
          var decision = button.getAttribute('data-activation-decision');
          var request = activationRequests.find(function (item) { return Number(item.id) === requestId; });
          var actionText = decision === 'approved' ? '批准并发放申请积分' : '驳回申请';
          A.confirm('确定' + actionText + '（' + (request ? request.points : 0) + '）？', decision !== 'approved').then(function (confirmed) {
            if (!confirmed) return;
            A.api('POST', '/api/members/' + mem.id + '/activation-requests/' + requestId + '/review', { decision: decision }).then(function (result) {
              A.toast(decision === 'approved' ? '审核通过，已发放 ' + result.request.balance + ' 活跃值' : '申请已驳回', 'ok');
              detailModal(id, onDone);
            }).catch(function (e) { A.toast(e.message, 'err'); });
          });
        });
      });
    }).catch(function (e) { A.toast(e.message, 'err'); });
  }

  /* ---------------- 新建 ---------------- */
  function createModal(onDone) {
    A.modal({
      title: '新建会员',
      body: '<div class="form-grid">' +
        '<div class="field"><label>用户名（4-20 位字母/数字/下划线）</label><input id="newU" autocomplete="off"></div>' +
        '<div class="field"><label>昵称</label><input id="newN" maxlength="24"></div>' +
        '<div class="field"><label>初始密码（至少 8 位）</label><input id="newP" value="' + esc(randomPwd()) + '"></div>' +
        '<div class="field"><label>等级</label><input id="newL" type="number" min="1" max="99" value="1"></div>' +
        '<div class="field"><label>初始活跃值</label><input id="newPts" type="number" step="1" value="0"></div>' +
        '<div class="field"><label>备注</label><input id="newNote" placeholder="仅后台可见"></div>' +
        '</div>',
      buttons: [
        { label: '取消' },
        {
          label: '创建', className: 'btn-primary', onClick: function (close, body) {
            var payload = {
              username: body.querySelector('#newU').value.trim(),
              nickname: body.querySelector('#newN').value.trim(),
              password: body.querySelector('#newP').value,
              level: Number(body.querySelector('#newL').value) || 1,
              points: Number(body.querySelector('#newPts').value) || 0,
              note: body.querySelector('#newNote').value.trim()
            };
            A.api('POST', '/api/members', payload).then(function () {
              close();
              A.toast('会员已创建', 'ok');
              if (onDone) onDone();
            }).catch(function (e) { A.toast(e.message, 'err'); });
          }
        }
      ]
    });
  }

  function inviteModal() {
    var modal = A.modal({
      title: '邀请码管理',
      wide: true,
      body: '<div class="panel-body">正在加载邀请码…</div>',
      buttons: [{ label: '关闭' }]
    });

    function render() {
      A.api('GET', '/api/invites').then(function (result) {
        var canWrite = result.permissions && result.permissions.write;
        var rows = (result.items || []).map(function (item) {
          var status = item.status === 'available' ? '未使用' : item.status === 'used' ? '已使用' : '已撤销';
          var user = item.used_by ? '会员 #' + item.used_by : '—';
          return '<tr><td><code>' + esc(item.code) + '</code></td><td>' + status + '</td><td>' + user +
            '</td><td>' + fmt(item.created_at) + '</td><td>' +
            (canWrite && item.status === 'available'
              ? '<button class="link-btn danger" type="button" data-revoke-invite="' + Number(item.id) + '">撤销</button>'
              : '—') + '</td></tr>';
        }).join('');
        modal.body.innerHTML = (canWrite
          ? '<div class="toolbar"><label>生成数量 <input id="inviteCount" type="number" min="1" max="50" value="1"></label>' +
            '<button class="btn btn-primary btn-sm" type="button" data-create-invites>生成邀请码</button></div>'
          : '<p class="small muted">当前账号仅可查看邀请码。</p>') +
          '<div class="table-wrap"><table class="mini-table"><thead><tr><th>邀请码</th><th>状态</th><th>使用者</th><th>创建时间</th><th>操作</th></tr></thead>' +
          '<tbody>' + (rows || '<tr><td colspan="5">暂无邀请码</td></tr>') + '</tbody></table></div>';
      }).catch(function (error) {
        modal.body.innerHTML = '<div class="panel-body">' + esc(error.message) + '</div>';
      });
    }

    modal.body.addEventListener('click', function (event) {
      var createButton = event.target.closest('[data-create-invites]');
      if (createButton) {
        var count = Number(modal.body.querySelector('#inviteCount').value);
        A.api('POST', '/api/invites', { count: count }).then(function () {
          A.toast('邀请码已生成', 'ok');
          render();
        }).catch(function (error) { A.toast(error.message, 'err'); });
        return;
      }
      var revokeButton = event.target.closest('[data-revoke-invite]');
      if (revokeButton) {
        var inviteId = Number(revokeButton.getAttribute('data-revoke-invite'));
        A.confirm('确定撤销此未使用的邀请码？', true).then(function (confirmed) {
          if (!confirmed) return;
          A.api('DELETE', '/api/invites/' + inviteId).then(function () {
            A.toast('邀请码已撤销', 'ok');
            render();
          }).catch(function (error) { A.toast(error.message, 'err'); });
        });
      }
    });
    render();
  }

  function bindingFieldRow(field) {
    field = field || {};
    var type = field.type || 'text';
    return '<div class="panel-body" data-binding-row style="border-top:1px solid #eef1f6">' +
      '<div class="form-grid">' +
      '<div class="field"><label>字段标识</label><input data-binding-key value="' + esc(field.key || '') + '" placeholder="例如 member_code"></div>' +
      '<div class="field"><label>字段名称</label><input data-binding-label value="' + esc(field.label || '') + '" maxlength="60" placeholder="例如会员编号"></div>' +
      '<div class="field"><label>字段类型</label><select data-binding-type>' +
      ['text', 'email', 'tel', 'textarea', 'select'].map(function (value) {
        return '<option value="' + value + '"' + (type === value ? ' selected' : '') + '>' +
          ({ text: '单行文本', email: '邮箱', tel: '电话', textarea: '多行文本', select: '下拉选项' })[value] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="field"><span class="label">是否必填</span><label class="checkbox"><input type="checkbox" data-binding-required ' +
      (field.required ? 'checked' : '') + '> 必填</label></div>' +
      '<div class="field full" data-options-wrap style="' + (type === 'select' ? '' : 'display:none') + '">' +
      '<label>下拉选项（每行一项）</label><textarea data-binding-options rows="3" placeholder="选项一&#10;选项二">' +
      esc((field.options || []).join('\n')) + '</textarea></div>' +
      '<div class="field full"><button type="button" class="link-btn danger" data-remove-binding-field>移除此字段</button></div>' +
      '</div></div>';
  }

  function bindingConfigModal() {
    A.api('GET', '/api/member-bindings/config').then(function (result) {
      var fields = result.fields || [];
      var modal = A.modal({
        title: '配置绑定申请表单',
        wide: true,
        body: '<p class="small muted">最多 20 个字段；不可配置密码或令牌字段。会员提交的信息将保存并供有会员管理权限的管理员审核。</p>' +
          '<div id="bindingConfigFields"></div><button type="button" class="btn btn-ghost btn-sm" data-add-binding-field>+ 添加字段</button>',
        buttons: [
          { label: '取消' },
          {
            label: '保存配置', className: 'btn-primary', onClick: function (close, body) {
              var payload = [];
              var invalid = false;
              A.$$('[data-binding-row]', body).forEach(function (row, index) {
                var options = row.querySelector('[data-binding-options]').value.split('\n').map(function (value) { return value.trim(); }).filter(Boolean);
                var item = {
                  key: row.querySelector('[data-binding-key]').value.trim(),
                  label: row.querySelector('[data-binding-label]').value.trim(),
                  type: row.querySelector('[data-binding-type]').value,
                  required: row.querySelector('[data-binding-required]').checked
                };
                if (item.type === 'select') item.options = options;
                if (!item.key || !item.label) invalid = true;
                payload.push(item);
              });
              if (invalid) { A.toast('请填写每个字段的标识和名称', 'err'); return false; }
              A.api('PUT', '/api/member-bindings/config', { fields: payload }).then(function () {
                close();
                A.toast('绑定表单配置已保存', 'ok');
              }).catch(function (error) { A.toast(error.message, 'err'); });
              return false;
            }
          }
        ]
      });
      var list = modal.body.querySelector('#bindingConfigFields');
      function addRow(field) {
        list.insertAdjacentHTML('beforeend', bindingFieldRow(field));
      }
      fields.forEach(addRow);
      modal.body.querySelector('[data-add-binding-field]').addEventListener('click', function () {
        addRow({ key: 'field_' + Date.now().toString(36), type: 'text', required: false });
      });
      list.addEventListener('change', function (event) {
        if (event.target.matches('[data-binding-type]')) {
          event.target.closest('[data-binding-row]').querySelector('[data-options-wrap]').style.display =
            event.target.value === 'select' ? '' : 'none';
        }
      });
      list.addEventListener('click', function (event) {
        var remove = event.target.closest('[data-remove-binding-field]');
        if (remove) remove.closest('[data-binding-row]').remove();
      });
    }).catch(function (error) { A.toast(error.message, 'err'); });
  }

  function bindingRequestModal(id, onDone) {
    A.api('GET', '/api/member-bindings/' + id).then(function (result) {
      var request = result.request;
      var rows = (request.fields || []).map(function (field) {
        return '<div class="field"><label>' + esc(field.label || field.key) + '</label><div style="white-space:pre-wrap;overflow-wrap:anywhere">' +
          esc(request.values[field.key] || '—') + '</div></div>';
      }).join('');
      var canWrite = A.can('members', 'write');
      var modal = A.modal({
        title: '绑定申请详情 · ' + (request.username || ''),
        wide: true,
        body: '<p class="small muted">申请时间：' + fmt(request.created_at) + ' · 状态：' +
          esc(({ pending: '待审核', approved: '已通过', rejected: '已驳回' })[request.status] || request.status) + '</p>' +
          '<div class="form-grid">' + rows + '</div>' +
          '<div class="field full"><label>审核备注</label><textarea id="bindingReviewNote" maxlength="500" rows="3">' +
          esc(request.review_note || '') + '</textarea></div>',
        buttons: [
          { label: '关闭' }
        ]
      });
      if (request.status !== 'pending' || !canWrite) return;
      var footer = modal.mask.querySelector('.modal-foot');
      [
        { decision: 'rejected', label: '驳回', className: 'btn-danger' },
        { decision: 'approved', label: '审核通过', className: 'btn-primary' }
      ].forEach(function (action) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn ' + action.className;
        button.textContent = action.label;
        button.addEventListener('click', function () {
          button.disabled = true;
          A.api('POST', '/api/member-bindings/' + id + '/review', {
            decision: action.decision,
            reviewNote: modal.body.querySelector('#bindingReviewNote').value.trim()
          }).then(function () {
            modal.close();
            A.toast(action.decision === 'approved' ? '已审核通过' : '申请已驳回', 'ok');
            if (onDone) onDone();
          }).catch(function (error) {
            button.disabled = false;
            A.toast(error.message, 'err');
          });
        });
        footer.appendChild(button);
      });
    }).catch(function (error) { A.toast(error.message, 'err'); });
  }

  function renderBindingRequests(root) {
    A.setHeader('绑定申请审核', '查看会员提交的信息并进行审核；打开详情会记录管理员查看审计');
    A.renderTopbarActions(
      '<button class="btn btn-ghost btn-sm" id="btnMemberList">会员列表</button> ' +
      (A.can('members', 'write') ? '<button class="btn btn-primary btn-sm" id="btnBindingConfig">表单设置</button>' : '')
    );
    document.getElementById('btnMemberList').addEventListener('click', function () { location.hash = '#/members'; });
    var configButton = document.getElementById('btnBindingConfig');
    if (configButton) configButton.addEventListener('click', bindingConfigModal);
    var status = 'pending';
    var query = '';

    function load() {
      var qs = ['status=' + encodeURIComponent(status)];
      if (query) qs.push('q=' + encodeURIComponent(query));
      A.api('GET', '/api/member-bindings?' + qs.join('&')).then(function (result) {
        var items = result.items || [];
        root.innerHTML = '<div class="panel"><div class="panel-head"><h2>绑定申请</h2><span class="small muted">列表不含申请字段，点击详情后才读取个人信息</span></div>' +
          '<div class="toolbar"><input id="bindingSearch" placeholder="搜索用户名或昵称" value="' + esc(query) + '">' +
          '<select id="bindingStatus"><option value="pending"' + (status === 'pending' ? ' selected' : '') + '>待审核</option>' +
          '<option value="approved"' + (status === 'approved' ? ' selected' : '') + '>已通过</option>' +
          '<option value="rejected"' + (status === 'rejected' ? ' selected' : '') + '>已驳回</option>' +
          '<option value="all"' + (status === 'all' ? ' selected' : '') + '>全部</option></select>' +
          '<button class="btn btn-ghost btn-sm" id="bindingSearchBtn">查询</button></div>' +
          A.table([
            { label: '会员', render: function (item) { return '<b>' + esc(item.nickname || item.username) + '</b><div class="cell-sub">' + esc(item.username) + ' · #' + item.member_id + '</div>'; } },
            { label: '状态', width: '90px', render: function (item) { return esc(({ pending: '待审核', approved: '已通过', rejected: '已驳回' })[item.status] || item.status); } },
            { label: '提交时间', width: '150px', render: function (item) { return fmt(item.created_at); } },
            { label: '审核时间', width: '150px', render: function (item) { return fmt(item.reviewed_at); } },
            { label: '操作', width: '90px', render: function (item) { return '<button class="link-btn" type="button" data-binding-detail="' + Number(item.id) + '">查看详情</button>'; } }
          ], items, { emptyTitle: '暂无绑定申请' }) + '</div>';
        root.querySelector('#bindingSearchBtn').addEventListener('click', function () {
          query = root.querySelector('#bindingSearch').value.trim();
          status = root.querySelector('#bindingStatus').value;
          load();
        });
        root.querySelector('#bindingSearch').addEventListener('keydown', function (event) {
          if (event.key === 'Enter') root.querySelector('#bindingSearchBtn').click();
        });
        root.querySelector('#bindingStatus').addEventListener('change', function () {
          status = this.value;
          load();
        });
        A.$$('[data-binding-detail]', root).forEach(function (button) {
          button.addEventListener('click', function () {
            bindingRequestModal(Number(button.getAttribute('data-binding-detail')), load);
          });
        });
      }).catch(function (error) {
        root.innerHTML = '<div class="panel"><div class="panel-body">' + esc(error.message) + '</div></div>';
      });
    }
    load();
  }

  function renderActivationRequests(root) {
    A.setHeader('赠分积分明细', '查看会员赠分申请、扣除积分、本金、随机奖励与结算结果');
    A.renderTopbarActions(
      '<button class="btn btn-ghost btn-sm" id="btnMemberList">会员列表</button> ' +
      '<button class="btn btn-ghost btn-sm" id="btnSuccessEvents">喜讯管理</button>'
    );
    document.getElementById('btnMemberList').addEventListener('click', function () { location.hash = '#/members'; });
    document.getElementById('btnSuccessEvents').addEventListener('click', function () { location.hash = '#/members/success'; });
    var status = 'all';
    var query = '';

    function load() {
      A.api('GET', '/api/activation-requests?status=' + encodeURIComponent(status) + '&q=' + encodeURIComponent(query))
        .then(function (result) {
          var items = result.items || [];
          root.innerHTML = '<div class="panel"><div class="panel-head"><h2>赠分申请明细</h2><span class="small muted">最多显示最近 200 条；查看列表会写入审计日志</span></div>' +
            '<div class="toolbar"><input id="activationSearch" placeholder="搜索用户名、昵称或申请编号" value="' + esc(query) + '">' +
            '<select id="activationStatus"><option value="all"' + (status === 'all' ? ' selected' : '') + '>全部状态</option>' +
            '<option value="pending"' + (status === 'pending' ? ' selected' : '') + '>待结算 / 待审核</option>' +
            '<option value="approved"' + (status === 'approved' ? ' selected' : '') + '>已结算 / 已通过</option>' +
            '<option value="rejected"' + (status === 'rejected' ? ' selected' : '') + '>已驳回</option></select>' +
            '<button class="btn btn-ghost btn-sm" id="activationSearchBtn">查询</button></div>' +
            A.table([
              { label: '时间', width: '145px', render: function (item) { return fmt(item.created_at); } },
              { label: '会员', render: function (item) { return '<button class="link-btn" type="button" data-member-detail="' + Number(item.member_id) + '">' + esc(item.nickname || item.username) + '</button><div class="cell-sub">' + esc(item.username) + ' · 申请 #' + Number(item.id) + '</div>'; } },
              { label: '类别 / 评价', render: function (item) { return esc(item.category) + '<div class="cell-sub">' + esc((item.ratings || []).join('、')) + '</div>'; } },
              { label: 'TimeID', width: '90px', render: function (item) { return item.cycle_id ? Number(item.cycle_id) : '人工审核'; } },
              { label: '扣除积分', width: '95px', render: function (item) { return '<b>' + Number(item.points) + '</b>'; } },
              { label: '额外奖励', width: '115px', render: function (item) { return '+' + Number(item.bonus_points || 0) + ' (' + Number(item.bonus_percent || 0) + '%)'; } },
              { label: '总返还', width: '115px', render: function (item) { return item.cycle_id ? (item.status === 'pending' ? '预计 ' : '已返还 ') + Number(item.reward_points) : (item.status === 'approved' ? Number(item.reward_points) : '—'); } },
              { label: '状态', width: '110px', render: function (item) { return esc(item.cycle_id && item.status === 'pending' ? '周期待结算' : ({ pending: '待审核', approved: item.cycle_id ? '已自动返还' : '已通过', rejected: '已驳回' })[item.status] || item.status); } },
              { label: '操作', width: '110px', render: function (item) {
                if (!result.permissions.write || item.cycle_id || item.status !== 'pending') return '—';
                return '<button class="link-btn" type="button" data-review="approved" data-id="' + Number(item.id) + '" data-member="' + Number(item.member_id) + '">批准</button>' +
                  '<button class="link-btn danger" type="button" data-review="rejected" data-id="' + Number(item.id) + '" data-member="' + Number(item.member_id) + '">驳回</button>';
              } }
            ], items, { emptyTitle: '暂无赠分申请' }) + '</div>';
          root.querySelector('#activationSearchBtn').addEventListener('click', function () {
            query = root.querySelector('#activationSearch').value.trim();
            status = root.querySelector('#activationStatus').value;
            load();
          });
          root.querySelector('#activationSearch').addEventListener('keydown', function (event) {
            if (event.key === 'Enter') root.querySelector('#activationSearchBtn').click();
          });
          root.querySelector('#activationStatus').addEventListener('change', function () {
            status = this.value;
            load();
          });
          A.$$('[data-member-detail]', root).forEach(function (button) {
            button.addEventListener('click', function () { detailModal(Number(button.getAttribute('data-member-detail')), load); });
          });
          A.$$('[data-review]', root).forEach(function (button) {
            button.addEventListener('click', function () {
              var decision = button.getAttribute('data-review');
              var requestId = Number(button.getAttribute('data-id'));
              var memberId = Number(button.getAttribute('data-member'));
              A.confirm(decision === 'approved' ? '批准并发放这条申请？' : '驳回这条申请？', decision !== 'approved')
                .then(function (confirmed) {
                  if (!confirmed) return;
                  A.api('POST', '/api/members/' + memberId + '/activation-requests/' + requestId + '/review', { decision: decision })
                    .then(function () { A.toast(decision === 'approved' ? '申请已批准' : '申请已驳回', 'ok'); load(); })
                    .catch(function (error) { A.toast(error.message, 'err'); });
                });
            });
          });
        })
        .catch(function (error) { root.innerHTML = '<div class="panel"><div class="panel-body">' + esc(error.message) + '</div></div>'; });
    }
    load();
  }

  function renderSuccessEvents(root) {
    A.setHeader('喜讯管理', '仅发布已核实且相关人员同意公开的匿名喜讯；30 天后自动从前台轮播中移除');
    A.renderTopbarActions(
      '<button class="btn btn-ghost btn-sm" id="btnMemberList">会员列表</button> ' +
      '<button class="btn btn-ghost btn-sm" id="btnActivationRecords">赠分明细</button> ' +
      (A.can('members', 'write') ? '<button class="btn btn-primary btn-sm" id="btnAddSuccess">+ 添加喜讯</button>' : '')
    );
    document.getElementById('btnMemberList').addEventListener('click', function () { location.hash = '#/members'; });
    document.getElementById('btnActivationRecords').addEventListener('click', function () { location.hash = '#/members/activations'; });

    function load() {
      A.api('GET', '/api/member-success-events').then(function (result) {
        root.innerHTML = '<div class="notice" style="margin-bottom:16px">前台只显示管理员登记的匿名匹配或婚讯。不要填入真实姓名、联系方式等个人信息；添加前须确认事件真实并取得公开同意。</div>' +
          '<div class="panel">' + A.table([
            { label: '类型', width: '100px', render: function (item) { return item.event_type === 'married' ? '婚讯' : '配对成功'; } },
            { label: '匿名展示内容', key: 'public_label' },
            { label: '创建时间', width: '150px', render: function (item) { return fmt(item.created_at); } },
            { label: '前台到期', width: '150px', render: function (item) { return fmt(item.expires_at); } },
            { label: '登记管理员', width: '120px', key: 'created_by' },
            { label: '操作', width: '80px', render: function (item) {
              return result.permissions.write ? '<button class="link-btn danger" type="button" data-delete-success="' + Number(item.id) + '">删除</button>' : '—';
            } }
          ], result.items || [], { emptyTitle: '暂无已核实喜讯' }) + '</div>';
        A.$$('[data-delete-success]', root).forEach(function (button) {
          button.addEventListener('click', function () {
            A.confirm('删除该喜讯并立即从前台轮播移除？', true).then(function (confirmed) {
              if (!confirmed) return;
              A.api('DELETE', '/api/member-success-events/' + button.getAttribute('data-delete-success'))
                .then(function () { A.toast('喜讯已删除', 'ok'); load(); })
                .catch(function (error) { A.toast(error.message, 'err'); });
            });
          });
        });
      }).catch(function (error) { root.innerHTML = '<div class="panel"><div class="panel-body">' + esc(error.message) + '</div></div>'; });
    }

    var add = document.getElementById('btnAddSuccess');
    if (add) add.addEventListener('click', function () {
      A.modal({
        title: '登记匿名喜讯',
        body: '<div class="form-grid">' +
          '<div class="field"><label>喜讯类型</label><select id="successType"><option value="matched">配对成功</option><option value="married">结婚</option></select></div>' +
          '<div class="field full"><label>匿名展示内容</label><input id="successLabel" maxlength="60" placeholder="例如：一对来自上海的会员"></div>' +
          '<p class="small muted full">请勿填写真实姓名或联系方式。登记内容会在前台随机轮播 30 天。</p>' +
          '<label class="checkbox full"><input type="checkbox" id="successConsent"> 我确认该消息真实，且相关人员已同意匿名公开</label>' +
          '</div>',
        buttons: [
          { label: '取消' },
          { label: '保存并发布', className: 'btn-primary', onClick: function (close, body) {
            var payload = {
              eventType: body.querySelector('#successType').value,
              publicLabel: body.querySelector('#successLabel').value.trim(),
              consentConfirmed: body.querySelector('#successConsent').checked
            };
            A.api('POST', '/api/member-success-events', payload).then(function () {
              close();
              A.toast('喜讯已登记并发布', 'ok');
              load();
            }).catch(function (error) { A.toast(error.message, 'err'); });
            return false;
          } }
        ]
      });
    });
    load();
  }

  /* ---------------- 列表 ---------------- */
  var filter = { q: '', status: '' };

  A.route('members', function (params, root) {
    if (params[0] === 'bindings') {
      renderBindingRequests(root);
      return;
    }
    if (params[0] === 'activations') {
      renderActivationRequests(root);
      return;
    }
    if (params[0] === 'success') {
      renderSuccessEvents(root);
      return;
    }
    A.setHeader('会员管理', '会员账号、等级与活跃值；活跃值只能由管理员调整，不涉及充值提现');
    A.renderTopbarActions(
      '<button class="btn btn-ghost btn-sm" id="btnBindingRequests">绑定审核</button> ' +
      '<button class="btn btn-ghost btn-sm" id="btnActivationRecords">赠分明细</button> ' +
      '<button class="btn btn-ghost btn-sm" id="btnSuccessEvents">喜讯管理</button> ' +
      (A.can('members', 'write') ? '<button class="btn btn-ghost btn-sm" id="btnBindingConfigTop">绑定表单设置</button>' : '')
    );
    document.getElementById('btnBindingRequests').addEventListener('click', function () { location.hash = '#/members/bindings'; });
    document.getElementById('btnActivationRecords').addEventListener('click', function () { location.hash = '#/members/activations'; });
    document.getElementById('btnSuccessEvents').addEventListener('click', function () { location.hash = '#/members/success'; });
    var configTop = document.getElementById('btnBindingConfigTop');
    if (configTop) configTop.addEventListener('click', bindingConfigModal);

    function load() {
      var qs = [];
      if (filter.q) qs.push('q=' + encodeURIComponent(filter.q));
      if (filter.status !== '') qs.push('status=' + filter.status);
      A.api('GET', '/api/members' + (qs.length ? '?' + qs.join('&') : '')).then(function (r) {
        var canWrite = r.permissions && r.permissions.write;
        var rows = r.items || [];

        var html = '<div class="stat-grid stat-grid-3">' +
          '<div class="stat-card"><div class="label">会员总数</div><div class="value">' + r.summary.total + '</div><div class="foot">含已停用账号</div></div>' +
          '<div class="stat-card"><div class="label">活跃值总量</div><div class="value">' + r.summary.points + '</div><div class="foot">全站会员活跃值合计</div></div>' +
          '<div class="stat-card"><div class="label">筛选结果</div><div class="value">' + rows.length + '</div><div class="foot">按当前条件匹配</div></div>' +
          '</div>';

        html += '<div class="panel"><div class="panel-head"><h2>会员列表</h2>' +
          (canWrite ? '<div><button class="btn btn-ghost btn-sm" id="btnInviteCodes">邀请码管理</button> <button class="btn btn-primary btn-sm" id="btnNewMember">+ 新建会员</button></div>' : '<span class="small muted">当前账号仅可查看</span>') +
          '</div><div class="toolbar">' +
          '<input id="mSearch" placeholder="搜索用户名或昵称" value="' + esc(filter.q) + '">' +
          '<select id="mStatus"><option value="">全部状态</option><option value="1"' + (filter.status === '1' ? ' selected' : '') + '>正常</option><option value="0"' + (filter.status === '0' ? ' selected' : '') + '>已停用</option></select>' +
          '<button class="btn btn-ghost btn-sm" id="mSearchBtn">查询</button>' +
          '</div>';

        html += A.table([
          { label: '会员', render: function (m) { return '<a href="javascript:void(0)" class="cell-title" data-detail="' + m.id + '">' + esc(m.nickname || m.username) + '</a><div class="cell-sub">' + esc(m.username) + ' · ' + esc(m.code) + '</div>'; } },
          { label: '等级', width: '70px', render: function (m) { return 'Lv.' + m.level; } },
          { label: '活跃值', width: '90px', render: function (m) { return '<b>' + m.points + '</b>'; } },
          { label: '状态', width: '80px', render: statusBadge },
          { label: '注册时间', width: '130px', render: function (m) { return '<span class="small muted">' + fmt(m.created_at) + '</span>'; } },
          { label: '最后登录', width: '130px', render: function (m) { return '<span class="small muted">' + fmt(m.last_login_at) + '</span>'; } },
          {
            label: '操作', width: '250px', render: function (m) {
              var ops = '<button class="link-btn" data-detail="' + m.id + '">详情</button>';
              if (canWrite) {
                ops += '<button class="link-btn" data-points="' + m.id + '">调整活跃值</button>' +
                  '<button class="link-btn" data-edit="' + m.id + '">编辑</button>' +
                  '<button class="link-btn" data-pwd="' + m.id + '">重置密码</button>' +
                  '<button class="link-btn danger" data-del="' + m.id + '">删除</button>';
              }
              return ops;
            }
          }
        ], rows, { emptyTitle: '还没有会员', emptyDesc: '注册开放时，访客可在前台自助注册；也可以在这里手动创建。' });

        html += '</div>';
        root.innerHTML = html;

        var byId = {};
        rows.forEach(function (m) { byId[m.id] = m; });

        if (document.getElementById('btnNewMember')) {
          document.getElementById('btnNewMember').addEventListener('click', function () { createModal(load); });
          document.getElementById('btnInviteCodes').addEventListener('click', inviteModal);
        }
        document.getElementById('mSearchBtn').addEventListener('click', function () {
          filter.q = document.getElementById('mSearch').value.trim();
          filter.status = document.getElementById('mStatus').value;
          load();
        });
        document.getElementById('mSearch').addEventListener('keydown', function (e) {
          if (e.key === 'Enter') document.getElementById('mSearchBtn').click();
        });

        A.$$('[data-detail]', root).forEach(function (b) {
          b.addEventListener('click', function () { detailModal(Number(b.getAttribute('data-detail')), load); });
        });
        A.$$('[data-points]', root).forEach(function (b) {
          b.addEventListener('click', function () { adjustModal(byId[b.getAttribute('data-points')], load); });
        });
        A.$$('[data-edit]', root).forEach(function (b) {
          b.addEventListener('click', function () { editModal(byId[b.getAttribute('data-edit')], load); });
        });
        A.$$('[data-pwd]', root).forEach(function (b) {
          b.addEventListener('click', function () { resetPwdModal(byId[b.getAttribute('data-pwd')], load); });
        });
        A.$$('[data-del]', root).forEach(function (b) {
          b.addEventListener('click', function () {
            var m = byId[b.getAttribute('data-del')];
            A.confirm('删除会员「' + (m.nickname || m.username) + '」？其活跃值流水与操作记录会一并删除，不可恢复。', true).then(function (ok) {
              if (!ok) return;
              A.api('DELETE', '/api/members/' + m.id).then(function () {
                A.toast('已删除', 'ok');
                load();
              }).catch(function (e) { A.toast(e.message, 'err'); });
            });
          });
        });
      }).catch(function (e) {
        root.innerHTML = '<div class="panel"><div class="panel-body">' + esc(e.message) + '</div></div>';
      });
    }

    load();
  });
})(window.Admin);