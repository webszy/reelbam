# Phase 9.2 · Stripe 支付适配 · 2026-12-04

## A. 参考项目

需求中的路径为空。本次以相邻工作区 `/Volumes/Development/Workspace/NativeType/apps/web` 为只读参考。其 `web2` 副本的 `stripe-client.ts` 和 `stripe-webhook.ts` 与 `web` 相同。审查了客户端、Checkout 参数、环境检查、产品目录、预留订单、状态查询、签名入口、支付迁移，以及 `test/stripe-client.test.ts` 和 `test/billing-webhook.test.ts`。

沿用官方 SDK 的 fetch 客户端、私有环境密钥、先验 Price、固定订单幂等键、异步原文验签和 line item 核对。ReelBam 用已有 Clerk 内部用户和 Drizzle 订单作为归属依据，Credits 进入原账本，单次付款发放指定模板权益。此次选择 Hosted Checkout 卡支付，固定 `stripe@23.1.0`，依照该版本类型使用 `allowed_payment_method_types`。参考项目的订阅、许可证及商品标识未迁入。

## B. 实现

- 两条购买路径共用 `POST /api/billing/checkout`。服务端检查同源、Clerk、环境密钥、商品启用、Price、真实金额、币种及购买意图。待支付订单保存快照。同账户、同一幂等键只对应一笔订单，Stripe 使用该订单 ID 派生的键。
- Generate Once 只接受已发布且开放单次售卖的模板。快照含模板 ID、版本、模型、生成模式和固定参数。本阶段权益绑定模板。选图可直接在本地进入支付，照片通过 15 分钟的账户草稿跨跳转恢复。独立的已上传素材仍使用原所有权检查。
- `/api/webhooks/stripe` 对原文调用官方异步验签。匹配环境、订单、Session、用户、产品、实际 line item、数量、金额、币种和 `payment_status` 后记录付款。验证支持先收到回调、后恢复 Session ID。过期回调只结束待支付订单。
- Credits 根据冻结数量写入 grant 和不可变流水。Generate Once 按订单主键创建一次权益。履约写入失败时记下事件错误并返回非 2xx，重投继续处理；已消费的 Credits 不因重复确认而补满。
- 结果页轮询自己的内部订单，区分确认中、付款后待履约、已履约、失败和过期。取消返回商品原入口。充值完成后从 `/api/me` 刷新余额。旧 Creem URL、密钥和验签入口退出运行路径，历史账单继续显示原供应商。

## C. 本轮文件清单

下表路径均相对 ReelBam 根目录，已有的 Phase 8.4 / 9.1 改动独立保留。

| 变更 | 文件与职责 |
| --- | --- |
| 新增 | `server/utils/zBilling/providers/stripe.ts` 负责环境、Price、Hosted Checkout、签名及 line items。`server/api/webhooks/stripe.post.ts` 负责签名 HTTP 边界。`server/services/billing/fulfillment.ts` 提取原有账本履约逻辑。 |
| 修改 | `server/utils/zBilling/application/create-checkout.ts` 编排两种购买。`server/services/billing-checkout.ts` 解析请求和幂等键。`server/services/billing/webhook.ts` 实现付款和权益恢复。 |
| 修改 | `server/api/billing/checkout.post.ts`、`credit-packs.get.ts`、`orders/[id].get.ts` 分别接入购买、公开可售状态和所有者查单。`server/services/billing/history.ts`、`server/utils/zBilling/domain/billing-history.ts`、`server/types/api.ts`、`server/utils/errors.ts` 维护账单和 HTTP 合同。 |
| 新增与修改 | 新增 `app/composables/useBillingCheckout.ts`。修改 `app/composables/useVideoPhoto.ts`、`app/utils/video-draft.ts`、`app/components/creation/TemplateGenerator.vue`、`app/components/generator/single-image/{SingleImageGenerator,GenerationActions}.vue`，接入单次购买和按账户恢复。 |
| 修改 | `app/components/billing/{ClerkCheckoutButton.client,Plans,PaymentStatus.client}.vue`、`app/pages/pricing.vue` 处理充值、取消、余额和订单结果。 |
| 新增与修改 | `packages/data/src/schema/{billing,billing-values}.ts`、`drizzle/0008_stripe_checkout.sql`、`drizzle/meta/{0008_snapshot,_journal}.json` 增量扩展数据。`scripts/generate-catalog.mjs`、`database/{catalog.sql,configure-products.sql.example}` 提供独立 Stripe Price 映射。 |
| 修改 | `package.json`、`pnpm-lock.yaml`、`nuxt.config.ts`、`.env.example`、`.dev.vars.example`、`wrangler{,.preview,.video-local}.jsonc` 负责 SDK、脚本及默认关闭的购买开关。 |
| 新增与修改 | `tests/stripe-payments.test.mjs`、`tests/auth-identity.mjs`、`tests/template-video.test.mjs`、`server/services/billing-checkout.test.ts` 验证 Stripe、HTTP、账户和客户端购买行为。`packages/data/test/{ledger.sqlite.test,ledger-integrity.sqlite.test,ledger-worker,video-engine.sqlite.test,pricing-migration.test,migration-shape.test}.ts` 延续历史回归。 |
| 移出运行目录 | 原 `server/services/billing/webhook.ts` 的历史模拟，原 `server/api/webhooks/creem.test.ts`、`server/utils/zBilling/{application/handle-webhook,domain/order,test/handle-webhook.test}.ts`，以及旧种子、映射样本归入 `tests/legacy-billing/`。 |
| 删除 | `server/api/webhooks/creem.post.ts`、`server/utils/zBilling/providers/creem.ts` 及被替换的 `server/utils/zBilling/test/{creem,create-checkout}.test.ts`。 |
| 文档 | 新增 `docs/STRIPE_LOCAL_TEST.md` 及本报告。更新 `AGENTS.md`、`README.md`、`docs/{API_REFERENCE,REELBAM_ARCHITECTURE,REELBAM_PROGRESS,LOCAL_REAL_VIDEO_GENERATION}.md`。 |

## D. 数据库

`0008` 扩展三个既有表的 provider 约束，保留 Creem 值、原主键及引用。`billing_orders` 增加可空的 `fulfilled_at`、`checkout_expires_at`。已有 `provider_checkout_id` 保存 Stripe Session ID，`provider_order_id` 保存 Payment Intent ID，两者各有 provider 作用域的唯一索引。订单付款看 `status` / `paid_at`，履约看 `fulfilled_at`。

`generation_entitlements.order_id` 是主键和订单外键，由订单关联所有者。表保存 `template_id`、`created_at` 和唯一且可空的 `consumed_generation_id`。空值表示可用。Phase 9.3 消费时需将首次消费和任务创建置于同一事务，并要求该字段为空。

已在空库、含历史 Creem 付款/退款/映射/事件的库及含历史任务/资产的库验证升级。双 Worker 本地 D1 已应用 `0008` 和目录种子。迁移及种子前后，3 条用户、1 项任务、1 个 Attempt、2 项资产、0 笔订单和 0 条权益流水的摘要一致。`PRAGMA foreign_key_check` 返回 0 条。

## E. 本地配置

本机使用 `http://localhost:3001`。Web `.dev.vars` 存放 Clerk 开发凭证、`STRIPE_MODE=test`、`STRIPE_SECRET_KEY`、`STRIPE_WEBHOOK_SECRET` 和两个购买开关。Price ID 写入 `.wrangler/stripe-prices.local.sql` 后应用到本地 D1。维护者在 2026-12-05 配置四个测试 Price，完成 CLI 转发和真实浏览器验收。[完整命令、测试页面及排障](../STRIPE_LOCAL_TEST.md)

## F. 测试

| 最终执行命令 | 通过 | 失败 |
| --- | ---: | ---: |
| `pnpm test:unit` | 150 | 0 |
| `pnpm test:video` | 37 | 0 |
| `pnpm test:template` | 99 | 0 |
| `pnpm test:data` | 167 | 0 |
| `REELBAM_BROWSER_SMOKE=0 pnpm test:video-engine` | 73 | 0 |
| `pnpm test:video-fixture` | 2 | 0 |
| `pnpm test:auth` | 1 | 0 |

按脚本累计 529 次通过、0 失败、0 跳过。部分账本及引擎用例在不同脚本中重复运行。`test:unit` 包含专门的 Stripe 离线用例，`test:auth` 使用有 Clerk 的真实 Worker 构建、临时 D1、签名会话及模拟的 Stripe HTTP 应答。该测试实际观察到 A 的余额从 7 增至 57，B 的余额为 0，B 查询 A 的订单返回 404，同一签名事件第二次投递后没有新增 Credits。

`pnpm lint`、`pnpm typecheck`、`pnpm typecheck:video`、`pnpm typecheck:video-bindings`、`pnpm db:check`、`pnpm video:local:init`、`pnpm db:preflight local` 均通过。已执行普通生产构建 `pnpm build`、`pnpm build:preview` 和 `pnpm build:local:auth`。两个 Preview Worker 已通过本地打包检查。

```sh
pnpm exec wrangler deploy --dry-run --config wrangler.preview.jsonc --outdir /tmp/rb92-preview-web
pnpm exec wrangler deploy --dry-run --config workers/video-worker/wrangler.jsonc --env preview --outdir /tmp/rb92-preview-video
```

本轮跳过 `test:creation-browser`、`test:video-browser`，浏览器启动、Stripe CLI listener、Stripe Test/Live Checkout、实际支付、真实 fal.ai 推理及远端部署次数均为 0。

## G. 待维护者验证

2026-12-05 需要同一 Stripe 测试账户的 Price、API 密钥、CLI 签名密钥和能完成开发登录的 Clerk A/B。核对浏览器支付与取消回跳、恢复图片、拒付、实际 Webhook 投递及重复确认后的余额，再核对单次权益和账户隔离。Phase 9.1 的真实双账户验收仍待维护者完成。超过 23 小时且缺少 Session 的不确定订单、历史 Creem 未决款项，以及退款争议，须在正式收款前明确对账和处理流程。

## H. 结论

`STRIPE_READY_FOR_MANUAL_TEST`。真实支付验收留待上述本地联调。单次权益的实际消费和任务创建属于 Phase 9.3。
