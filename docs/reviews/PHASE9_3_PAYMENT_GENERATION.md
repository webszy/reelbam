# Phase 9.3 · 支付权益与视频生成

2026-12-04，本机代码审查。结论为 **PAYMENT_GENERATION_INTEGRATION_READY_FOR_MANUAL_TEST**。Phase 8.4 曾验收原访客的圣诞视频。Phase 9.1 仍缺两个真实 Clerk 测试账户的验收，Phase 9.2 仍缺真实 Stripe Test Checkout 和 Webhook 转发验收。这些历史记录各自保留在原阶段报告中。

## A. 实现

- **Generate Once** 购买前按服务器目录冻结模板、版本、逻辑模型、ProviderModel 及其修订号、固定生成参数、商品、金额与币种。已上传的照片须属于当前账户并且可用，其 ID 写进订单快照。未上传照片使用原 IndexedDB 账户草稿。Web 从当前用户的订单找回权益，即使首次回跳地址已关闭。已付但未履约时显示确认中，继续查询同一订单。
- **Generate with Credits** 使用当前模板的零售报价和可花 grant，包括 Stripe 充值所得 Credits。用户确认生成后才写扣账。同一上传在两个标签页确认 Credits 生成时，模板和 Asset ID 导出同一业务键，后端以用户 ID 隔离该键。旧客户端省略资金来源仍按原测试额度合同处理。前端购买与生成分别需要明确意图。
- **共同预订及结算** `POST /api/video/generations` 检查会话、同源、输入所有权、测试权限、模型就绪、报价与预算。任务、授权及初始 Outbox 共用一个 D1 batch。部分唯一索引限制一个订单同时只能支持一个非失败任务。队列提交在批次提交后进行。Worker 的租约、提交前记录、按原 Request ID 查询、R2 转存、输出登记及作品读取均复用现有实现。
- **资金与成本** 单次任务记录原订单金额、币种和零 Credits 的结算操作。零额度操作供现有成功/失败结算核验，grant 数量及用户 Credits 流水均无变化。Credits 任务通过 `video_credit_operations.generation_id` 和 `entitlement_transactions.source_id` 追溯扣账。两者都另存供应商成本估算，实际账单按 Attempt 登记。

## B. 本轮文件清单

以下路径相对于仓库根目录。新增 4 个文件（含本报告），其余为在进入本轮时已有文件上的修改，删除 0 个。

| 文件 | 本轮职责或修改原因 |
| --- | --- |
| `packages/data/src/schema/video.ts` | 任务增加权益外键、部分唯一索引和零 Credits 约束。 |
| `packages/data/src/schema/billing-values.ts` | 扩展订单快照的路由版本及充值回跳类型。 |
| `drizzle/0009_generation_entitlement_booking.sql`（新增） | 在历史表上追加可空列、约束及索引。 |
| `drizzle/meta/0009_snapshot.json`（新增） | 记录新 Schema 和父快照。 |
| `drizzle/meta/_journal.json` | 登记 `0009`。 |
| `packages/data/src/video/durable.ts` | INSERT 内重验订单权益、范围和照片，登记输出的同一批次写消费标记。 |
| `packages/data/src/video/creations.ts` | 从任务归属投影可公开的资金来源。 |
| `shared/creation.ts` | 定义资金来源、订单恢复响应；失败提示使用实际资金来源。 |
| `server/services/billing/template-purchase.ts`（新增） | 按账户、模板及可选订单读取待付款、已付款、任务及有效图片，并找回模板充值。 |
| `server/services/billing-checkout.ts` | 解析可选的已上传图片和充值返回模板。 |
| `server/utils/zBilling/application/create-checkout.ts` | 验资源归属、冻结范围，创建订单时原子复用已有待处理购买。 |
| `server/api/billing/orders/[id].get.ts` | 所有者查询返回模板及单次任务使用状态。 |
| `server/types/api.ts` | 扩展仅供所有者读取的订单 DTO。 |
| `server/api/video/access.get.ts` | 分开计算可花额度、历史测试额度和生成条件，在推理关闭时仍返回本人的支付恢复信息。 |
| `server/api/video/generations/index.post.ts` | 校验两种资金来源的请求形状并保留旧格式。 |
| `server/services/video/submit-template.ts` | 解析授权来源、检查实际生成门禁、映射权益错误。 |
| `server/services/video/create-generation.ts` | 扩展业务哈希、Credits 来源选择与原子预订。 |
| `app/composables/useTemplateVideo.ts` | 保存请求来源，重新校验报价，恢复和轮询只查状态，账户切换丢弃旧结果。 |
| `app/composables/useVideoPhoto.ts` | 恢复服务端购买图片；本地支付草稿在有效期内可跨多次刷新。 |
| `app/composables/useBillingCheckout.ts` | 按购买上下文保存键，支持恢复原订单和同源返回地址。 |
| `app/components/creation/TemplateGenerator.vue` | 将主按钮接到购买或确认权益，次按钮接到 Credits 生成或充值，提供订单、原图和任务恢复入口。 |
| `app/components/generator/single-image/GenerationActions.vue` | 展示单次权益状态、真实报价和两种按钮各自的可用性。 |
| `app/components/generator/single-image/SingleImageGenerator.vue` | 传递报价与资格，复用原上传、状态、结果及下载区。 |
| `app/components/billing/ClerkCheckoutButton.client.vue` | 充值购买携带已发布的来源模板。 |
| `app/components/billing/PaymentStatus.client.vue` | 展示消费或预留状态，回原订单模板，支持确认超时后继续查单。 |
| `app/pages/pricing.vue` | 订单确认页面暂时收起新的套餐购买入口。 |
| `packages/data/test/fal-generation.sqlite.test.ts` | 增加同一权益并发预订、失败释放、重新确认、成功与队列重放用例。 |
| `packages/data/test/migration-shape.test.ts` | 覆盖新增 journal 项和旧任务升级后的空外键。 |
| `tests/stripe-payments.test.mjs` | 新增两个支付来源到显式预订的 fixture、隔离、范围、关停和退款后回放断言；固定 0008 升级用例的范围。 |
| `tests/template-video.test.mjs` | 增加零余额持有单次权益、恢复图片并等待明确确认的用例。 |
| `tests/creation-browser.mjs` | 原浏览器 fixture 跟随当前 Credits 操作按钮与提示。 |
| `workers/video-worker/test/engine-roundtrip.test.mjs` | 更新访问合同比对，保留双 Worker 的 HTTP fixture。 |
| `docs/API_REFERENCE.md` | 更新 Checkout、资格与创建 API、幂等和报价说明。 |
| `docs/REELBAM_ARCHITECTURE.md` | 更新授权、任务、输出与支付职责。 |
| `docs/VIDEO_ENGINE_V01.md` | 说明 Worker 状态与两类权益结算的关系。 |
| `docs/VIDEO_TEMPLATE_GUIDE.md` | 记录付费模板版本变更及照片确认要求。 |
| `docs/STRIPE_LOCAL_TEST.md` | 补齐 12 月 5 日配置、迁移、支付、生成和恢复场景。 |
| `docs/REELBAM_PROGRESS.md` | 登记静态结果与前置阶段待验项。 |
| `docs/reviews/PHASE9_3_PAYMENT_GENERATION.md`（新增） | 保存本轮审查、文件清单与验收边界。 |

## C. 状态与结算依据

| 对象 | 持久状态及转换 |
| --- | --- |
| Payment | 新订单 `pending`。明确的创建拒绝写 `failed`，已签名的过期通知把待付款写为 `expired`。经过付款、金额、币种和 line item 核对，`pending / failed / expired → paid`。已记为 `refunded / partially_refunded` 的订单重放成功通知时跳过发放。 |
| Fulfillment | Stripe 订单以 `fulfilled_at` 为空表示待履约，已验签记录 `paid_at` 后发放模板权益或 grant 与流水，再写 `fulfilled_at`。部分写入可通过事件重投继续。旧 Creem 订单的查询沿用 `legacy`。 |
| Generate Once | 已发放且无非失败任务、无 `consumed_generation_id` 为 `available`。预订后由非失败任务持有 `reserved`。任务 `submission_unknown / needs_review` 表示持有期间的恢复或复核，存储重试仍持有。成功登记后 `consumed`。明确 `failed` 后退出部分唯一索引，原订单仍为已付可用时可经用户确认重新预订。旧失败任务保留订单引用。 |
| Generation | 正常 `queued → submitting → processing → storing → succeeded`。提交不明进入 `submission_unknown`，依据证据恢复 `processing` 或进入 `needs_review`。明确无受理的重试由既有状态机决定；有 Request ID 的任务继续原请求。确知失败与证据驱动的人工终结进入 `failed`。 |
| Credits | 创建批次写 `consume/completed`、按 grant 的负流水及剩余数。成功沿用该笔扣账。终态失败通过原 Ledger 规则写唯一 `return/completed`，分别记录可花、已过期、追回或放弃数量。执行不明与暂存失败期间保留原扣账。 |

## D. 静态 Code Review

| Severity | 文件与函数 | 触发、问题及影响 | 处理 |
| --- | --- | --- | --- |
| P0 风险 | `packages/data/src/video/durable.ts` · `generationInsert/entitlementAllows` | 接通原来只发放的权益时，仅在请求开始读一次会使并发请求同时取得相同授权。 | 将当前所有者、支付、履约、原范围、图片与预算写进任务 INSERT 条件，失败触发既有 CHECK 并回滚批次。部分唯一索引拦截不同键争用。 |
| P1 | `server/services/video/create-generation.ts` · `createGeneration`；`server/api/video/access.get.ts` | 原模板只挑 `video-test:` 促销。用户充值后无法用真实余额生成；零余额也会遮住已付权益。 | 显式 Credits 请求使用可花 grant；单次预订跳过余额，仍检查权限、成本和并发。旧格式保留原资金合同。 |
| P1 | `server/utils/zBilling/application/create-checkout.ts` · `initiateCheckout`；`server/services/billing/template-purchase.ts` | 关闭标签、同时支付或回调延迟时，原本只能用标签页的键找单，可能重复创建订单，已上传图片未绑定订单。 | 按账户查原订单；在插入同一语句中复用已占用的订单主键。已上传 Asset ID 经所有权验证后写入冻结快照；允许失效原图或明确失败后的替换。 |
| P1 | `packages/data/src/video/durable.ts` · `insertOutputAndSucceed`；`packages/data/src/credits/return.ts` · `returnCreditsForFailedGeneration` | 仅发放、无任务占用与终态结算时，成功可被再次使用，失败或转存中断又可能丢失权益。 | 输出登记、任务成功及原权益消费同批次。明确失败释放占用；未知提交和 R2 恢复继续锁定原任务。失败沿用有证据的零金额或 Credits 结算。 |
| P1 | `app/components/creation/TemplateGenerator.vue` · `generateOnce/generate/buyCredits`；`app/composables/useTemplateVideo.ts` · `start/quote` | 原主按钮只开 Checkout，已付款要再次付款；次按钮无法消费充值。多标签或恢复时选择了不同来源可能重复提交。 | 入口根据所有者报价和订单状态执行。支付返回、刷新、登录及轮询只读；确认时复核报价、来源及订单，同一 Credits 上传意图共享键。 |
| P2 | `app/composables/useVideoPhoto.ts` · `restore`；`shared/creation.ts` · `returnMessage` | 恢复一次后刷新会丢失未上传照片，单次失败容易被显示为返还零 Credits。 | 支付草稿保留至 TTL 或清理；失败提示按实际权益显示。 |

七项检查范围如下。

| 分类 | 静态核对结果 |
| --- | --- |
| Authentication | Clerk session 映射内部用户 ID；订单、占用、素材和作品按该用户读取。请求模式排除客户端传入用户与价格。显式商业来源要求登录，旧访客仅能使用原本机测试通道。 |
| Payment | Webhook 走原文验签和实际 Stripe line item 核对。单次 grant 以订单为主键，充值 grant 与原始流水具有确定身份。回跳参数只定位订单，无权确认付款。 |
| Entitlement | 限制一个非失败任务；订单的可用性在 INSERT 内再次判断。零额度操作不会修改 grant。Credits 扣减校验同一 grant 的原余额，冲突回滚。 |
| Generation | 两端真实开关、测试账户、模型及预算在各自关键位置生效；Worker 记录提交意图后才发请求，未知状态进入恢复。Webhook 没有调用 Worker 或 fal。 |
| Data consistency | 预订、授权和 Outbox 同批次，发送在提交后。原有租约、版本和证据约束终态。资产登记失败不会造成提前消费。 |
| Frontend | 初始化、查单、恢复、页面可见性变化均读取服务器；按账户隔离恢复键并废弃旧响应。已上传图片可从原订单找回，超期临时图需重选。 |
| Regression | Christmas Snow Effect、Clerk、Stripe、fal Adapter、Base64/签名输入及私有 HEAD/Range 下载的既有调用链仍在使用。My Creations 经任务与所属输出查询，增加来源字段。 |

静态审查未发现阻碍维护者开始手测的已知 P0/P1。D1 在真实并发、跨 Worker 失败与重放时的行为，实际 Clerk Session、浏览器回跳和 Stripe 到账时序均待实测。上线前还需确定退款和争议发生在未用、在途或已消费权益时的运营处置，以及更换模型版本后的历史权益处理。当前已记录退款的订单不能新预订，未知账单保留供应商成本敞口。

## E. 数据库

`0009_generation_entitlement_booking.sql` 对 `video_generations` 执行一次 `ALTER TABLE ... ADD` 和一次 `CREATE UNIQUE INDEX`。新列引用 `generation_entitlements.order_id`，历史任务自然为 `NULL`。列约束要求单次权益任务的 `quoted_credits = 0`。`video_generations_active_entitlement_unique` 对 `entitlement_order_id IS NOT NULL AND status != 'failed'` 生效，覆盖待复核、存储中和成功态。已有 `(user_id,idempotency_key)`、每任务每种 Credits 操作唯一键、订单及权益消费唯一键继续生效。迁移文件已生成并审阅，本轮没有数据库执行证据。

2026-12-05 本地执行 `pnpm video:local:init`，随后 `pnpm db:preflight local`。两条命令的目标状态目录均为 `.wrangler/state/video-local`。

## F. 手动验收

操作指南覆盖 A 单次付款到下载、B 充值与 Credits 到下载、C 取消及延迟或重复支付事件、D 并发及 Provider/存储恢复。每项均需记录订单、权益、任务、Attempt、流水及输出的关联，并用账户 B 核对隔离。配置文件、开关、启动命令、本机入口与预期见[Phase 9.3 支付到生成](../STRIPE_LOCAL_TEST.md#phase-93-支付到生成)。

## G. 验证状态

| 项目 | 状态 |
| --- | --- |
| Static Code Review | COMPLETED |
| Unit Tests | NOT RUN |
| Integration Tests | NOT RUN |
| Browser Tests | NOT RUN |
| Build | NOT RUN |
| Database Migration | NOT RUN |
| Stripe Live/Test Checkout | NOT RUN |
| Real Video Generation | NOT RUN |

静态工具检查使用 Web 应用、Nuxt 服务端、视频代码及视频测试的四个 TypeScript 配置，均为 `--noEmit`。对本轮涉及的代码执行 ESLint，并检查 Git diff、迁移父子快照和约束定义。只读核对两份本地 `.dev.vars` 的 `ENABLE_REAL_VIDEO_GENERATION=false`。

## H. 结论

**PAYMENT_GENERATION_INTEGRATION_READY_FOR_MANUAL_TEST**
