# PW Club（Private Women's Club）· 俱乐部前台（英文）+ 内容后台（中文）

一个可以直接跑起来的「前台展示站 + 后台内容管理 + 会员体系 + 数据库 + 图片/视频存储 + 草稿发布」完整实现。

零第三方依赖，只用 Node.js 22 内置能力（`node:http`、`node:sqlite`、`node:crypto`），部署到云服务器只要 `node server.js` 一条命令。

**当前版本 v2.2.1（海外版）**：公开网站和会员页面使用英文；后台管理界面保持中文，方便日常操作。会员注册需要管理员发放的一次性邀请码及页面验证码。站内积分在前台叫 `Credits`，后台叫「活跃值」，两者是同一个东西，名字可在「系统设置 → 会员与四入口」里改。

> 关于参考站点：最初给到的参考站（前台 /admin 后台标题「抖阴」）内嵌加密货币地址替换脚本与第三方追踪脚本，属于成人内容站点。本项目**没有**复刻其内容、品牌或脚本，只按结构需求（前台 + 后台九大模块）实现了自己的干净版本，内容为虚构的高端女性会员俱乐部「PW Club / Private Women's Club」。
>
> 明确不做：充值、提现、转账、资金密码、任何"投入后翻倍返还"的玩法。会员活跃值只能由管理员发放或站内活动获取。

---

## 一、四个前台入口

移动端优先，四个底部入口，后台可改名字、图标、链接：

| 入口 | 路径 | 内容 |
|---|---|---|
| Home `/` | 顶部轮播 Banner、四个可点击宫格、最近活动卡片（英文界面） |
| Support `/support` | 点击后跳转到后台配置的 https 地址，默认跳转到 YL Club |
| Live `/live` | 会员点击后跳转到后台设置的 HTTPS 地址，默认跳转到 Stickam VR 女生直播页 |
| Me `/account` | 会员编号、Credits 余额与明细、激活类别赠送申请、活动记录、账号设置、退出 |

会员登录/注册：`/member/login`、`/member/register`（注册是否开放由后台开关控制；注册需输入管理员在「会员管理 → 邀请码管理」发放的一次性邀请码，并完成页面验证码）。

---

## 二、后台管理模块

| 模块 | 已实现能力 |
|---|---|
| 首页管理 | 首页由区块编排；Banner 独立管理（图片、标题、副标题、跳转、排序、显隐） |
| 页面管理 | 新建 / 编辑 / 复制 / 删除；标题、slug、栏目、摘要、封面、SEO；草稿 / 发布 / 下线 |
| 图片管理 | 多图上传、替换（保留素材 ID）、删除（同时删磁盘文件）、排序、改标题、复制地址 |
| 视频管理 | 上传 mp4/webm/mov、封面、标题、排序；区块内可设自动播放 / 循环 / 静音 |
| 栏目管理 | 导航栏目、slug、排序、显隐、SEO 描述；栏目下有页面时禁止删除 |
| 组件管理 | 弹窗（标题/图文/按钮/延迟）、全站悬浮支持按钮（移动端可见）、轮播图（多图 + 间隔） |
| 链接管理 | 名称、站内/外链、打开方式、位置标记、排序、启用 |
| 发布管理 | 待发布清单、单页发布、一键全站发布、版本历史、回滚 |
| 管理员 | 账号增删改、重置密码、启用/停用、三种角色权限、登录失败限流 |
| 系统设置 | 网站名称 / 全名、Logo、主题色、SEO、域名、页脚、备案号（海外版留空）；**联系弹窗**（页脚链接文案、弹窗标题、引导语、正文 HTML、结尾语、按钮链接）；会员与四入口（活跃值名称、注册赠送、开放注册、客服地址、直播地址、提示语） |
| 会员管理 | 列表 / 搜索 / 筛选、新建、编辑、启停用、删除、重置密码、管理员增减活跃值、查看激活赠送周期记录、活跃值流水与操作记录 |
| 用户监控 | 实时会话、匿名访客与会员关联、页面访问/点击/表单结果、来源域名、设备分布、行为时间线、访问 IP 历史和基于阈值的风险告警 |
| 表单 / 留言 | 字段可视化配置（文本/电话/邮箱/多行/下拉、必填）、留言列表、已读、删除 |
| 操作日志 | 登录、增删改、发布、回滚、上传等关键操作留痕（含 IP） |

角色权限：

| 角色 | 可读 | 可写 |
|---|---|---|
| 超级管理员 `super` | 全部 | 全部（含管理员、系统设置） |
| 内容编辑 `editor` | 除管理员/设置外 | 内容、栏目、媒体、组件、发布、会员活跃值 |
| 只读查看 `viewer` | 全部 | 无 |

---

## 三、会员体系（前台 Credits / 后台活跃值）

- 活跃值变动统一写入 `point_logs` 并同步余额，账本更新在同一事务中完成，**余额不允许为负**。会员每次最多提交扣除 1,000,000；周期自动返还最多 2,000,000。
- 产生方式：管理员手动增减（必填说明）、注册赠送（后台可设 0 关闭）、激活类别五分钟周期自动返还、站内活动兑换。
- 会员端的 **Activation** 页面提供 Vehicle advertiser、Hotel advertiser、Security verification、Membership activation 四个类别，以及 Average、Great、Perfect、Other 四种可多选评价。提交按钮仅显示 “Submit”；系统在提交时扣分，并在五分钟 TimeID 周期结束后自动返还扣除额的两倍。结算记录和积分流水可追溯。
- 不做：充值、提现、转账、兑换现金、资金密码。会员端也没有任何"提现 / 绑定银行卡"入口。
- 每次变动都会写进会员的「活跃值明细」，同时写后台操作日志，会员在「我的」里立即可见。
- 会员与管理员的会话完全分开：管理员 Cookie `ylsid`，会员 Cookie `ylmid`，都是 HttpOnly + SameSite=Lax，7 天。

---

## 四、快速开始

要求：Node.js ≥ 22.5（使用内置 `node:sqlite`）。

```powershell
cd E:\wz
node --no-warnings=ExperimentalWarning server.js
```

打开：

- 前台：http://localhost:8080/
- 后台：http://localhost:8080/admin

默认账号（首次启动自动生成，**上线前必须改**）：

| 账号 | 密码 | 角色 |
|---|---|---|
| `admin` | `admin123456` | 超级管理员 |
| `editor` | `editor123456` | 内容编辑 |

演示会员（首次初始化自动生成；所有演示账号密码为 `88888888`）：

| 账号 | 密码 | 说明 |
|---|---|---|
| `demo001` | `88888888` | Mia，Lv.2，300 Credits |
| `demo002` | `88888888` | Alex，Lv.1，120 Credits |
| `demo003`–`demo011` | `88888888` | Nine additional demo accounts, each with 100 Credits |

首次初始化会生成 10 个未使用的邀请码；管理员可在「会员管理 → 邀请码管理」查看、签发或撤销邀请码。

重建演示数据（会先备份到 `backups/`）：

```powershell
node --no-warnings=ExperimentalWarning scripts/reset.js --yes
```

---

## 五、目录结构

```
E:\wz
├─ server.js              # HTTP 入口：路由、静态资源、草稿预览、sitemap
├─ lib/
│  ├─ db.js               # SQLite 建表、种子数据、查询封装
│  ├─ api.js              # 全部 JSON 接口：鉴权、CRUD、上传、发布、回滚、会员
│  ├─ auth.js             # 密码哈希(scrypt)、角色权限矩阵、会话 token
│  ├─ member.js           # 会员域：注册登录、会话、活跃值账本（唯一入口 addPoints）
│  ├─ multipart.js        # 流式 multipart 解析（大视频不占内存）
│  └─ site.js             # 前台服务端渲染：布局、区块、会员页、SEO、表单
├─ public/
│  ├─ site.css / site.js  # 前台样式与交互（轮播、卡片、表单、弹窗）
│  ├─ member.css / member.js  # 会员四入口外壳、登录注册、我的
│  ├─ favicon.svg
│  └─ admin/              # 后台 SPA（index.html / app.css / core+pages+content+members+boot.js）
├─ data/                  # 运行时生成：cms.db、uploads/
├─ scripts/
│  ├─ smoke.js            # 接口端到端验收（72 项）
│  ├─ ui-check.js         # 真实浏览器验收（Chrome CDP，43 项 + 截图）
│  ├─ pack.js             # 生成发布包（保证中文文件名 UTF-8 正确）
│  └─ reset.js            # 重置并重建种子数据
├─ deploy/                # nginx.conf / systemd / deploy.sh / backup.sh
├─ Dockerfile / docker-compose.yml
├─ start.cmd              # Windows 一键启动（双击即可）
└─ README.md / 使用手册.md
```

---

## 六、部署到云服务器

### 方式 A：直接上传发布包（最简单）

```bash
# 服务器上（已装 Node 22）
sudo mkdir -p /opt/pwclub && sudo chown $USER /opt/pwclub
python3 -c "import zipfile;zipfile.ZipFile('pwclub-cms-2.2.1.zip').extractall('/opt/pwclub')"
cd /opt/pwclub && PORT=8080 HOME=/opt/pwclub node --no-warnings=ExperimentalWarning server.js
```

需要重新打包：`node scripts/pack.js`（`pack.js` 手写 zip 写入器，强制 UTF-8 文件名；服务器上的老版本 `unzip` 解出的中文名可能乱码，用 `python3 -m zipfile` 或 `7z x` 即可）。

### 方式 B：systemd 直接跑

```bash
sudo bash deploy/deploy.sh your-domain.com
systemctl status pwclub-cms
nginx -t && systemctl reload nginx
certbot --nginx -d your-domain.com     # 可选：自动 HTTPS
```

### 上线前检查

1. 改掉 `admin` 默认密码，删除或停用演示账号。
2. 「系统设置」填真实域名、备案号；「会员与四入口」里填客服与直播地址（必须 https）。
3. 安全组只放行 80/443，8080 不对公网开放。
4. 每日备份：`0 3 * * * APP_DIR=/opt/pwclub bash /opt/pwclub/deploy/backup.sh`。
5. 建议开 HTTPS，登录 Cookie 在 HTTPS 下会自动带 `Secure`。

换服务器时把 `data/` 整个搬走即可（数据库 + 全部上传文件都在里面）。

---

## 七、接口约定（节选）

管理端与会员端写请求需带 `X-Requested-With: fetch`；公开表单和行为事件接口用于前台匿名提交。管理员与会员会话使用 `HttpOnly + SameSite=Lax` Cookie。

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/login` | 管理员登录，失败 8 次锁 10 分钟 |
| GET | `/api/auth/me` | 当前管理员、权限、模块清单 |
| GET/POST | `/api/pages` | 列表 / 新建 |
| GET/PUT/DELETE | `/api/pages/:id` | 详情（含版本）/ 保存草稿 / 删除 |
| POST | `/api/pages/:id/publish` | 发布单页 |
| POST | `/api/pages/:id/rollback` | 回滚到指定版本 |
| POST | `/api/publish/all` | 全站发布 |
| POST | `/api/upload` | multipart 上传，支持 `replaceId` 替换 |
| DELETE | `/api/media/:id` | 删除素材并清理磁盘文件 |
| POST | `/api/leads` | 前台表单提交（公开） |
| GET/PUT | `/api/settings` | 系统设置（仅超级管理员；含客服/直播地址，非 http(s) 一律 400） |
| GET | `/api/member/registration-captcha` | 获取限时、一次性的注册验证码 |
| POST | `/api/member/register`、`/api/member/login`、`/api/member/logout` | 注册需有效邀请码及验证码；会员登录 / 退出 |
| GET | `/api/member/me` | 会员资料 + 活跃值明细 + 操作记录 |
| POST | `/api/member/profile`、`/api/member/password` | 改昵称 / 改登录密码 |
| POST | `/api/member/activation-requests` | 会员提交激活类别，按所选评价数扣除单项积分；当前五分钟周期结束自动返还总额的 2 倍 |
| GET/POST | `/api/invites` | 管理员查看邀请码 / 签发 1–50 个邀请码 |
| DELETE | `/api/invites/:id` | 管理员撤销尚未使用的邀请码 |
| GET | `/api/visitors` | 授权管理员查询前台访客 IP、访问页面和设备识别结果 |
| POST | `/api/analytics/events` | 前台上报页面访问、点击、表单状态与心跳；不接收表单字段值或凭据 |
| GET | `/api/admin/analytics/overview` | 用户监控总览、今日 UV/PV、注册转化、次日回访、热门页面、来源/设备分布和近 24 小时趋势 |
| GET | `/api/admin/visitors/online` | 最近 90 秒活跃的在线会话 |
| GET | `/api/admin/analytics/events` | 分页查询行为事件，可按事件类型筛选 |
| GET | `/api/visitors/{visitorId}/activity` | 查看匿名访客或已登录会员的行为时间线 |
| GET | `/api/admin/security/alerts` | 查询待核查或已处理的风险告警 |
| POST | `/api/admin/security/alerts/{id}/resolve` | 超级管理员将告警标记为已处理 |
| GET/POST | `/api/members` | 后台会员列表 / 新建 |
| GET/PUT/DELETE | `/api/members/:id` | 会员详情 / 修改（含启停用）/ 删除 |
| POST | `/api/members/:id/points` | 管理员增减活跃值 `{ delta, note }`，余额不足 400 |
| POST | `/api/members/:id/activation-requests/:requestId/review` | 管理员批准并发放申请积分，或驳回 |
| POST | `/api/members/:id/password` | 管理员重置会员密码 |

---

## 八、既有验收记录（本轮用户监控改动前）

本轮（v2.2.1 · 品牌语汇统一：活动与栏目改俱乐部口径）在 Windows 开发机与 Linux 云主机各完整执行一遍：

- `node scripts/smoke.js` → **PASS 76 / FAIL 0**（含品牌、地址、页脚不再暴露电话邮箱、弹窗四类价值主张、前台无中文残留）
- `node scripts/ui-check.js` → **PASS 78 / FAIL 0**（Chrome 无头 + CDP，桌面 6 段 + 手机 390×844 / 360×640 两档，截图 `_shots/01`–`26`）
- 云主机侧流程：上传 zip → 解包到空目录 → `PORT=8095 node server.js` → 同两条脚本，结果同上。

覆盖：首页渲染与四宫格入口、3 栏导航、图片加载、错误密码 401、CSRF 头 403、编辑账号越权 403、草稿隔离、发布生效、未登录预览拦截、版本回滚、上传/替换/删除、留言必填、全站发布；会员注册 / 重复用户名 409 / 弱密码 400 / 登录 / 改昵称 / 改密码 / 管理员增减活跃值 / 超额扣减 400 / 流水可见 / 停用后 403 / 删除后 401、客服与直播 iframe 注入拦截；后台 13 模块、页面列表 5 条、编辑器 4 区块 + 15 类区块库、媒体库 4 图 1 视频、设置回填（含弹窗字段）、调分弹窗；**手机端**横向溢出探测、汉堡菜单开合与抽屉、触控尺寸、表单字号 ≥16px、底部 tabbar 固定与安全区、联系弹窗贴合屏宽。

**未做（如实标注）**

- Docker 镜像未构建（本机与验证机均未装 Docker）。
- 未在用户自己的云服务器上执行部署，也没有可分享的公网地址。
- 云主机复验的命令与实际输出，以提报时的执行记录为准。

---

## 九、安全说明

- 密码用 `scrypt` + 随机盐，数据库不存明文；会话只存 token 的 SHA-256。
- 富文本输出时剥离 `<script>`、`<iframe>`、`on*=` 与 `javascript:`。
- 上传按 MIME + 扩展名白名单校验，图片 12MB、视频 300MB 上限；文件随机重命名。
- 客服 / 直播地址只接受 http(s)，其他协议在保存阶段就被拒绝，不会被写进 iframe。
- 已实现：登录失败限流、写请求头校验、角色权限、操作日志、素材删除同步删文件、活跃值账本事务化。
- 行为监控只保存匿名访客/会话 ID、页面路径、设备类别和操作状态；不采集表单字段值、密码、Cookie 或 Token。在线状态以最近 90 秒心跳判断；登录/注册及会员操作结果由服务端记录，页面与点击等浏览器事件可能缺失或被伪造。风险告警只供人工核查，不自动封禁；行为事件与会话保留 90 天，已处理告警保留 180 天。
- 仍需按环境补充：HTTPS、云防火墙、定期备份、按需 WAF。

---

## 十、私密联系弹窗（暗金 / 暗红）

前台不再直接暴露电话和邮箱。页脚 Contact 只保留一行地址 + 一个链接，点击弹出「Speak with your private advisor」弹窗：

- 视觉：暗红渐层卡片（`#3a1418 → #1b0a0d`）+ 暗金描边与衬线标题（`#c6a15b`），双层细边框做「会员卡」质感；关闭按钮、菱形项目符号统一金色。
- 内容：四条价值主张（独家隐私 / 可信连接 / 高质量匹配 / 精选连接）+ 结尾 Slogan，全部来自后台「系统设置 → 联系方式与私密弹窗」，正文支持 HTML（`<ul><li><strong>`）。
- 行为：点击遮罩、× 或 Esc 关闭；打开时锁滚动；不自动弹出，不影响首屏。
- 按钮：后台填了 `弹窗按钮链接` 才显示，只接受 http(s)，可指向预约表单或顾问微信页。

相关设置项：`contact_address`、`contact_modal_link_label`、`contact_modal_title`、`contact_modal_lead`、`contact_modal_body`、`contact_modal_note`、`contact_modal_link_url`。

## 十一、手机端适配

- 断点：≤1024 收窄栅格，≤760 切换移动布局，≤860 四宫格变两列。
- 页头 56px + `env(safe-area-inset-top)`，收起状态的移动菜单用 `visibility:hidden` 彻底退出命中层，不再压住 logo。
- hero 高度 `min(100svh - 56px - safe-area, 620px)`，内容底部对齐并叠加深色渐变，保证压字可读。
- 触摸目标：底部 tab ≥48px、表单输入 46px / 字号 16px（避免 iOS 聚焦放大）、次级按钮 ≥36px。
- 活动列表在手机端为「左图右文」（92×74 缩略图），正文 16px / 行高 1.68，section 间距 36px，标题与正文紧贴。
- 已验收：390×844 与 360×640 两档，探测 `documentElement.scrollWidth` 与越界元素，全部无横向滚动。