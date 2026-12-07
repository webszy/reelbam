# Stripe 本地支付联调

适用于本机 ReelBam 双 Worker、Clerk 开发实例及 Stripe Test Mode。下列 Stripe CLI 登录、事件转发和 Checkout 支付步骤由维护者执行。Phase 9.2 的自动化证据见[开发进度](REELBAM_PROGRESS.md)。

## 测试商品和账户

在同一个 Stripe Test Mode 账户为每个商品准备一次性 USD Price。正常价和促销价分别对应独立的 Price ID。按商品用途配置税码。Checkout 每单购买一份，Stripe 根据买家所在地展示币种、税额和可用支付方式。

| 商品 | 圣诞价 USD | 促销映射键 | 正常价 USD | 正常映射键 |
| --- | ---: | --- | ---: | --- |
| Generate Once | 2.09 | `generate_once_209` | 2.99 | `generate_once_299` |
| Starter · 50 Credits | 9.09 | `credit_pack_50_usd_909` | 9.99 | `credit_pack_50_usd_999` |
| Creator · 100 Credits | 16.09 | `credit_pack_100_usd_1609` | 18.99 | `credit_pack_100_usd_1899` |
| Studio · 300 Credits | 39.09 | `credit_pack_300_usd_3909` | 49.99 | `credit_pack_300_usd_4999` |

`REELBAM_CHRISTMAS_SALE` 是 Web 构建时开关。`pnpm dev` 和 `pnpm build:local:auth` 默认启用，普通构建和 Preview 构建默认使用正常价。可在启动或构建命令前设置 `REELBAM_CHRISTMAS_SALE=true` 或 `false`。更改后重启开发服务或重新构建 Web Worker。历史订单沿用下单时冻结的价格和权益。正常售价为拟定的本地测试对比价，公开上线前需审核原价宣传。

新建订单显式设置 `managed_payments[enabled]=true`。正式收款前，在对应的 Stripe 正式账户开通 Managed Payments，并配置正式商品和 Price。[Stripe 接入指南](https://docs.stripe.com/payments/managed-payments/update-checkout)既有订单重试沿用订单快照中的参数。

在同一 Clerk 开发实例准备两个可完成登录的账户 A、B。测试前分别记录 `/api/me` 中的内部账户 ID 和 Credits。Phase 8.4 已有作品属于本地访客，付款验收使用各自的 Clerk 业务账户。

## Webhook 转发和本地密钥

macOS 可通过 Homebrew 安装 Stripe CLI。以下命令在本地终端运行，登录时选择上面创建商品的测试账户。保持 listener 终端运行。下例使用双 Worker 的 3001 端口。使用 `pnpm run dev` 时，将转发地址的端口和 `APP_URL` 都改为 Nuxt 打印的端口（默认 3000）。[Stripe CLI 文档](https://docs.stripe.com/stripe-cli/use-cli)

```sh
brew install stripe/stripe-cli/stripe
stripe login
stripe listen --events checkout.session.completed,checkout.session.expired,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,charge.refunded,refund.created,refund.updated --forward-to http://localhost:3001/api/webhooks/stripe
```

现有 listener 若只订阅 completed 和 expired，测试延迟到账和退款前用上面的事件列表重新启动。Dashboard 上对应环境的 Webhook 也应订阅同一组事件。

在项目根目录的 `.dev.vars` 更新以下配置。保留文件中已有的 Clerk 开发凭证。`STRIPE_SECRET_KEY` 填同一环境的测试密钥，`STRIPE_WEBHOOK_SECRET` 填当前 **CLI listener** 显示的 `whsec_…`。Dashboard 注册的其他 Endpoint 使用各自的签名密钥。此 Hosted Checkout 集成使用服务端密钥，无需 publishable key。

```dotenv
APP_ENVIRONMENT=development
APP_URL=http://localhost:3001
NUXT_PUBLIC_SITE_URL=http://localhost:3001
STRIPE_MODE=test
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
NUXT_STRIPE_PAYMENT_ENABLED=true
NUXT_PUBLIC_STRIPE_PAYMENT_ENABLED=true
ENABLE_REAL_VIDEO_GENERATION=false
LOCAL_VIDEO_GUEST=false
```

Web 的 `NUXT_PUBLIC_CLERK_PUBLISHABLE_KEY` 和 `NUXT_CLERK_SECRET_KEY` 均取自已有开发实例。`workers/video-worker/.dev.vars` 同样设置 `ENABLE_REAL_VIDEO_GENERATION=false`、`LOCAL_VIDEO_GUEST=false`。支付凭证只由 Web Worker 读取。构建使用 `build:local:auth` 显式包含 Clerk。本地模板为 `.dev.vars.example`。

## D1 和 Web 服务

在项目根目录执行。双 Worker 共用 `.wrangler/state/video-local`。默认 Wrangler 本地 D1 使用另一处数据目录 `.wrangler/state/v3`，对该库应用目录可运行 `pnpm db:seed-local`。映射文件要应用到运行 Web 服务的同一份 D1。`video:local:init` 按 journal 增量迁移。种子可重复执行，新建的 Stripe 价格初始关闭。

```sh
pnpm video:local:init
pnpm db:preflight local
pnpm exec wrangler d1 execute DB --local --config wrangler.video-local.jsonc --persist-to .wrangler/state/video-local --file database/catalog.sql
cp -n database/configure-products.sql.example .wrangler/stripe-christmas-prices.local.sql
```

编辑 `.wrangler/stripe-christmas-prices.local.sql`，在当前价格模式的四个映射键对应行，将 `NULL` 换成带单引号的测试 **Price ID**。尚未准备的产品留空。脚本仅更新本环境 `billing_prices.provider='stripe'` 的 `provider_price_id` 和启用位。其他环境需独立 D1、Price 和密钥。

```sh
pnpm exec wrangler d1 execute DB --local --config wrangler.video-local.jsonc --persist-to .wrangler/state/video-local --file .wrangler/stripe-christmas-prices.local.sql
pnpm build:local:auth
pnpm video:dev --port 3001
```

在浏览器打开 `http://localhost:3001/api/billing/credit-packs`，检查 `purchasable` 包含已映射的套餐，`templates` 包含 `christmas-snow-effect`。修改 `.dev.vars` 后重启本地 Worker。

## 手动验收

1. **单次购买。** 本机开发环境使用 loopback APP_URL、Stripe Test Mode 并关闭真实生成时，可单独测试付款。此时无需配置 fal 或启动视频 Worker。打开 `http://localhost:3001/templates/christmas-snow-effect`，选择图片，点击橙色 Generate once，登录 A。确认仍在原模板并看到预览，再主动点击购买。核对当前开关对应的表中 Generate Once 税前价 和 Stripe 展示的应付总额。在测试模式使用 `4242 4242 4242 4242`、未来有效期、任意有效格式 CVC 和邮编。新订单在付款后直接返回 `/templates/christmas-snow-effect?order=…`。等待回调发放权益。主动确认生成前，核对一条权益、零新增 Credits、零新增视频任务。未上传照片在当前浏览器中按账户、模板和订单保留 15 分钟，Checkout 的独立回跳标签页可以恢复该草稿。[Stripe 测试支付](https://docs.stripe.com/testing)
2. **Credits 到账。** A 打开 `http://localhost:3001/pricing`，点击 Starter 的 Buy credits，在新标签页完成测试付款。原定价页应保持打开。如果浏览器拦截新标签页，在原页点击 Continue to Stripe Checkout 即可继续同一笔订单。待 Webhook 确认，检查 Header 和 `/api/me` 均增加 50 Credits。后台应有一条对应订单的 grant 和一条 `grant` 流水。刷新结果页、重新登录再查看，余额与订单应保持一致。
3. **取消和恢复。** 分别从模板和 Pricing 打开 Checkout，使用 Checkout 返回按钮。应回到原入口并看到取消提示。订单在 Session 有效期内为 `pending`，无权限发放。使用同一账户和同一标签页再次点击相同产品，核对此前的订单及 Session ID。Checkout 超期后可显式发起新的购买意图。
4. **拒付和过期。** 在测试 Checkout 输入 `4000 0000 0000 0002`，检查支付表单显示拒绝，订单未到账。卡片拒绝后仍可换卡重试。当未支付的 Session 过期，`checkout.session.expired` 将订单置为 `expired`。该回跳页展示本地订单状态。[Stripe 测试卡](https://docs.stripe.com/testing#declined-payments)
5. **等待 Webhook。** 在 Checkout 尚未付款时，用下方只读查询取得内部订单 ID，在同账户的第二个标签页打开 `/pricing?order=订单ID`。应显示确认中，余额维持原值。回到 Checkout 完成测试付款，观察第二个标签页随后显示已履约。离线测试另外覆盖写入故障后重投原事件。`stripe trigger` 创建的独立模拟 Session 缺少本站订单，无法验证原订单重放。
6. **账户隔离。** 保存 A 的结果页 URL，退出后查询 `/api/billing/orders/{A的订单ID}` 应为 401。登录 B 后应为 404。检查 B 的余额、付款历史和作品，然后切回 A 核对原订单。仅核对账户、历史和已购权益时可关闭两端视频开关。

## 支付结果弹框手动验收

本次运行时验收为 **NOT RUN**。使用离线 HTTP fixture 演练以下场景，关闭外部推理。

1. 让模板回跳订单依次返回 pending、已付款待履约、已履约。确认首次查询前已出现禁用的 Confirming payment...，同一个弹框内切换内容。窄屏检查摘要、按钮和关闭入口，键盘检查焦点和 Escape。
2. 在等待时关闭弹框，观察订单 GET 停止。重新打开模板，从 Step 02 的 Check existing order 查原订单。弹框超时后可点 Check Payment Status。让请求断网或一直等待，约 60 秒后应能手动复查；检查服务端订单状态和 Checkout 创建次数。
3. 为原账户准备单次可用权益和照片。核对弹框展示模板封面、名称、订单次数、时长和 Paid；生成器展示原用户照片。双击 Generate Now，仅一个任务引用原订单，Credits 消费为零。模拟创建响应丢失，按原请求键恢复。模拟明确创建失败，核对错误及剩余权益。
4. 在独立回跳标签页分别恢复已上传素材和本机文件。删除或过期原素材后选择 Upload Photo，重新选图并使用原权益。用 Maybe later 关闭后刷新，成功弹框应保持关闭，权益仍可用。对已占用和已消费订单核对查看原任务的入口。
5. 从模板发起 Credits 充值，分别使用新回跳和历史 Pricing 回跳。模拟 paid 但缺少 grant 流水，应保持确认中。补齐流水后，核对实际充值数量和可用余额。Continue Creating 后核对同一张照片、余额刷新，以及零任务创建。
6. 分别模拟 checkout=cancel、failed、expired、refunded、错误模板以及 A 账户订单在 B 账户打开。核对取消提示、终态文案和账户隔离。在慢请求期间退出或切换账户，确认旧响应不再改变弹框。

## 本地查询

在另一终端定义只读查询函数。下列查询省略原始图片、签名、支付 URL 和完整事件体。可按上一步记录的内部订单 ID 缩小范围。

```sh
rb_query() {
  pnpm exec wrangler d1 execute DB --local --config wrangler.video-local.jsonc --persist-to .wrangler/state/video-local --command "$1"
}
rb_query "SELECT code, amount, currency, active, provider_price_id FROM billing_prices WHERE provider='stripe' ORDER BY code"
rb_query "SELECT id, user_id, status, amount, currency, provider_checkout_id, provider_order_id, paid_at, fulfilled_at FROM billing_orders WHERE provider='stripe' ORDER BY created_at DESC LIMIT 10"
rb_query "SELECT provider_event_id, event_type, status, attempt_count, error_code FROM billing_webhook_events WHERE provider='stripe' ORDER BY updated_at DESC LIMIT 15"
rb_query "SELECT e.order_id, o.user_id, e.template_id, e.consumed_generation_id FROM generation_entitlements e JOIN billing_orders o ON o.id=e.order_id"
rb_query "SELECT r.order_id, o.user_id, json_extract(o.product_snapshot, '$.templateSlug') AS template, r.refunded_amount, r.used_generation_id FROM generation_purchase_refunds r JOIN billing_orders o ON o.id=r.order_id WHERE r.used_generation_id IS NOT NULL"
rb_query "SELECT source_id, user_id, granted_quantity, remaining_quantity, expires_at FROM entitlement_grants WHERE source_type='order'"
rb_query "SELECT source_id, grant_id, transaction_type, quantity, idempotency_key FROM entitlement_transactions WHERE source_type='order'"
rb_query "SELECT COUNT(*) AS video_tasks FROM video_generations"
```

`provider_checkout_id` 对应 `cs_test_…`，`provider_order_id` 对应本次付款的 `pi_…`。`paid_at` 有值而 `fulfilled_at` 为空时，付款已确认，权益仍在处理。单次权益的 `consumed_generation_id` 在成片登记前为空。预留通过任务的 `entitlement_order_id` 查询。

## 排障

| 观察结果 | 核对位置 |
| --- | --- |
| 无可买商品或 API 返回 503 | 检查两个购买开关、Clerk 构建、APP_URL、测试密钥及 CLI 签名密钥。核对 D1 的商品和价格均启用、Price 属于同一 Stripe 账户、一次性 USD 金额匹配。 |
| Webhook 400 | 复查当前监听器签名密钥、环境模式和本机时钟。由 CLI 直接转发原始正文，修改正文会导致验签失败。 |
| Webhook 409 | 用 CLI 显示的 `evt_…` 查询 `billing_webhook_events.error_code`，核对已创建订单、Session、Price、币种、金额及权限。修复故障后重投原事件。 |
| Checkout 创建结果不明 | 在原标签页、原账户复用购买意图。已有订单在创建后 23 小时内可用相同 Stripe 幂等键恢复。超过窗口且本地缺少 Session 时需维护者用订单 ID 对账。 |
| 成功回跳仍在确认 | 刷新或稍后重新打开同一结果页。检查 CLI 终端转发的端口、响应码及对应的已履约时间。回跳 URL 仅用于查单。 |
| 余额和作品异常 | 检查当前 Clerk 内部用户、`--persist-to` 以及两端 Worker 的绑定。历史访客视频由其原账户持有。 |

正式开放前还需确认退款、争议及历史未决款项的处理责任。Phase 9.3 的核对步骤如下。


## Phase 9.3 支付到生成

**计划于 2026-12-05 由维护者执行，所有场景均为 NOT RUN。** 先按本页配置 Clerk 开发账户、四个 Stripe Test Price、listener 和两端 `.dev.vars`。确认 `wrangler.video-local.jsonc` 与 `workers/video-worker/wrangler.jsonc` 指向同一份本地状态。首次运行 `pnpm video:local:init` 应只追加缺失迁移；运行 `pnpm db:preflight local` 核对 journal 末项 `0010_generation_purchase_recovery.sql`。沿用上面的目录种子与测试 Price 映射命令，用 `pnpm build:local:auth`、`pnpm video:dev --port 3001` 启动。记录两账户 `/api/me`、订单、流水、任务和输出资产基线。

| 场景 | 操作与可观察结果 |
| --- | --- |
| A · Generate Once | A 在圣诞模板选图并登录。本地支付测试保持真实生成关闭。使用已有上传或 15 分钟本地图片草稿，按当前目录成交价完成 Stripe 测试付款，等待已履约；返回模板、刷新、重开，确认找回同一权益。到生成验收窗口，上传或恢复原图，主动点 **Generate now**。两个标签同时确认应只有一个有效任务和一条初始 Outbox。余额前后相同。完成后检查同一任务、Output Asset、My Creations 播放及 Download。 |
| B · Credits | 从模板选择 Buy credits，买 Starter，断开并恢复 listener 时先显示确认中，再从服务端看到余额增加 50。返回原模板，选图或恢复上传。主动点击 Generate with credits。按当前 13 Credits 报价，初始余额为零的 A 应剩 37。核对一条 consume 操作和对应 grant 的流水、一次任务提交和原作品入口，无单次权益占用。再登录 B，比对 Credits、订单、任务、作品及私有媒体。 |
| C · 支付恢复 | 分别取消、输入测试拒绝卡、延迟及重投原订单签名事件。在第二标签、已关闭原标签及登录 B 的情况下打开结果页和原模板。A 应找回同一订单或 Checkout，未履约期间不生成，重投不补发。B 读取 A 的订单、任务和媒体应为 404。已上传且有效的原图可按所有者恢复；浏览器临时照片超过有效期或失去本标签的句柄后重新选图。 |
| D · 生成恢复 | 用本地 HTTP fixture 模拟最后一份余额、同键重试、两键争用一个权益、拒绝、未知受理、R2 中断和 D1 登记中断。关闭 Web 或 Worker 开关时核对无新 Submit。已知失败只释放原权益或按账本结算一次。未知受理保留 Attempt，转存使用原 Request ID。恢复后只有一个已登记输出，重放成功不重复扣款。检查重新登录后的历史与下载。 |

异常场景使用 `pnpm test:unit`、`pnpm test:data`、`pnpm test:video-engine` 和项目的本机 HTTP fixture。浏览器 fixture 入口是 `pnpm test:creation-browser` 与 `pnpm test:video-browser`。在发布配置中切换模型无法把圣诞模板变成 Mock。实际生成窗口由维护者另行确认素材、账户和成本预算。仅在该窗口为两端设置 `ENABLE_REAL_VIDEO_GENERATION=true`、`GENERATION_TEST_ONLY=true`、`GENERATION_TEST_USER_IDS=<测试账户的内部 ID>` 与 `GENERATION_ENABLE_FAL=true`。两端核对 `GENERATION_MAX_TASK_COST_MICROS`，Web 同时核对 `GENERATION_MAX_CONCURRENT_TASKS` 和 `GENERATION_DAILY_BUDGET_MICROS`。当前单任务估算为 210000 micro USD，若当天要实测两条路径，先核准覆盖两次提交和当天已有敞口的预算。`FAL_KEY` 仅供 Video Worker，`VIDEO_INPUT_TRANSPORT=base64` 继续使用已有输入限制。重启双 Worker 使配置生效，完成后关闭两端开关并重启。用关停后的查询、播放及下载验证历史访问。

下列只读查询可通过本页的 `rb_query` 在手动验收时交叉核对。记录内部 ID、数量和状态即可。

```sh
rb_query "SELECT g.id,g.user_id,g.template_slug,g.status,g.entitlement_order_id,g.quoted_credits,g.single_price_cents,g.estimated_cost_micros,g.image_asset_id,g.output_asset_id,e.consumed_generation_id FROM video_generations g LEFT JOIN generation_entitlements e ON e.order_id=g.entitlement_order_id ORDER BY g.created_at DESC LIMIT 10"
rb_query "SELECT generation_id,operation_type,intended_quantity,spendable_quantity FROM video_credit_operations ORDER BY created_at DESC LIMIT 20"
rb_query "SELECT generation_id,event_type,delivery_status FROM video_outbox ORDER BY created_at DESC LIMIT 20"
rb_query "SELECT generation_id,attempt_number,acceptance_status,provider_request_id FROM video_attempts ORDER BY created_at DESC LIMIT 10"
```
