'use strict';
/**
 * 真实浏览器验收：用 Chrome DevTools Protocol 打开站点、登录后台、逐个模块渲染并截图，
 * 同时收集控制台异常与失败请求。用法：node scripts/ui-check.js
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const CHROME = process.env.CHROME_PATH || (process.platform === 'win32'
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'chromium');
const PORT = 9400 + Math.floor(Math.random() * 300);
const BASE = process.env.BASE_URL || process.argv[2] || 'http://127.0.0.1:8080';
const OUT = process.env.SHOTS_DIR || path.join(__dirname, '..', '_shots');
const PROFILE = path.join(require('node:os').tmpdir(), 'yl-cdp-' + Date.now());

fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitDevtools() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (r.ok) return await r.json();
    } catch (_) {}
    await sleep(300);
  }
  throw new Error('Chrome DevTools 未就绪');
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('timeout ' + method)); }
      }, 20000);
    });
  }
  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || ''));
    return r.result.value;
  }
  async shot(name) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'));
    return path.join(OUT, name);
  }
  errors() {
    const out = [];
    for (const e of this.events) {
      if (e.method === 'Runtime.exceptionThrown') {
        out.push('EXCEPTION: ' + (e.params.exceptionDetails.exception && e.params.exceptionDetails.exception.description || e.params.exceptionDetails.text));
      }
      if (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error') {
        out.push('CONSOLE: ' + e.params.args.map((a) => a.value || a.description || '').join(' '));
      }
      if (e.method === 'Network.loadingFailed' && !e.params.canceled) {
        out.push('NETFAIL: ' + e.params.errorText + ' ' + (e.params.type || ''));
      }
    }
    return out;
  }
}

(async () => {
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (_) { /* 锁定时忽略 */ }
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
    '--window-size=1440,1000', '--no-first-run', '--no-default-browser-check',
    '--disable-gpu', '--hide-scrollbars', '--no-sandbox', '--disable-dev-shm-usage', 'about:blank'
  ], { stdio: 'ignore' });

  let pass = 0, fail = 0;
  const check = (name, cond, extra) => {
    if (cond) { pass++; console.log('  PASS  ' + name); }
    else { fail++; console.log('  FAIL  ' + name + (extra ? ' → ' + extra : '')); }
  };

  try {
    await waitDevtools();
    const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    const cdp = new CDP(t.webSocketDebuggerUrl);
    await cdp.ready;
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

    // ---- homepage ----
    console.log('\n[A] 前台首页');
    await cdp.send('Page.navigate', { url: BASE + '/' });
    await sleep(1800);
    await cdp.evaluate(`(async () => { window.scrollTo(0, document.body.scrollHeight); await new Promise(r=>setTimeout(r,700)); window.scrollTo(0,0); return true; })()`);
    await sleep(900);
    const homeInfo = await cdp.evaluate(`(() => ({
      title: document.title,
      h1: (document.querySelector('.hero-title')||{}).textContent,
      sections: document.querySelectorAll('section').length,
      imgs: Array.from(document.images).filter(i=>i.complete && i.naturalWidth>0).length,
      imgsTotal: document.images.length,
      videoSrc: (document.querySelector('.video-card')||{}).getAttribute ? document.querySelector('.video-card').getAttribute('data-video') : '',
      nav: Array.from(document.querySelectorAll('.nav-link:not(.nav-mobile)')).map(a=>a.textContent)
    }))()`);
    check('页面标题正确', homeInfo.title.includes('PW Club'), homeInfo.title);
    check('首屏标题渲染', /fewer introductions/i.test(homeInfo.h1 || ''), homeInfo.h1);
    check('区块数量 ≥ 4（精简版）', homeInfo.sections >= 4, String(homeInfo.sections));
    check('图片全部加载成功', homeInfo.imgs === homeInfo.imgsTotal && homeInfo.imgsTotal >= 3, `${homeInfo.imgs}/${homeInfo.imgsTotal}`);
    check('导航 3 个栏目', homeInfo.nav.length === 3, homeInfo.nav.join(','));
    await cdp.shot('01-home.png');

    // scroll to video block for second screenshot
    await cdp.evaluate(`(() => { const v=document.querySelector('.card'); if(v) v.scrollIntoView({block:'center'}); return true; })()`);
    await sleep(1200);
    await cdp.shot('02-home-cards.png');

    // 四宫格入口
    const entries = await cdp.evaluate(`(() => {
      const sec = document.querySelector('.entry-section');
      const items = Array.from(document.querySelectorAll('.entry'));
      return { exists: !!sec, count: items.length, titles: items.map(a => (a.querySelector('.entry-title')||{}).textContent || ''), hrefs: items.map(a => a.getAttribute('href')) };
    })()`);
    check('首页四宫格入口渲染 4 个', entries.exists && entries.count === 4, JSON.stringify(entries.titles));
    check('四宫格分别指向四个页面', ['/account', '/p/', '/support', '/live'].every((p, i) => String(entries.hrefs[i]).indexOf(p) === 0), entries.hrefs.join(','));
    await cdp.evaluate(`(() => {
      const m = document.querySelector('[data-modal]');
      if (m) { m.hidden = true; }
      const s = document.querySelector('.entry-section');
      if (s) s.scrollIntoView({ block: 'center' });
      return true;
    })()`);
    await sleep(800);
    await cdp.shot('02b-home-entries.png');

    // ---- 私密联系弹窗 ----
    console.log('\n[A2] 私密联系弹窗');
    await cdp.evaluate(`(() => { const b = document.querySelector('[data-contact-open]'); if (b) b.click(); return true; })()`);
    await sleep(450);
    const contact = await cdp.evaluate(`(() => {
      const m = document.getElementById('contactModal');
      const card = m ? m.querySelector('.pw-card') : null;
      if (!m || !card) return { exists: false };
      const r = card.getBoundingClientRect();
      const css = getComputedStyle(card);
      return {
        exists: true, open: !m.hidden, items: m.querySelectorAll('.pw-copy li').length,
        bg: css.backgroundImage.slice(0, 60), borderColor: css.borderTopColor,
        left: Math.round(r.left), right: Math.round(r.right), vw: window.innerWidth,
        title: (m.querySelector('h3') || {}).textContent,
        kicker: (m.querySelector('.pw-kicker') || {}).textContent
      };
    })()`);
    check('点击页脚链接打开联系弹窗', contact.exists && contact.open === true, JSON.stringify(contact));
    check('弹窗含四条价值主张', contact.items === 4, String(contact.items));
    check('弹窗为暗金/暗红主题', /gradient/i.test(contact.bg || ''), JSON.stringify(contact.bg));
    check('弹窗展示俱乐部全名', /Private Women's Club/i.test(contact.kicker || ''), contact.kicker);
    check('弹窗未溢出视口', contact.left >= -1 && contact.right <= contact.vw + 1, JSON.stringify(contact));
    await cdp.shot('25-contact-modal.png');
    await cdp.evaluate(`(() => { const m = document.getElementById('contactModal'); const x = m && m.querySelector('[data-close]'); if (x) x.click(); return true; })()`);
    await sleep(300);
    const modalClosed = await cdp.evaluate(`document.getElementById('contactModal').hidden`);
    check('弹窗可关闭', modalClosed === true);

    // ---- login ----
    console.log('\n[B] 后台登录与工作台');
    await cdp.send('Page.navigate', { url: BASE + '/admin' });
    await sleep(1200);
    const loginVisible = await cdp.evaluate(`!document.getElementById('loginScreen').hidden`);
    check('登录页展示', loginVisible === true);
    await cdp.shot('03-login.png');

    const loginResult = await cdp.evaluate(`fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json','X-Requested-With':'fetch'},body:JSON.stringify({username:'admin',password:'admin123456'})}).then(r=>r.json())`);
    check('登录接口返回成功', loginResult.ok === true, JSON.stringify(loginResult));
    await cdp.send('Page.navigate', { url: BASE + '/admin#/dashboard' });
    await sleep(1500);
    await cdp.send('Page.reload');
    await sleep(3000);
    const loginState = await cdp.evaluate(`({ appShown: !document.getElementById('app').hidden, nav: document.querySelectorAll('.nav-item').length, err: (document.getElementById('loginError')||{}).textContent })`);
    const diag = await cdp.evaluate(`(async()=>{const r=await fetch('/api/auth/me',{credentials:'same-origin',headers:{'X-Requested-With':'fetch'}});return {status:r.status, body:(await r.text()).slice(0,160), cookie:document.cookie}})()`);
    console.log('  DIAG  ' + JSON.stringify(diag));
    console.log('  ERRORS ' + JSON.stringify(cdp.errors().slice(0, 6)));
    check('表单登录并进入后台', loginState.appShown === true, JSON.stringify(loginState));
    check('侧边栏模块渲染', loginState.nav === 14, JSON.stringify(loginState));
    const dash = await cdp.evaluate(`(() => ({
      appShown: !document.getElementById('app').hidden,
      navCount: document.querySelectorAll('.nav-item').length,
      statCount: document.querySelectorAll('.stat-card').length,
      title: document.getElementById('viewTitle').textContent,
      rows: document.querySelectorAll('table tbody tr').length
    }))()`);
    check('进入后台主界面', dash.appShown === true);
    check('侧边栏 14 个模块（含信息查看）', dash.navCount === 14, String(dash.navCount));
    check('工作台统计卡渲染', dash.statCount === 4, String(dash.statCount));
    check('工作台加载最近页面', dash.rows >= 3, String(dash.rows));
    await cdp.shot('04-dashboard.png');

    // ---- pages list ----
    console.log('\n[C] 页面与编辑器');
    await cdp.send('Page.navigate', { url: BASE + '/admin#/pages' });
    await sleep(1800);
    const pages = await cdp.evaluate(`(() => ({
      rows: document.querySelectorAll('.table tbody tr').length,
      first: (document.querySelector('.table tbody .cell-title')||{}).textContent
    }))()`);
    check('页面列表加载 5 条', pages.rows === 5, String(pages.rows));
    await cdp.shot('05-pages.png');

    const firstId = await cdp.evaluate(`(async()=>{const r=await fetch('/api/pages',{headers:{'X-Requested-With':'fetch'}}).then(r=>r.json());return r.items[0].id;})()`);
    await cdp.send('Page.navigate', { url: `${BASE}/admin#/pages/${firstId}` });
    await sleep(2000);
    const editor = await cdp.evaluate(`(() => ({
      blocks: document.querySelectorAll('#blockList .block-card').length,
      palette: document.querySelectorAll('#addBlock button').length,
      hasSave: !!document.getElementById('btnSave'),
      title: document.getElementById('viewTitle').textContent
    }))()`);
    check('编辑器区块渲染', editor.blocks >= 4, String(editor.blocks));
    check('区块组件库 15 项', editor.palette === 15, String(editor.palette));
    check('编辑器动作按钮存在', editor.hasSave === true);
    await cdp.shot('06-editor.png');

    // expand a block + change text, save
    const saved = await cdp.evaluate(`(async () => {
      const head = document.querySelector('#blockList .block-card .block-head');
      head.click();
      await new Promise(r=>setTimeout(r,300));
      const input = document.querySelector('#blockList [data-k="title"]');
      if (input) { input.value = input.value; }
      document.getElementById('btnSave').click();
      await new Promise(r=>setTimeout(r,1200));
      const t = document.querySelector('.toast');
      return t ? t.textContent : '';
    })()`);
    check('保存草稿提示成功', /已保存|成功/.test(saved), saved);

    // ---- media ----
    console.log('\n[D] 媒体库');
    await cdp.send('Page.navigate', { url: BASE + '/admin#/media' });
    await sleep(2000);
    const media = await cdp.evaluate(`(() => ({
      items: document.querySelectorAll('.media-item').length,
      imgs: Array.from(document.querySelectorAll('.media-item img')).filter(i=>i.complete&&i.naturalWidth>0).length
    }))()`);
    check('媒体库加载 4 张图片', media.items === 4, String(media.items));
    check('媒体缩略图加载', media.imgs === 4, String(media.imgs));
    await cdp.shot('07-media.png');

    // video tab
    await cdp.evaluate(`document.querySelector('[data-tab="video"]').click()`);
    await sleep(1200);
    const vids = await cdp.evaluate(`document.querySelectorAll('.media-item').length`);
    check('视频素材可见', vids === 1, String(vids));

    // ---- settings ----
    console.log('\n[E] 设置 / 发布 / 表单');
    await cdp.send('Page.navigate', { url: BASE + '/admin#/settings' });
    await sleep(1500);
    const settings = await cdp.evaluate(`(() => ({
      inputs: document.querySelectorAll('[data-s]').length,
      siteName: (document.querySelector('[data-s="site_name"]')||{}).value,
      fullName: (document.querySelector('[data-s="site_full_name"]')||{}).value,
      modalTitle: (document.querySelector('[data-s="contact_modal_title"]')||{}).value,
      modalBody: (document.querySelector('[data-s="contact_modal_body"]')||{}).value,
      address: (document.querySelector('[data-s="contact_address"]')||{}).value,
      hasPhone: !!document.querySelector('[data-s="contact_phone"]')
    }))()`);
    check('设置项渲染', settings.inputs >= 15, String(settings.inputs));
    check('站点名称回填', settings.siteName === 'PW Club', settings.siteName);
    check('后台可维护联系弹窗内容', /Speak with your private advisor/.test(settings.modalTitle || '') && /Exclusive privacy/.test(settings.modalBody || ''), JSON.stringify({ t: settings.modalTitle }));
    check('全名与地址回填正确', settings.fullName === "Private Women's Club" && /35 West 44th Street/.test(settings.address || ''), JSON.stringify({ n: settings.fullName, a: settings.address }));
    check('电话/邮箱字段已移除（改为弹窗）', settings.hasPhone === false);
    await cdp.shot('08-settings.png');

    await cdp.send('Page.navigate', { url: BASE + '/admin#/publish' });
    await sleep(1500);
    const pub = await cdp.evaluate(`document.querySelectorAll('.panel').length`);
    check('发布中心渲染', pub >= 2, String(pub));

    await cdp.send('Page.navigate', { url: BASE + '/admin#/forms' });
    await sleep(1500);
    const forms = await cdp.evaluate(`document.querySelectorAll('.table tbody tr').length`);
    check('表单列表渲染', forms >= 1, String(forms));
    await cdp.shot('09-forms.png');

    // ---- member center ----
    console.log('\n[F] 会员中心（前台）');
    await cdp.send('Page.navigate', { url: BASE + '/member/login' });
    await sleep(1400);
    const auth = await cdp.evaluate(`(() => ({
      title: document.title,
      form: !!document.getElementById('memberLoginForm'),
      tabs: document.querySelectorAll('.tabbar-item').length,
      notice: (document.querySelector('.auth-note') || {}).textContent || ''
    }))()`);
    check('会员登录页渲染', auth.form === true && /Member log in/.test(auth.title), JSON.stringify(auth));
    check('底部四个入口 tab', auth.tabs === 4, String(auth.tabs));
    check('显示不可提现提示', /cannot be withdrawn/.test(auth.notice), auth.notice.slice(0, 60));
    await cdp.shot('10-member-login.png');

    await cdp.send('Page.navigate', { url: BASE + '/member/register' });
    await sleep(900);
    const signup = await cdp.evaluate(`(() => {
      const form = document.getElementById('memberRegisterForm');
      return {
        form: !!form,
        inviteRequired: !!form && form.elements.inviteCode.required,
        captchaRequired: !!form && form.elements.captchaAnswer.required,
        captchaLoaded: !!document.querySelector('[data-captcha-prompt]') && document.querySelector('[data-captcha-prompt]').textContent.startsWith('What is ') && document.querySelector('[data-captcha-prompt]').textContent.endsWith('?'),
        english: !/[一-龯]/.test(document.body.innerText)
      };
    })()`);
    check('注册要求邀请码、验证码且页面为英文', signup.form && signup.inviteRequired && signup.captchaRequired && signup.captchaLoaded && signup.english, JSON.stringify(signup));

    await cdp.send('Page.navigate', { url: BASE + '/member/login' });
    await sleep(900);
    const mlogin = await cdp.evaluate(`fetch('/api/member/login',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Requested-With':'fetch'},body:JSON.stringify({username:'demo001',password:'88888888'})}).then(r=>r.json())`);
    check('会员接口登录成功', mlogin.ok === true, JSON.stringify(mlogin).slice(0, 160));

    await cdp.send('Page.navigate', { url: BASE + '/account' });
    await sleep(1600);
    const account = await cdp.evaluate(`(() => ({
      title: document.title,
      sub: (document.querySelector('.profile-sub') || {}).textContent || '',
      points: Number((document.querySelector('.profile-points b') || {}).textContent || 0),
      tabs: document.querySelectorAll('.account-tab').length,
      activationCategories: document.querySelectorAll('[data-activation-category]').length,
      activationImages: document.querySelectorAll('.activation-category img').length,
      rows: document.querySelectorAll('[data-panel="points"] tbody tr').length,
      english: !/[一-龯]/.test(document.body.innerText),
      submitText: (document.querySelector('#activationGiftForm button[type="submit"]') || {}).textContent || '',
      hasLogout: !!document.getElementById('memberLogout')
    }))()`);
    check('「我的」展示会员编号', /U\d{6}/.test(account.sub), account.sub);
    check('「我的」展示积分余额', account.points > 0, String(account.points));
    check('四个面板 tab 渲染', account.tabs === 4, String(account.tabs));
    check('四个激活类别方块渲染', account.activationCategories === 4, String(account.activationCategories));
    check('每个激活类别都有配图', account.activationImages === 4, String(account.activationImages));
    check('会员页面显示为英文', account.english === true, JSON.stringify(account));
    check('积分明细有记录', account.rows >= 1, String(account.rows));
    await cdp.shot('11-member-account.png');

    const activation = await cdp.evaluate(`(() => {
      document.querySelector('[data-tab="activation"]').click();
      const category = document.querySelector('[data-activation-category]');
      if (category) category.click();
      const general = document.querySelector('[data-activation-rating="average"]');
      if (general) general.click();
      const other = document.querySelector('[data-activation-rating="other"]');
      if (other) other.click();
      const form = document.getElementById('activationGiftForm');
      return {
        panelActive: document.querySelector('[data-panel="activation"]').classList.contains('is-active'),
        formVisible: !!form && !form.hidden,
        ratings: document.querySelectorAll('[data-activation-rating]').length,
        selectedRatings: document.querySelectorAll('[data-activation-rating][aria-pressed="true"]').length,
        otherVisible: !!document.querySelector('[data-activation-other]') && !document.querySelector('[data-activation-other]').hidden,
        timeId: (document.querySelector('[data-time-id]') || {}).textContent || '',
        countdown: (document.querySelector('[data-time-remaining]') || {}).textContent || ''
      };
    })()`);
    check('激活类别可选且展示四种评价', activation.panelActive && activation.formVisible && activation.ratings === 4, JSON.stringify(activation));
    check('评价支持多选', activation.selectedRatings === 2, JSON.stringify(activation));
    check('激活按钮仅显示 Submit', account.submitText.trim() === 'Submit', account.submitText);
    check('选择“其他”显示说明输入框', activation.otherVisible === true);
    check('TimeID 和五分钟倒计时已显示', Number(activation.timeId) > 0 && /^\d{2}:\d{2}$/.test(activation.countdown), JSON.stringify(activation));

    await cdp.evaluate(`document.querySelector('[data-tab="settings"]').click()`);
    await sleep(700);
    const setPanel = await cdp.evaluate(`(() => { const p = document.querySelector('[data-panel="settings"]'); return !!p && p.classList.contains('is-active') && !!document.getElementById('pwdForm'); })()`);
    check('账号设置面板可切换', setPanel === true);
    await cdp.shot('12-member-settings.png');

    await cdp.send('Page.navigate', { url: BASE + '/support' });
    await sleep(1200);
    const support = await cdp.evaluate(`(() => ({ empty: !!document.querySelector('.embed-empty'), text: (document.querySelector('.embed-empty-card') || {}).textContent || '' }))()`);
    check('客服页未配置时给出引导', support.empty === true && /isn't set up yet/.test(support.text), support.text.slice(0, 60));
    await cdp.shot('13-member-support.png');

    // ---- admin members ----
    console.log('\n[G] 后台会员管理');
    await cdp.send('Page.navigate', { url: BASE + '/admin#/members' });
    await sleep(2200);
    const memList = await cdp.evaluate(`(() => ({
      rows: document.querySelectorAll('.table tbody tr').length,
      stats: document.querySelectorAll('.stat-card').length,
      canAdjust: !!document.querySelector('[data-points]'),
      total: (document.querySelector('.stat-card .value') || {}).textContent
    }))()`);
    check('会员列表渲染', memList.rows >= 2, JSON.stringify(memList));
    check('会员统计卡 3 个', memList.stats === 3, String(memList.stats));
    check('会员行有调分入口', memList.canAdjust === true);
    await cdp.shot('14-admin-members.png');

    const adj = await cdp.evaluate(`(async () => {
      document.querySelector('[data-points]').click();
      await new Promise(r=>setTimeout(r,700));
      return {
        open: !!document.getElementById('adjDelta'),
        after: (document.getElementById('adjAfter') || {}).value,
        chips: document.querySelectorAll('#adjChips .chip').length
      };
    })()`);
    check('调分弹窗打开', adj.open === true, JSON.stringify(adj));
    check('快捷加减按钮渲染', adj.chips >= 7, String(adj.chips));
    await cdp.shot('15-admin-points.png');

    // ---- admin 设备信息查看 ----
    console.log('\n[H] 后台设备信息查看');
    await cdp.send('Page.navigate', { url: BASE + '/admin#/device_info' });
    await sleep(2500);
    const diList = await cdp.evaluate(`(() => {
      const btns = document.querySelectorAll('#view [data-open]');
      return { count: btns.length, overflow: document.documentElement.scrollWidth > window.innerWidth + 2 };
    })()`);
    check('设备列表视图渲染', diList.count >= 3, String(diList.count));
    check('桌面端无横向溢出', diList.overflow === false, String(diList.overflow));
    await cdp.shot('16-admin-device-list.png');

    const diOpen = await cdp.evaluate(`(async () => {
      const btn = document.querySelector('#view [data-open]');
      if (!btn) return { opened: false };
      btn.click();
      await new Promise(r=>setTimeout(r,1200));
      const nodes = document.querySelectorAll('.tree-node');
      return { opened: true, treeNodes: nodes.length };
    })()`);
    check('点击设备进入分类树视图', diOpen.opened === true, JSON.stringify(diOpen));
    check('12 类分类树节点全部渲染', diOpen.treeNodes === 12, String(diOpen.treeNodes));
    await cdp.shot('17-admin-device-tree.png');

    const diCat = await cdp.evaluate(`(async () => {
      const node = document.querySelector('.tree-node');
      if (!node) return { clicked: false };
      node.click();
      await new Promise(r=>setTimeout(r,1000));
      const rows = document.querySelectorAll('#diRecordsBody tbody tr').length;
      const hasDetail = !!document.querySelector('#diRecordsBody [data-detail]');
      const source = document.querySelectorAll('#diRecordsBody .badge').length > 0;
      return { clicked: true, rows, hasDetail, source };
    })()`);
    check('点击分类显示记录列表', diCat.clicked === true, JSON.stringify(diCat));
    check('分类记录表格与操作按钮渲染', diCat.hasDetail === true, String(diCat.hasDetail));
    check('数据性质徽章渲染', diCat.source === true, String(diCat.source));
    await cdp.shot('18-admin-device-records.png');

    const diDet = await cdp.evaluate(`(async () => {
      const btn = document.querySelector('#diRecordsBody [data-detail]');
      if (!btn) return { opened: false };
      btn.click();
      await new Promise(r=>setTimeout(r,1000));
      const drawer = document.querySelector('.di-drawer');
      const sections = document.querySelectorAll('.di-section-title').length;
      return { opened: !!drawer, sections };
    })()`);
    check('点击详情打开统一详情抽屉', diDet.opened === true, JSON.stringify(diDet));
    check('详情抽屉含公共头部与字段区', diDet.sections >= 4, String(diDet.sections));
    await cdp.shot('19-admin-device-detail.png');

    // ---- mobile ----
    console.log('\n[I] 移动端适配（390×844 / 360×640）');
    const setViewport = async (w, h, mobile) => {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: w, height: h, deviceScaleFactor: mobile ? 3 : 1, mobile,
        screenWidth: w, screenHeight: h
      });
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 0 });
    };
    const overflowProbe = `(() => {
      const vw = window.innerWidth;
      const offenders = [];
      document.querySelectorAll('body *').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (!r.width || r.right <= vw + 1.5) return;
        let p = el.parentElement, scrollable = false;
        while (p) {
          const s = getComputedStyle(p);
          if (/(auto|scroll)/.test(s.overflowX)) { scrollable = true; break; }
          p = p.parentElement;
        }
        if (!scrollable) offenders.push((el.className && String(el.className).slice(0, 28)) || el.tagName);
      });
      return { sw: document.documentElement.scrollWidth, vw: vw, offenders: offenders.slice(0, 6) };
    })()`;

    await setViewport(390, 844, true);
    await cdp.send('Page.navigate', { url: BASE + '/' });
    await sleep(1600);
    const mHome = await cdp.evaluate(overflowProbe);
    check('首页无横向溢出（390px）', mHome.sw <= mHome.vw + 1, JSON.stringify(mHome));
    await cdp.evaluate(`(async () => { document.documentElement.style.scrollBehavior = 'auto'; window.scrollTo(0, document.body.scrollHeight); await new Promise(r=>setTimeout(r,600)); window.scrollTo(0,0); await new Promise(r=>setTimeout(r,400)); return true; })()`);
    await sleep(700);
    const mHomeInfo = await cdp.evaluate(`(() => {
      const h1 = document.querySelector('.hero-title');
      const grid = document.querySelector('.entry-grid');
      const wide = Array.from(document.images).filter(i => i.getBoundingClientRect().width > window.innerWidth + 1).length;
      return {
        h1Size: h1 ? parseFloat(getComputedStyle(h1).fontSize) : 0,
        h1Right: h1 ? Math.round(h1.getBoundingClientRect().right) : 0,
        cols: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0,
        wideImgs: wide,
        toggleVisible: (() => { const t = document.querySelector('.nav-toggle'); return !!t && getComputedStyle(t).display !== 'none'; })(),
        toggleSize: (() => { const t = document.querySelector('.nav-toggle'); if (!t) return 0; const r = t.getBoundingClientRect(); return Math.round(Math.min(r.width, r.height)); })(),
        ctaVisible: (() => { const b = document.querySelector('.header-actions .btn'); return !!b && b.getBoundingClientRect().width > 0; })()
      };
    })()`);
    check('首屏标题字号适配手机', mHomeInfo.h1Size >= 26, String(mHomeInfo.h1Size));
    check('首屏标题未超出视口', mHomeInfo.h1Right <= 391, String(mHomeInfo.h1Right));
    check('四个入口在手机上两列', mHomeInfo.cols === 2, String(mHomeInfo.cols));
    check('图片均不超出视口', mHomeInfo.wideImgs === 0, String(mHomeInfo.wideImgs));
    check('手机端显示汉堡菜单、隐藏顶部按钮', mHomeInfo.toggleVisible === true && mHomeInfo.ctaVisible === false, JSON.stringify(mHomeInfo));
    check('汉堡按钮触控尺寸 ≥ 40px', mHomeInfo.toggleSize >= 40, String(mHomeInfo.toggleSize));
    const mHeader = await cdp.evaluate(`(() => {
      const h = document.querySelector('.site-header');
      const logo = document.querySelector('.logo');
      const hero = document.querySelector('.hero-block, .hero, .slide');
      const hr = h.getBoundingClientRect(), lr = logo.getBoundingClientRect();
      return { scrollY: Math.round(window.scrollY), headerTop: Math.round(hr.top), headerH: Math.round(hr.height),
        logoTop: Math.round(lr.top), logoBottom: Math.round(lr.bottom), heroH: hero ? Math.round(hero.getBoundingClientRect().height) : 0,
        vh: window.innerHeight };
    })()`);
    console.log('  DIAG  移动端首屏 ' + JSON.stringify(mHeader));
    const topProbe = await cdp.evaluate(`(() => {
      const info = (x, y) => { const el = document.elementFromPoint(x, y); return el ? (el.tagName + '.' + (el.className || '')) : 'none'; };
      const h = document.querySelector('.site-header');
      const cs = getComputedStyle(h);
      return { at10: info(20, 10), at30: info(20, 30), at40: info(20, 40), at60: info(20, 60),
        headerPos: cs.position, headerTop: cs.top, headerZ: cs.zIndex, headerOverflow: cs.overflow,
        bodyPadTop: getComputedStyle(document.body).paddingTop, bodyMarginTop: getComputedStyle(document.body).marginTop,
        htmlScroll: window.scrollY };
    })()`);
    console.log('  DIAG  顶部命中的元素 ' + JSON.stringify(topProbe));
    await cdp.shot('16-mobile-home.png');

    const mNav = await cdp.evaluate(`(async () => {
      document.querySelector('.nav-toggle').click();
      await new Promise(r=>setTimeout(r,450));
      const nav = document.querySelector('.nav');
      const open = nav.classList.contains('is-open');
      const link = nav.querySelector('.nav-link');
      const r = link.getBoundingClientRect();
      const pos = getComputedStyle(nav).position;
      document.querySelector('.nav-toggle').click();
      await new Promise(r=>setTimeout(r,350));
      return { open, pos, linkH: Math.round(r.height), closed: !document.querySelector('.nav').classList.contains('is-open') };
    })()`);
    check('汉堡菜单可展开 / 收起', mNav.open === true && mNav.closed === true, JSON.stringify(mNav));
    check('手机菜单为抽屉式、点击区 ≥ 44px', mNav.pos === 'fixed' && mNav.linkH >= 44, JSON.stringify(mNav));

    await cdp.evaluate(`document.querySelector('.entry-grid').scrollIntoView({block:'center'})`);
    await sleep(700);
    await cdp.shot('17-mobile-entries.png');

    await cdp.send('Network.clearBrowserCookies');
    await cdp.send('Page.navigate', { url: BASE + '/member/login' });
    await sleep(1500);
    const mLogin = await cdp.evaluate(`(() => {
      const card = document.querySelector('.auth-card');
      const input = document.querySelector('#memberLoginForm input');
      const tabs = Array.from(document.querySelectorAll('.tabbar-item'));
      const bar = document.querySelector('.tabbar');
      return {
        sw: document.documentElement.scrollWidth, vw: window.innerWidth,
        cardW: card ? Math.round(card.getBoundingClientRect().width) : 0,
        inputH: input ? Math.round(input.getBoundingClientRect().height) : 0,
        fontSize: input ? parseFloat(getComputedStyle(input).fontSize) : 0,
        tabs: tabs.length,
        tabH: tabs[0] ? Math.round(tabs[0].getBoundingClientRect().height) : 0,
        barFixed: bar ? getComputedStyle(bar).position === 'fixed' : false,
        barBottom: bar ? Math.round(bar.getBoundingClientRect().bottom) : 0
      };
    })()`);
    check('登录页无横向溢出', mLogin.sw <= mLogin.vw + 1, JSON.stringify(mLogin));
    check('登录卡片贴合手机宽度', mLogin.cardW > 0 && mLogin.cardW <= 390, String(mLogin.cardW));
    check('输入框高度与字号适合手指（≥42 / ≥16 像素避免缩放）', mLogin.inputH >= 42 && mLogin.fontSize >= 16, JSON.stringify(mLogin));
    check('底部 tab 固定并贴近安全区', mLogin.barFixed === true && mLogin.tabs === 4 && Math.abs(mLogin.barBottom - 844) <= 2, JSON.stringify(mLogin));
    check('底部 tab 触控高度 ≥ 44px', mLogin.tabH >= 44, String(mLogin.tabH));
    await cdp.shot('18-mobile-login.png');

    await cdp.evaluate(`fetch('/api/member/login',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Requested-With':'fetch'},body:JSON.stringify({username:'demo001',password:'88888888'})}).then(r=>r.json())`);
    await cdp.send('Page.navigate', { url: BASE + '/account' });
    await sleep(1600);
    const mAccount = await cdp.evaluate(`(() => {
      const wrap = document.querySelector('[data-panel="points"] .table-wrap');
      const note = document.querySelector('.account-notice');
      return {
        sw: document.documentElement.scrollWidth, vw: window.innerWidth,
        tableScrolls: wrap ? wrap.scrollWidth > wrap.clientWidth - 2 : false,
        noteOverflow: note ? note.getBoundingClientRect().right > window.innerWidth + 1 : false,
        tabsH: (() => { const t = document.querySelector('.account-tab'); return t ? Math.round(t.getBoundingClientRect().height) : 0; })(),
        offenders: (() => {
          const vw = window.innerWidth, out = [];
          document.querySelectorAll('body *').forEach((el) => {
            const r = el.getBoundingClientRect();
            if (r.width && r.right > vw + 1.5) out.push((el.className && String(el.className).slice(0, 24)) || el.tagName);
          });
          return out.slice(0, 5);
        })()
      };
    })()`);
    check('「我的」无横向溢出（表格内部可滚动）', mAccount.sw <= mAccount.vw + 1, JSON.stringify(mAccount));
    check('提示文案不越界', mAccount.noteOverflow === false);
    await cdp.shot('19-mobile-account.png');

    await cdp.send('Page.navigate', { url: BASE + '/p/meetups' });
    await sleep(1400);
    const mList = await cdp.evaluate(overflowProbe);
    check('活动列表页无横向溢出', mList.sw <= mList.vw + 1, JSON.stringify(mList));
    await cdp.shot('21-mobile-meetups.png');

    await cdp.send('Page.navigate', { url: BASE + '/p/meetup-coffee' });
    await sleep(1400);
    const mArticle = await cdp.evaluate(`(() => {
      const p = document.querySelector('.prose');
      const img = document.querySelector('.article-cover img, .page-hero img, .prose img');
      const para = document.querySelector('.prose p');
      return {
        sw: document.documentElement.scrollWidth, vw: window.innerWidth,
        imgWide: img ? img.getBoundingClientRect().width > window.innerWidth + 1 : false,
        fontPx: para ? parseFloat(getComputedStyle(para).fontSize) : 0,
        lineH: para ? parseFloat(getComputedStyle(para).lineHeight) : 0,
        proseRight: p ? Math.round(p.getBoundingClientRect().right) : 0
      };
    })()`);
    check('活动详情页无横向溢出', mArticle.sw <= mArticle.vw + 1, JSON.stringify(mArticle));
    check('正文排版适合手机阅读（≥15px / 行高 ≥1.6）', mArticle.fontPx >= 15 && mArticle.lineH / mArticle.fontPx >= 1.6, JSON.stringify(mArticle));
    await cdp.shot('22-mobile-article.png');

    await cdp.send('Page.navigate', { url: BASE + '/p/about' });
    await sleep(1400);
    const mAbout = await cdp.evaluate(`(() => {
      const form = document.querySelector('form');
      const btns = Array.from(document.querySelectorAll('button, .btn')).filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
      const small = btns.filter((b) => b.getBoundingClientRect().height < 40).map((b) => (b.textContent || '').trim().slice(0, 12));
      const fields = Array.from(document.querySelectorAll('form input, form textarea')).map((i) => parseFloat(getComputedStyle(i).fontSize));
      return { sw: document.documentElement.scrollWidth, vw: window.innerWidth, hasForm: !!form,
        smallBtns: small.slice(0, 4), minFieldFont: fields.length ? Math.min(...fields) : 0 };
    })()`);
    check('关于 / 反馈表单页无横向溢出', mAbout.sw <= mAbout.vw + 1, JSON.stringify(mAbout));
    check('表单字号 ≥16px（避免 iOS 聚焦放大）', mAbout.minFieldFont >= 16, JSON.stringify(mAbout));
    check('手机端按钮触控高度 ≥40px', mAbout.smallBtns.length === 0, JSON.stringify(mAbout.smallBtns));
    await cdp.shot('23-mobile-about.png');

    await cdp.evaluate(`(() => { const b = document.querySelector('[data-contact-open]'); if (b) b.click(); return true; })()`);
    await sleep(400);
    const mModal = await cdp.evaluate(`(() => {
      const m = document.getElementById('contactModal');
      const card = m.querySelector('.pw-card');
      const r = card.getBoundingClientRect();
      return { open: !m.hidden, left: Math.round(r.left), right: Math.round(r.right),
        vw: window.innerWidth, vh: window.innerHeight, top: Math.round(r.top), bottom: Math.round(r.bottom),
        scrollable: card.scrollHeight > card.clientHeight + 1,
        kickerSize: parseFloat(getComputedStyle(m.querySelector('.pw-kicker')).fontSize) };
    })()`);
    check('手机端联系弹窗可打开且贴合屏宽', mModal.open && mModal.left >= -1 && mModal.right <= mModal.vw + 1, JSON.stringify(mModal));
    check('手机端弹窗完整可见（可内部滚动）', mModal.top >= -1 && (mModal.bottom <= mModal.vh + 1 || mModal.scrollable), JSON.stringify(mModal));
    await cdp.shot('26-mobile-contact-modal.png');
    await cdp.evaluate(`(() => { const x = document.querySelector('#contactModal [data-close]'); if (x) x.click(); return true; })()`);

    await cdp.send('Page.navigate', { url: BASE + '/support' });
    await sleep(1200);
    const mSupport = await cdp.evaluate(overflowProbe);
    check('客服页无横向溢出', mSupport.sw <= mSupport.vw + 1, JSON.stringify(mSupport));
    await cdp.shot('20-mobile-support.png');

    await setViewport(360, 640, true);
    await cdp.send('Page.navigate', { url: BASE + '/' });
    await sleep(1500);
    const mSmall = await cdp.evaluate(overflowProbe);
    check('首页无横向溢出（360px 小屏）', mSmall.sw <= mSmall.vw + 1, JSON.stringify(mSmall));
    await cdp.shot('24-mobile-small.png');

    // ---- errors ----
    console.log('\n[H] 控制台异常');
    const errors = cdp.errors().filter((e) => !/favicon/.test(e));
    check('无 JS 异常 / 资源失败', errors.length === 0, errors.slice(0, 5).join(' | '));

    console.log(`\n结果：PASS ${pass} / FAIL ${fail}；截图目录：${OUT}`);
    cdp.ws.close();
    chrome.kill();
    process.exit(fail ? 1 : 0);
  } catch (err) {
    console.error('UI 检查异常：', err);
    chrome.kill();
    process.exit(2);
  }
})();
