# ReelBam

ReelBam 是运行在 Cloudflare 上的 Nuxt 4 视频模板平台。AI Christmas Snow Effect 与 Cinematic Portrait 共用单图生成器、Credits 账本、异步 Video Worker 和私有作品库。圣诞模板提供可索引的正式详情页，Cinematic Portrait 保持 Preview。真实生成对经过明确授权的测试账户开放，默认关闭。

| 从哪里开始 | 文档 |
| --- | --- |
| 模块、页面、状态与当前交付 | [架构](docs/REELBAM_ARCHITECTURE.md) · [进度](docs/REELBAM_PROGRESS.md) · [工程基线验收](docs/reviews/STEP7_5_ARCHITECTURE_CLEANUP.md) |
| 开发与接口 | [AGENTS.md](AGENTS.md) · [API 合同](docs/API_REFERENCE.md) |
| 模型、模板与运维 | [视频引擎及人工复核](docs/VIDEO_ENGINE_V01.md) · [模板新增指南](docs/VIDEO_TEMPLATE_GUIDE.md) · [单次真实生成验收](docs/CINEMATIC_PORTRAIT_SMOKE.md) |
| 阶段证据 | [Step 4 模型及输入](docs/reviews/STEP4_MODEL_MAPPERS_AND_INPUT_ASSETS.md) · [Step 5 私有成片](docs/reviews/STEP5_REMOTE_VIDEO_OUTPUT.md) · [Step 6 人像模板](docs/reviews/STEP6_CINEMATIC_PORTRAIT.md) · [Step 7 生成器与作品](docs/reviews/STEP7_GENERATOR_AND_MY_CREATIONS.md) |

## 已保留

- `/` 通用首页、`/login` 登录/注册与全局登录弹窗。
- `/pricing` 通用定价；支付完成后回到 `/pricing?order=...`，从服务端轮询订单状态。
- Clerk 会话鉴权、D1 本地用户同步、安全登录返回地址。Clerk 控制台中配置的 OAuth/邮箱登录方式由 Clerk 组件承载。
- Stripe Hosted Checkout 支持单次模板权益与 Credits 充值。服务端按订单快照履约，历史 Creem 订单保留原供应商和流水。
- GA4 已接入 `G-SNYP5DWY31`，首次页面就绪及 Nuxt 页面切换后上报 pageview；地址中的查询参数和 hash 不参与上报。
- D1 + Drizzle 初始迁移、离线可展示的页面、Worker 本地预览及部署脚本。

视频任务使用 Cloudflare Queues，私有图片和生成的视频使用 R2，任务、资产元数据和 Credits 账本使用同一环境的 D1。

## 本地启动

使用 Node 22.19+（22.x）、24.11+（24.x）或 >=26（推荐 Node 24 LTS），以及 pnpm 11.24。Nuxt 已升级并固定为 4.5.2，其余直接依赖保持原版本；Worker compatibility_date 沿用 2026-07-28，匹配 Wrangler 4.114.0 自带 workerd 支持范围。升级 Wrangler 后再验证并更新兼容日期。

```sh
pnpm install --frozen-lockfile
cp -n .env.example .env.dev
cp .dev.vars.example .dev.vars
pnpm db:deploy-local
pnpm db:seed-local
pnpm dev
```

默认访问 `http://localhost:3000`。不填密钥也可查看首页、定价和法律页面；登录显示不可用，购买按钮禁用。默认 D1 使用占位 ID，仅用于本地模拟，不连接原项目数据库。

`pnpm run dev` 启动时先读取 `.env`，再读取 `.env.dev`，缺少任一文件都会跳过。同名变量优先使用 shell 已导出的值，其次是 `.env.dev`，最后是 `.env`。修改 `.env.dev` 后重启开发服务器。Nuxt 构建读取 `.env`，Wrangler 本地运行读取 `.dev.vars`，生产密钥通过 Worker secrets 配置。

## Clerk

Nuxt 开发时在 `.env.dev` 配置 `NUXT_PUBLIC_CLERK_PUBLISHABLE_KEY` 和 `NUXT_CLERK_SECRET_KEY`。构建时在 `.env` 或构建环境中配置，Wrangler 本地运行时在 `.dev.vars` 配置。在 Clerk 配置允许的应用域名和 OAuth 回调。登录或注册完成后返回打开登录入口时的站内页面，保留查询参数和锚点。直接访问 `/login` 且没有有效返回地址时，登录后回到首页。

D1 用户通过受保护 API 中的 `ensureLocalUser` 按需同步；`/api/me` 返回基本资料和有效额度。保留原项目 Clerk 2.6.21 的 runtimeConfig 合并 patch，版本已固定，升级 SDK 时应重新检查该 patch。

没有保留 `/api/webhooks/clerk`：原实现只用于 Meta 注册转化，并非用户同步。当前不提供 Clerk 删除用户的自动同步；如需要，应新增独立的验签 webhook 和业务数据处理策略。

本地双 Worker 验证登录时，使用 `pnpm build:local:auth` 构建并从 Web `.dev.vars` 注入 Clerk 开发凭证。运行 `pnpm test:auth` 使用临时数据库和离线签名会话检查身份归属。`pnpm video:dev` 使用本地持久化数据；真实浏览器验收沿用该数据及两个独立的 Clerk 测试账户。[本地配置](docs/LOCAL_REAL_VIDEO_GENERATION.md#仅验证-clerk-身份) · [Phase 9.1 验收](docs/reviews/PHASE9_1_AUTHENTICATION.md)

## ReelBam V1 商品与模板计费

`shared/billing-catalog.ts` 定义商品键、价格和权益。金额使用最小货币单位整数。D1 按环境在 `billing_prices.provider_price_id` 保存 Stripe Price。每条 Stripe 价格编码在下表基础上加 `stripe_` 前缀。

| Pricing 商品 | 内部键 | 价格编码 | Credits | USD | 有效期 |
| --- | --- | --- | ---: | ---: | ---: |
| Starter | `credits_starter` | `credit_pack_50_usd` | 50 | 4.99 | 365 天 |
| Creator | `credits_creator` | `credit_pack_100_usd` | 100 | 8.99 | 365 天 |
| Studio | `credits_studio` | `credit_pack_300_usd` | 300 | 19.99 | 365 天 |

三个套餐都是一次性充值。模板按自己的规则消耗通用 Credits。`single_generation` 的六个预设键为 `generation_199`、`generation_299`、`generation_399`、`generation_499`、`generation_699` 和 `generation_999`，对应 USD 1.99、2.99、3.99、4.99、6.99 和 9.99。多个模板可以选同一个键。

圣诞模板使用 `generation_199`，单次权益 USD 1.99。创建订单时保存模板、版本、配置、金额和 Price。验签确认后发放一次权益。Credits 订单按购买时的数量及有效期写入原有账本。后台返回的订单状态区分已付款和已履约，用户可以刷新结果页或返回模板。

本地测试使用两端关闭视频推理的双 Worker、Clerk 开发账户及独立 Stripe Test Mode Price。配置、启动命令、验签转发、查询订单和重放步骤见 [Stripe 本地联调指南](docs/STRIPE_LOCAL_TEST.md)。

## GA4 和站点信息

GA4 ID `G-SNYP5DWY31` 直接写在 `app/plugins/analytics.client.ts`，不需要 `.env` 或 Worker vars。插件在首次页面就绪和 Nuxt 页面切换完成后发送一次 `page_view`，同一路径的查询参数或 hash 变化不重复计数。页面地址和引荐地址均去掉查询参数及 hash，标题取自更新后的页面；Google Signals 和广告个性化已关闭。

为避免与手动上报重复，在 GA4「管理 → 数据流 → Web 数据流 → 增强型衡量 → 页面浏览 → 显示高级设置」中关闭“基于浏览器历史事件的页面变化”。上线后可通过 GA4 实时报告检查访问。

`.env` 仍用于配置站点名称、描述和 `NUXT_PUBLIC_SITE_URL`，生产环境通过 Worker vars 配置这些站点信息。

`/terms`、`/privacy`、`/refund-policy` 是明确的待发布占位页，没有复制原站法律条款，上线前填写自己的内容。UI 没有假称现有个人资料编辑页；账号管理使用 Clerk UserButton。

## 部署到自己的 Worker / D1

本地首次真实视频生成使用圣诞模板、单个测试账户和私有图片的 Base64 传输。凭证位置、13 Credits 初始化、定时恢复及手动验收见[本地真实生成指南](docs/LOCAL_REAL_VIDEO_GENERATION.md)。

本地双 Worker 使用 `pnpm video:local:init`、`pnpm db:preflight local`、`pnpm build` 和 `pnpm video:dev`，状态位于 `.wrangler/state/video-local`。常规 Nuxt 和 `db:deploy-local` 的默认本地 D1 使用不同的持久化目录。`--persist-to` 可指定另一份本地视频测试状态。

Preview Web 使用 `wrangler.preview.jsonc`，Video 使用 `workers/video-worker/wrangler.jsonc --env preview`。生产两个配置的 D1 ID 当前为占位值。为获准发布的目标分别配置两个 Worker 的 D1、私有 R2、Queue/DLQ、Service Binding、Cron 和应用 origin，核对环境隔离。生产两端均须设置 `APP_ENVIRONMENT=production`。

部署前的 `pnpm db:preflight preview` 或 `pnpm db:preflight production` 只读查询目标 D1。它核对两端绑定、迁移目录、仓库 journal、已应用 SQL 顺序与资产可用性列。任一不一致将中止。当前记录为 `0007_output_availability.sql`，下次发布以检出版本的 journal 为准。需要补迁移时先取得目标数据库授权，再单独执行迁移并重跑预检。[迁移日志](drizzle/meta/_journal.json) · [预检实现](scripts/check-migrations.mjs)

生产 secrets 使用 Wrangler 独立设置（不要提交到源码）：

```sh
pnpm exec wrangler secret put NUXT_PUBLIC_CLERK_PUBLISHABLE_KEY
pnpm exec wrangler secret put NUXT_CLERK_SECRET_KEY
pnpm exec wrangler secret put STRIPE_SECRET_KEY
pnpm exec wrangler secret put STRIPE_WEBHOOK_SECRET
```

Clerk publishable key 是公开配置，也可作为 vars；secret key 和 Stripe keys 必须保持服务端 secret。构建环境的 `.env`/CI 也需配置两个 Clerk keys，以启用 Clerk 模块。以上命令仅为操作说明，本次抽取未执行。

`pnpm deploy` 与 `pnpm deploy:video` 使用生产配置。`pnpm deploy:preview` 与 `pnpm deploy:video:preview` 使用独立 Preview 配置。这四个命令先做迁移预检。远端迁移、种子、部署和真实模型调用都需要针对目标的授权。

## 验证和开发

```sh
pnpm lint
pnpm typecheck
pnpm typecheck:video
pnpm typecheck:video-bindings
pnpm db:check
pnpm test:unit
pnpm test:template
pnpm test:video
pnpm test:data
pnpm test:video-fixture
pnpm build
pnpm test:video-engine
pnpm test:video-browser
pnpm test:creation-browser
```

浏览器回归使用系统 Chrome 与 Playwright。测试可从 `REELBAM_PLAYWRIGHT` 指向的安装载入 Playwright。验证 Preview 构建时使用以下命令，最后用 `pnpm build` 恢复默认生产产物。

```sh
pnpm build:preview
REELBAM_EXPECT_GENERATOR_PREVIEW=1 node --experimental-transform-types --import ./scripts/alias-register.mjs --test tests/site-browser.mjs
pnpm exec wrangler deploy --dry-run --config wrangler.preview.jsonc --outdir /tmp/reelbam-web-preview
pnpm exec wrangler deploy --dry-run --config workers/video-worker/wrangler.jsonc --env preview --outdir /tmp/reelbam-video-preview
```

`pnpm deploy:check` 构建并 dry-run 默认 Web Worker。真实 Clerk 会话、请求级账单、远端资源和成片质量仍待在相应环境验收。[工程回归及限制](docs/reviews/STEP7_5_ARCHITECTURE_CLEANUP.md)

### 历史记录 · Nuxt 4.5.2 升级

升级后已验证类型检查、lint、139 项单元测试、普通构建、启用 Clerk 模块的构建以及 Worker dry-run。开发服务器首页响应正常。Nuxt DevTools 3.4.4 已修复 Vite hook 警告。项目直接声明与 `@clerk/nuxt` 匹配的 `@clerk/vue`，供 Vite 在开发时预编译。Nuxt CLI 的 `@bomb.sh/tab` 对 `cac` 的 peer 版本声明仍可能触发安装警告。真实 Clerk 登录和 Stripe 支付仍需使用自己的配置验证。
