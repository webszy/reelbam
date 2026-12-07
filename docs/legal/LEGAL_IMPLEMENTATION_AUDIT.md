# Implementation audit · 2026-12-07

基线为 `main@ef750a7` 的本地代码、根配置、README、当前架构/API、Phase 9.1–9.4、单次权益恢复记录、商品目录及测试。仓库没有独立且已批准的退款条款或运营主体档案。历史阶段记录描述当时版本，以下按当前入口判定。Verified 表示源码或指定公开资料支持，不能证明生产已启用。Product Requirement 表示已明确的产品原则。Pending Decision 表示负责人需要确定做法。Not Implemented 表示已检查的产品路径尚无此能力。

## 账号与数据

| 状态 | 核查项及协议依据 | 证据（仓库相对路径） |
| --- | --- | --- |
| Verified | Clerk 验证 session token，按需同步内部 ID、Clerk ID、可选邮箱/验证状态、姓名/显示名、用户名、头像 URL 及创建、变更、活跃/登录时间。认证凭据由 Clerk 接收。支持其邮箱/OAuth 组件，已有 Google 回跳恢复；目标实例开通的所有因子待核。 | `server/services/users.ts`, `server/services/user-profile.ts`, `packages/data/src/schema/billing.ts`, `app/components/auth/ClerkLoginPanel.client.vue` |
| Not Implemented | UserButton 能管理 Clerk 资料；未验证目标实例是否开通身份删除。无 ReelBam 账号注销接口、Clerk 删除 webhook 或按用户级联清理 D1/R2 的流程。作品、订单、grant 与内部 ID 关联，删除身份可能影响访问，无法据此承诺擦除、退钱或没收余额。 | `server/api/`, `app/components/auth/ClerkActions.client.vue`, `README.md` |
| Verified | 选图可本地预览。登录或购买回跳时 IndexedDB 可持有文件，sessionStorage 含恢复信息。15 分钟为草稿可复用窗口，过期扫描依赖后续访问。业务请求键按账户/模板隔离。 | `app/utils/video-draft.ts`, `app/composables/useVideoPhoto.ts`, `app/composables/useTemplateVideo.ts` |
| Verified | Web 入口限制请求体，校验实际格式、尺寸及所有者。原图字节写私有 R2，D1 持有资产 ID、所有者、对象键、大小、格式、尺寸、摘要、时间与状态。队列携带任务/尝试/事件指针；未发现把原图字节、Base64 或完整供应商请求体写入 D1、队列或应用日志的路径。 | `server/runtime/cloudflare-entry.mjs`, `server/api/video/assets/index.post.ts`, `packages/data/src/video/{images,protocol}.ts`, `workers/video-worker/src/queue.ts` |
| Verified | 上传预留 15 分钟，发布的原图通常从上传起 24 小时到期；到期不可用于新任务。定时任务分批清理无活跃引用的原图，失败延后重试。非终态任务（含 `needs_review`）继续占用。空闲原图可由所有者 DELETE。成功清理可保留 D1 行与引用。 | `packages/data/src/video/{images,maintenance}.ts`, `server/api/video/assets/[id].ts`, `workers/video-worker/wrangler.jsonc` |
| Product Requirement | Only Store the Results。原图只服务于所请求生成和必要恢复，不建素材库，不作作品封面。现有固定窗口可能超过实际所需，复核无硬上限。决定清理策略后另行整改。 | 任务 §5、`packages/data/src/video/images.ts`, `app/components/creation/Entry.vue` |
| Verified | 新结果在 R2 中以 private 键写入，API 先核对所有者、成功任务、资产及对象完整性。作品库支持状态、模板、时间、播放与下载。卡片用公开模板封面，详情可播放视频本身。临时转存对象在终态后达到清理条件时扫描，已登记成片保留，复核时保留作为证据的对象。 | `packages/data/src/video/{creations,output,cleanup}.ts`, `workers/video-worker/src/remote-output.ts`, `app/pages/my-creations.vue`, `app/components/creation/Entry.vue` |
| Not Implemented | 未找到个人成片自动到期、用户删除成片、独立生成缩略图的写入流程。输入 DELETE 不适用于成片。公开海报随模板资产管理。 | `packages/data/src/schema/video.ts`, `server/api/video/assets/[id].ts`, `shared/templates.ts` |
| Verified | 两个 Worker 的配置启用日志、禁用 invocation logs 与 traces；应用错误/性能日志可含任务、attempt、provider request/event ID、时间、量值、错误类别。恢复数据可含受限访问的上游结果引用。未发现可据以承诺固定日志、备份或数据库历史保留天数的配置。 | `wrangler.jsonc`, `wrangler.preview.jsonc`, `workers/video-worker/wrangler.jsonc`, `packages/video-core/src/providers/fal.ts`, `packages/data/src/video/{engine,cleanup}.ts`, `server/services/billing/webhook.ts` |
| Verified | GA4 在客户端直接加载，路径、标题及去除查询/hash 的引荐地址用于 page view；创作事件可含 task ID、模板、错误、主机、test 标记。Signals/广告个性化关闭。未发现本站同意/拒绝、撤回、按地区延迟加载的实现。OAuth 提供方和 Stripe Checkout 也各自处理浏览器数据。 | `app/plugins/analytics.client.ts`, `app/utils/creation-analytics.ts`, `app/components/creation/Entry.vue` |

## AI、恢复及权利

| 状态 | 核查项及协议依据 | 证据 |
| --- | --- | --- |
| Verified | 两个可执行单图模板绑定同一 fal Kling 2.5 Turbo Standard；其中 Cinematic Portrait 为 Preview。生产路径给供应商两小时、按任务/图片/所有者/状态限制的签名 URL；仅获准本地模式将原图临时编码到请求内存。 | `server/templates/private.ts`, `packages/video-core/src/fal-catalog.ts`, `workers/video-worker/src/input-media.ts` |
| Verified | 提交发送 `X-Fal-Store-IO: 0`、86400 秒输出生命周期偏好。未见提交指定 CDN `initial_acl`、逐任务上游删除回执或 ZDR 合同。私有 R2 输出与上游 CDN 独立。 | `packages/video-core/src/providers/fal.ts`, `workers/video-worker/src/remote-output.ts`、[供应商资料](LEGAL_RESEARCH.md) |
| Verified | 先记录提交意图。已受理使用原 Request ID 查询。已明确的可重试拒绝有受限重试，未知受理、取回超时或存储失败可复核；DLQ 本身不代表失败。成功需要校验 MP4、存入私有 R2 并在 D1 登记；已完成但后来丢失媒体可标不可用。 | `packages/data/src/video/{engine,review,durable,output}.ts`, `packages/video-core/src/state-machine.ts`, `workers/video-worker/src/{generation-runner,queue,remote-output}.ts` |
| Verified | 代码没有本站训练管道或人脸身份匹配。当前精确端点官方许可标记为商业、企业状态 ready。fal API 条款限制利用客户内容训练，并有排除端点/另行通知例外。此结论有端点和合同范围，不能泛化到全部供应商。 | `server/templates/private.ts`、[精确查询、API §2.4 和 AUP](LEGAL_RESEARCH.md) |
| Pending Decision | 核目标账号协议、例外通知、部署者日志和可识别人物用途，审批模板资产、肖像、商业声明。成年使用门槛与成年人上传儿童肖像分别决策。未验证后者全面允许或禁止。 | [决策清单](LEGAL_PENDING_DECISIONS.md) |

## 购买与补偿

| 状态 | 核查项及协议依据 | 证据 |
| --- | --- | --- |
| Verified | Hosted Checkout `mode=payment`，校验 `one_time` Price；新订单启用 Managed Payments。金额、币种、税和权益按订单核对。历史订单保留原渠道/快照。生产示例默认关闭支付，生成限获准账户。订阅表不能证明有在售订阅。 | `server/utils/zBilling/providers/stripe.ts`, `server/services/billing-checkout.ts`, `server/services/billing/webhook.ts`, `wrangler.jsonc` |
| Verified | Generate Once 按账号、订单、指定模板及冻结配置发放一次。主动确认后预订并互斥占用，交付登记时确认消费，确定失败释放；退款的单次权益不再可用。无权益到期字段/定时失效；Checkout 会话和图片有自己的过期时间。 | `packages/data/src/schema/billing.ts`, `packages/data/src/video/{admission,engine}.ts`, `server/services/billing/template-purchase.ts` |
| Verified | 三种在售积分包均为付款确认后 365 天。批次各自过期，优先花最早到期的可花积分。报价由服务端冻结。明确失败按原批次返还，过期、退款或撤销可能减少可花量。无账户间转让、提现入口。季节性折扣和测试 promotion grant 存在，无普遍注册赠送。 | `shared/billing-catalog.ts`, `server/services/billing/fulfillment.ts`, `packages/data/src/credits/{spendable,consume,return}.ts`, `app/components/billing/Faq.vue` |
| Verified | 重放相同支付事件/原始生成键不会重复发放/扣费。支付确认与权益发放可分开，失败事件可重试，回跳只查原订单。查询留存订单 ID 便于人工处理。 | `server/api/webhooks/stripe.post.ts`, `server/services/billing/{webhook,fulfillment}.ts`, `server/services/video/create-generation.ts`, `tests/stripe-payments.test.mjs` |
| Verified | 首次已成功的 Stripe 单次退款（含部分）按不可拆权益核销，记录累计退款、原单和已消费异常，保护晚到回调及在途成功。历史账本有按退款比例回收原 grant、记录 shortfall 的设计。 | `server/services/billing/webhook.ts`, `server/utils/zBilling/domain/refund.ts`, `packages/data/src/credits/`, `tests/legacy-billing/` |
| Not Implemented | Stripe `applyGenerationRefund` 对 Credits Pack 直接返回；不会触发历史账本的退款回收。未见主动发起现金退款接口或 Stripe dispute 生命周期处理。支付渠道可独立退款；上线需人工或工程对账方案。 | `server/services/billing/webhook.ts`, `server/utils/zBilling/providers/stripe.ts`, `server/api/billing/` |
| Pending Decision | 未找到已批准的自愿退款期限、未用/部分使用/到期包规则、免费重做或缺陷赔付标准。7 天仅在内部作为建议。法定权利及 MoR 买家规则优先。 | `app/pages/refund-policy.vue` 原占位、`docs/reviews/PHASE9_2_STRIPE.md`、[决策清单](LEGAL_PENDING_DECISIONS.md) |

## 发布差距

| 优先级 | 差距和验收证据 |
| --- | --- |
| P0 | 核实运营主体、地址、市场、可收件客服/隐私/侵权渠道、法律及争议安排。明确退款审批权、Stripe/Link 退款及争议对账，覆盖未使用、已使用、部分和历史订单。制定真实可执行的账号/作品删除与余额处置流程。 |
| P0 | 决定成年资格、儿童肖像、投诉与安全处置。核实 fal 终端用户接受、真实人像适用范围、账户数据合同、商用权限；解决目标市场 GA4 同意/反对、法定撤回、即时履行告知及必要确认。实际公开原图前验证 R2 公网配置、处理者 ACL、复核保留上限和清理责任。 |
| P1 | 核定成片、台账、业务日志、恢复证据和备份留存口径；追踪超期输入与上游文件清理。建立已购模板变更/下架、媒体后续失效、超期工单的补救流程。复核 GA4 task ID 的必要性和控制台保留设置。 |
| P2 | 有需求时再实现自助删除与作品专属缩略图；保留按版本审计的模板授权及政策变更记录。日后接入新模型或供应商重新审查。 |

针对 `https://reelbam.app`、`https://reelbam.app/privacy`、`https://reelbam.app/terms` 和 `https://reelbam.app/refund-policy` 的只读请求均在 TLS 握手阶段结束。本次无法据此判断线上政策状态。仓库中的三个原页面均为未发布占位。此次实现只在本地开发模式渲染正文，未设置生效日期。
