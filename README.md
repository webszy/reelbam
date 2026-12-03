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
- Creem 一次性购买、商品价格校验、幂等订单、HMAC webhook 验签、原子发放额度、退款按比例回收、争议记录。
- GA4 已接入 `G-SNYP5DWY31`，首次页面就绪及 Nuxt 页面切换后上报 pageview；地址中的查询参数和 hash 不参与上报。
- D1 + Drizzle 初始迁移、离线可展示的页面、Worker 本地预览及部署脚本。

视频任务使用 Cloudflare Queues，私有图片和生成的视频使用 R2，任务、资产元数据和 Credits 账本使用同一环境的 D1。

## 本地启动

使用 Node 22.19+（22.x）、24.11+（24.x）或 >=26（推荐 Node 24 LTS），以及 pnpm 11.24。Nuxt 已升级并固定为 4.5.2，其余直接依赖保持原版本；Worker compatibility_date 沿用 2026-07-28，匹配 Wrangler 4.114.0 自带 workerd 支持范围。升级 Wrangler 后再验证并更新兼容日期。

```sh
pnpm install --frozen-lockfile
cp .env.example .env
cp .dev.vars.example .dev.vars
pnpm db:deploy-local
pnpm db:seed-local
pnpm dev
```

默认访问 `http://localhost:3000`。不填密钥也可查看首页、定价和法律页面；登录显示不可用，购买按钮禁用。默认 D1 使用占位 ID，仅用于本地模拟，不连接原项目数据库。

`.env` 由 Nuxt 开发/构建脚本读取；`.dev.vars` 为 Wrangler 本地运行环境。不要把 `.env` 当作生产 Worker secrets，也不要提交这两个文件。Clerk 模块是否加载是在 Nuxt 启动/构建时确定的，所以配置后必须重启/重新构建。

## Clerk

在 `.env` 和 `.dev.vars` 填入你自己的 `NUXT_PUBLIC_CLERK_PUBLISHABLE_KEY`、`NUXT_CLERK_SECRET_KEY`，并在 Clerk 配置允许的应用域名和 OAuth 回调。登录或注册完成后返回打开登录入口时的站内页面，保留查询参数和锚点。直接访问 `/login` 且没有有效返回地址时，登录后回到首页。

D1 用户通过受保护 API 中的 `ensureLocalUser` 按需同步；`/api/me` 返回基本资料和有效额度。保留原项目 Clerk 2.6.21 的 runtimeConfig 合并 patch，版本已固定，升级 SDK 时应重新检查该 patch。

没有保留 `/api/webhooks/clerk`：原实现只用于 Meta 注册转化，并非用户同步。当前不提供 Clerk 删除用户的自动同步；如需要，应新增独立的验签 webhook 和业务数据处理策略。

## ReelBam V1 商品与模板计费

`shared/billing-catalog.ts` 定义商品键、价格和权益。金额使用最小货币单位整数。D1 的 `billing_prices.provider_product_id` 保存每个环境自己的 Creem 商品 ID。新建数据库使用下表中的价格编码。已有数据库若使用内部键作为价格编码，重复执行种子时会沿用原记录。

| Pricing 商品 | 内部键 | 价格编码 | Credits | USD | 有效期 |
| --- | --- | --- | ---: | ---: | ---: |
| Starter | `credits_starter` | `credit_pack_50_usd` | 50 | 4.99 | 365 天 |
| Creator | `credits_creator` | `credit_pack_100_usd` | 100 | 8.99 | 365 天 |
| Studio | `credits_studio` | `credit_pack_300_usd` | 300 | 19.99 | 365 天 |

三个套餐都是一次性充值。模板按自己的规则消耗通用 Credits。`single_generation` 的六个预设键为 `generation_199`、`generation_299`、`generation_399`、`generation_499`、`generation_699` 和 `generation_999`，对应 USD 1.99、2.99、3.99、4.99、6.99 和 9.99。多个模板可以选同一个键。

- **调整商品**。修改商品条目的名称、金额、币种、数量、有效期、目录启用状态或排序，运行 `pnpm db:seed:generate` 并提交生成的 `database/catalog.sql`。在目标环境应用种子后，服务端会逐项校验目录、数据库和 Creem 上的金额。重复执行种子会同步商品定义，保留各环境已有的 Creem 映射和价格启用状态。
- `christmas-snow-effect` 的单图任务固定五秒，测试扣除 13 Credits，单次展示价为 USD 1.99。首页与 `/templates` 提供模板入口，`/sitemap.xml` 收录正式详情页。当前展示原创圣诞封面，样片待真实生成及公开展示审核。
- 充值订单在创建时保存内部键、Creem 商品 ID、金额、币种、Credits 数量和有效期。验签回调按订单快照发放并记录实付金额。新版订单回调省略实付金额时，会向 Creem 查询同一笔 Checkout。已有订单继续使用购买时的权益，包括早期的 5、10、30 Credits 及现行的 50、100、300 Credits。使用同一幂等键和同一套餐的任一编码重试都会返回原订单的处理结果。

## Creem 映射与上线顺序

1. 在目标 D1 应用 journal 中的全部迁移（其中 `0004` 引入 V1 商品），再应用 `database/catalog.sql`。本地分别使用 `pnpm db:deploy-local` 和 `pnpm db:seed-local`。迁移扩展商品类型并为订单新增可空快照列。已有商品保留原主键、映射与外键，旧订单的新增列为空。迁移无需换算余额或改写订单权益。
2. 在对应 Creem 环境选择启用的、一次性、含税商品。让商品的币种和售价与目录一致。复制 `database/configure-products.sql.example`，只为已准备销售的商品填入该环境的真实 ID，其他项保留 `NULL`。例如本地执行以下命令。

```sh
pnpm exec wrangler d1 execute DB --local --file /absolute/path/to/your-products.sql
```

3. 映射脚本为已填写 ID 的价格设置 `active = 1`。新价格默认 `active = 0`，留空会保留已有映射。重新执行种子会保留数据库中商品和价格各自的启用状态。如果是从旧版迁移且商品曾设为停用，恢复销售时也需启用其 `billing_products.active`。若两个版本的编码在数据库中同时存在，按表中的价格编码读取该套餐。要暂停销售，将对应的 `billing_prices.active` 设为 `0`。
4. 配置 Clerk、可信的 `APP_URL`、`CREEM_API_KEY` 与 `CREEM_WEBHOOK_SECRET`。在 Creem 注册 HTTPS `/api/webhooks/creem`，订阅 `checkout.completed`、`refund.created` 和 `dispute.created`。测试和正式环境分别使用各自的数据库、ID、密钥与 webhook。`APP_ENVIRONMENT=production` 选择 Creem 正式 API，其他环境选择测试 API。
5. 在已配置环境构建、部署后，通过 `NUXT_CREEM_PAYMENT_ENABLED`、`NUXT_PUBLIC_CREEM_PAYMENT_ENABLED` 开放购买。Pricing 会单独查询每个充值包是否可购买。公开预览配置默认关闭支付。

支付成功回跳页展示本地订单状态。Credits 由验签并匹配订单的 `checkout.completed` 回调发放。`refund.created` 处理 Creem 已发起的退款，`dispute.created` 记录已开启的争议。

模板页展示两种商业报价，实际提交由单独的授权测试按钮发起。测试任务经过现有 Credits 账本和视频 Worker，成功后可在 `/my-creations` 播放和下载。单次付款、模板专属订单和付款后的权益核销留待支付阶段开发。

<details>
<summary>V1 计费变更文件清单</summary>

| 范围 | 文件 |
| --- | --- |
| 商品、模板及使用说明 | `shared/billing-catalog.ts`、`shared/templates.ts`、`shared/template-view.ts`、`README.md` |
| Pricing 与模板页面 | `app/components/billing/Plans.vue`、`Benefits.vue`、`Faq.vue`、`CheckoutButton.vue`、`ClerkCheckoutButton.client.vue`、`app/components/generator/single-image/GenerationActions.vue`、`app/components/template/Landing.vue` |
| 商品种子与渠道映射 | `scripts/generate-catalog.mjs`、`database/catalog.sql`、`database/configure-products.sql.example` |
| 数据结构及迁移 | `packages/data/src/schema/billing-values.ts`、`packages/data/src/schema/billing.ts`、`drizzle/0004_v1_pricing.sql`、`drizzle/meta/0004_snapshot.json`、`drizzle/meta/_journal.json` |
| 商品可用性、Checkout 与模板报价 | `server/api/billing/credit-packs.get.ts`、`server/services/billing-checkout.ts`、`server/types/billing.ts`、`server/templates/engine.ts`、`server/utils/zBilling/application/create-checkout.ts`、`server/utils/zBilling/providers/creem.ts` |
| 回调、订单与账户账单 | `server/api/webhooks/creem.post.ts`、`server/utils/zBilling/application/handle-webhook.ts`、`server/utils/zBilling/domain/order.ts`、`server/api/billing/summary.get.ts`、`server/utils/zBilling/domain/account-summary.ts`、`app/components/billing/Account.client.vue` |
| 支付与模板回归 | `server/api/webhooks/creem.test.ts`、`server/services/billing-checkout.test.ts`、`server/utils/zBilling/test/create-checkout.test.ts`、`server/utils/zBilling/domain/account-summary.test.ts`、`server/templates/engine.test.ts` |
| 数据迁移与测试环境 | `packages/data/test/pricing-migration.test.ts`、`packages/data/test/migration-shape.test.ts`、`packages/data/test/ledger-harness.ts`、`packages/data/test/nitro-globals.d.ts`、`workers/video-worker/test/engine-roundtrip.test.mjs` |

</details>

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
pnpm exec wrangler secret put CREEM_API_KEY
pnpm exec wrangler secret put CREEM_WEBHOOK_SECRET
```

Clerk publishable key 是公开配置，也可作为 vars；secret key 和 Creem keys 必须保持服务端 secret。构建环境的 `.env`/CI 也需配置两个 Clerk keys，以启用 Clerk 模块。以上命令仅为操作说明，本次抽取未执行。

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

升级后已验证类型检查、lint、139 项单元测试、普通构建、启用 Clerk 模块的构建以及 Worker dry-run。开发服务器首页响应正常。当前上游 Nuxt CLI 的 `@bomb.sh/tab` 对 `cac` 的 peer 版本声明，以及 Nuxt DevTools 的 Vite hook 会出现兼容性警告；本次检查未发现影响启动或构建。真实 Clerk 登录和 Creem 支付仍需使用自己的配置验证。
