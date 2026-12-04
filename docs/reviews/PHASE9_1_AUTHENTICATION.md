# Phase 9.1 · Clerk 登录与业务身份验收

2026-12-04 · Local Dev · **BLOCKED**

真实 Chrome 已打开现有 Clerk 开发实例，验证选图、登录入口和取消。邮箱注册到达 Clerk 的 “Verifying your request”，本次未获得已登录的真实 Session。Phase 8.4 原片属于本机访客。两个条件分别影响 Test A 和 Test B/C。

## 身份与 API

| 数据或入口 | 已核对的身份依据 |
| --- | --- |
| Profile、Credits | `@clerk/nuxt` 中间件验证 session token。`ensureLocalUser` 用已验证的 Clerk ID 查询 Backend User，按 `users.clerk_user_id` 唯一索引 upsert，保留内部 `users.id`。登录只同步资料。`/api/me` 返回有效 grant 的可花余额。 |
| Ledger、订单、支付记录 | grant、transaction、order 持有内部 `user_id`。付款历史按订单所有者查询，积分活动同时核对 transaction 与 grant 所有者，退款和争议追溯原订单。按需同步已满足当前业务，仓库只接收 Creem 的验签回调。 |
| 上传、任务、Attempt、成片 | 上传、预订、幂等查询、详情、列表和媒体均从服务端会话解析所有者。Attempt 通过 `generation_id` 关联。成片读取同时检查成功任务、资产归属及 R2 对象完整性。私有播放、HEAD、Range、附件下载共用这条路径。 |
| 未登录与跨账户 | 受保护的身份、账单、任务和媒体接口要求登录。无会话为 401，其他账户的具体订单、任务及媒体为 404。公开模板与 `/api/video/access` 可匿名读取，匿名报价关闭。上传、创建和删除继续检查同源。Provider 输入仍通过现有的限时签名入口。 |

## 本轮修复

- 根 `build` 在此工作区没有 `.env`，以普通构建启动会省略 Clerk 模块。本地专用 `pnpm build:local:auth` 显式包含现有模块，密钥由 Web Worker 运行时注入。两个忽略的本地 `.dev.vars` 已关闭 `LOCAL_VIDEO_GUEST`，推理与支付开关均关闭。即使在带旧访客 Cookie 和访客开关的登录构建中，视频接口也使用 Clerk 身份。
- 选图后，两种现有 Generate 入口都可触发同一个登录弹窗。Header 和私有页面在认证初始化期间显示检查状态。登录后，Header 通过 `/api/me` 读取余额，沿用 My Creations 链接和 Clerk `UserButton` 的账户管理与退出入口。登录组件长时间未就绪时提供重载入口。
- Generate 在打开弹窗前等待图片草稿保存。图片文件保存在 IndexedDB，标签页只保留随机句柄、到期时间及模板回跳。草稿有效期 15 分钟，回跳后绑定首次确认的账户，持久文件在领取时原子读取并删除。取消保留当前页预览并清理登录句柄。退出和换号清理旧图片引用，未确认的请求仍按原账户和模板隔离。圣诞模板只有一个图片输入，其他生成参数来自既有模板定义。
- 账户切换或退出会卸载旧订单状态组件，取消轮询和在途请求。作品列表、播放组件、任务监视器、上传请求和余额均按当前所有者更新。登录后自动读取余额、报价和已有请求，新的上传和生成须分别点击。

## 浏览器与本地数据

| 验收项 | 本次观察 |
| --- | --- |
| Test A · 登录入口与取消 | Chrome 158.0.8127.108，新浏览器上下文，`http://localhost:3001/templates/christmas-snow-effect`。通过真实开发实例握手后页面 200。选现有仓库图片并点击 Generate，真实弹窗显示 Google、邮箱及密码。点击关闭返回同一模板，预览可解码，登录回跳句柄已清空。本机业务写请求 0。 |
| 登录组件加载失败 | 单独的 Chrome 上下文阻断 Clerk 脚本，登录页显示重载入口。解除阻断后点击重载，真实 Clerk 表单恢复。该检查未使用账户凭证。 |
| Test A · 完成登录 | 使用开发测试邮箱进入真实注册表单，后续停在 Clerk 请求验证。实际注册完成、成功登录后的头像与菜单、真实 Credits、刷新与关闭浏览器后的 Session 恢复、退出及真实会话过期待维护者实测。离线回归另覆盖已签名会话、过期拒绝、回跳和图片恢复。 |
| Test B · Phase 8.4 原片 | 只读查询 `.wrangler/state/video-local`，唯一任务为 `succeeded`。任务、输入、输出属于同一个 `local-video-*` 访客，3 条用户记录均为开发访客，Clerk 用户 0。原 MP4 的 D1 长度及本地 R2 实际文件长度均为 2,344,811 字节，SHA-256 匹配。原访客的浏览器播放、拖动及下载记录见 [Phase 8.4](PHASE8_4_OUTPUT_RECOVERY.md)。当前库无法用 Clerk 账户 A 完成此项。 |
| Test C · 两个真实账户 | 仍待两个独立 Clerk 测试会话。离线用两份独立签名会话验证账本、订单、任务、图片、成片和历史列表隔离，在 Chrome 同一标签页切换测试身份后，旧作品和播放器消失，余额随账户刷新。 |

验收前后，本地业务库均为 1 项任务、1 个 Attempt、2 项资产、1 条原视频 Credits 操作、0 个 grant、0 条权益交易和 0 个订单。原片所有权保持原值。浏览器回归及身份测试使用各自的临时数据库。项目未部署。

## 自动化复验

八组仓库回归合计 578 项通过，失败、跳过和取消均为 0。另有 1 项 Clerk 中间件集成测试通过。Preview 页面复验的 3 项另计。

| 根脚本 | 本次检查 |
| --- | --- |
| `test:unit`、`test:video`、`test:template`、`test:data` | 188、37、99、167 项 |
| `test:video-engine`、`test:video-fixture`、`test:creation-browser`、`test:video-browser` | 73、2、9、3 项。生成回归使用本地 HTTP fixture。 |
| `build:local:auth` 后的 `test:auth` | 用临时 RSA 密钥、JWKS 和 Backend User 响应驱动实际 Clerk 中间件与 Nitro 路由。覆盖并发首次同步、重复登录、邮箱变化、两个账户同邮箱、零初始化奖励、历史 Credits/订单/作品、过期 Session、旧访客 Cookie、媒体 HEAD/Range 及下载。 |
| 工程检查 | lint、Nuxt typecheck、视频代码与测试类型、Wrangler 绑定类型、`db:check`、本地 D1 preflight、生产和 Preview 构建、两个 Worker 的 Preview dry-run。Preview 页面另在 Chrome 检查。 |

## 维护者复验与支付阶段准备

1. 使用当前两端关闭推理与访客模式的本地配置，运行 `pnpm build:local:auth`，在匹配回跳配置的本机端口打开模板。用两个已有测试账户或通过 Clerk 的正常注册验证，记录登录、刷新、重开、退出、取消和错误状态。
2. 在测试账户 A 选图后完成登录，核对同一模板、图片预览、Header 余额与 `/api/me`。登录期间的观察值应为上传、生成和订单创建 0 次。
3. Test B 需要具有可核实 Clerk 归属的历史作品及对应本地 D1/R2 状态。若验收必须使用当前 Phase 8.4 原片，需先由维护者决定并单独授权访客所有权认领方案。当前阶段保留原数据。用 A 播放、下载、重登，再切 B 验证详情、资产及下载返回 404。
4. Phase 9.2 开始前准备独立 Creem 测试环境、测试商品映射、开发回调地址和验签配置，明确测试订单所属内部用户 ID，准备重复回调与退款后重放用例。支付开关和联调授权留给下一阶段。
