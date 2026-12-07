# ReelBam HTTP API

Clerk 中间件验证 session token，服务端按 `users.clerk_user_id` 唯一索引解析为 ReelBam 用户 ID。Checkout、视频创建、上传和删除执行同源检查。登录构建中，即使浏览器带有本地视频访客 Cookie，受保护的 API 也要求 Clerk 会话。未登录返回 401，已登录读取其他用户的订单、任务或媒体返回 404。[路由源码](../server/api) · [公开作品 DTO](../shared/creation.ts)

本地双 Worker 的免登录模式用浏览器专属 HttpOnly Cookie 确定视频所有者。有效报价为 0 Credits；上传、创建、查询、播放和下载沿用相同接口。供应商预算与请求幂等检查照常执行。详见[本机配置](LOCAL_REAL_VIDEO_GENERATION.md)。

## 用户、款项与目录

新 Checkout 仅接受购买意图。前端发送商品键或模板 slug，服务端从共享目录选择当前税前 USD 金额，并核对本环境 D1 映射和 Stripe Price。幂等重试和 Webhook 使用订单已冻结的金额及 Price ID。[本地价格开关与映射](STRIPE_LOCAL_TEST.md)

| 方法与路径 | 访问及合同 |
| --- | --- |
| `GET /api/me` | 登录，按需同步本地用户。返回 `{success,data}`，含本地 ID、公开账户资料及有效 Credits。 |
| `GET /api/cards` | 公开，返回 `{cards}` 精选展示卡。保留原有目录合同。 |
| `GET /api/billing/credit-packs` | 公开，返回 `{purchasable:[Credits 商品键],templates:[可购买的模板 slug]}`。支付关闭时为空数组。 |
| `POST /api/billing/checkout` | 登录且支付开启。充值传 `{productKey}` 或 `{priceCode}`，同时提供时须匹配。充值从模板返回时可传 `{productKey,returnTemplateSlug}`，slug 须已发布。单次购买传 `{templateSlug,imageAssetId?}`，给出图片时验证当前账户拥有有效上传。额外字段返回 400，`Idempotency-Key` 为 1–128 个可见 ASCII 字符。返回 `{success:true,data:{orderId,checkoutUrl}}`。订单、商品/价格映射、同键重放和服务端支付开关在创建服务校验。 |
| `GET /api/billing/orders/{id}` | 登录，返回自己的 `orderId`、`status`、`fulfillment`、`productType` 和 `templateSlug`。单次订单提供 `generationState`。已履约的单次订单还提供 `generation.{quantity,durationSeconds,taskId,compatible}`。已履约充值核对该订单的 grant 和原始 grant 流水后返回 `credits.{purchased,available}`，分别为实际入账数量和查询时的可花余额。缺少核对证据时省略相应摘要。格式错误、非所有者或不存在均为 404 `ORDER_NOT_FOUND`。 |
| `GET /api/billing/summary` | 登录，按所有者读取下次积分到期与最近有效的已付充值包。 |
| `GET /api/billing/history` | 登录，无参数取最近付款和积分活动各最多 5 条。`kind=payments` 或 `credit-activity` 搭配 `page` 阅读单类分页，每页 20。无效查询为 400 `INVALID_HISTORY_QUERY`。 |
| `POST /api/webhooks/stripe` | 原始 body 和 `Stripe-Signature` 验签。处理 `checkout.session.completed`、`checkout.session.expired`、`checkout.session.async_payment_succeeded` 和 `checkout.session.async_payment_failed`。单次生成还处理 `charge.refunded`、`refund.created` 和 `refund.updated`，按 Stripe 已成功退款的累计金额撤销权益。确认已付款后按订单快照发放权益。成功返回 `{received:true}`。无效签名或环境不匹配 400，配置缺失 503，订单核对或履约失败 409。 |

账单接口沿用各自的业务错误码和响应合同。用户/订单/账单响应带 `no-store`。Stripe 回调只按本地订单快照发放和核对，订单详情与账单均限制所有者。[账单 DTO](../server/types/api.ts) · [HTTP 错误映射](../server/utils/errors.ts) · [账单服务](../server/services/billing)

## 生成、作品与素材

Web 从内部就绪响应 `x-reelbam-input-max-bytes` 获得当前传输上限。重用已有图片创建新任务时，超过该上限也返回 413。任务 API 使用 Asset ID，浏览器用同一套接口访问两种传输模式。[本地真实生成](LOCAL_REAL_VIDEO_GENERATION.md)

| 方法与路径 | 访问及合同 |
| --- | --- |
| `GET /api/video/access?template={slug}` | 访客可读，返回 `tester, uploadAllowed, enabled, creditCost, quoteTag, testCredits, reason`。访客和未授权用户获得关闭状态。本地开发环境使用 loopback APP_URL、Stripe 测试模式且真实生成关闭时，已登录用户会收到 `checkoutOnly: true`，可以购买一次权益。付款完成后保留一次可用次数，生成仍关闭。已登录用户可得到本模板自己的 `purchase` 和待确认充值 `topUp`，可选 `order` 和 `image` 只在同级候选内优先选择订单和已上传素材。弹框精确查单使用 `GET /api/billing/orders/{id}`。`availableCredits` 为测试账户的可花余额，`testCredits` 为旧测试促销额度。模型就绪与预算检查优先于余额，因此单次权益可在余额不足时确认。报价按请求使用 `private, no-store`。 |
| `POST /api/video/assets?template={slug}` | 登录且有测试上传权限。原始图片字节，`Content-Type` 与实际内容一致。当前支持静态 JPEG、PNG、WebP，平台上限 10 MiB，本地 Base64 传输默认最多 5 MiB，可调低。字节和尺寸取当前有效限制的交集。成功 `{assetId}`。过大 413，媒体格式错误 415，尺寸不符 422，存储异常 503。 |
| `GET /api/video/assets/{id}`、`HEAD` | 登录。本人的有效输入图可预览。成功任务的本人成片提供私有 MP4。`?download=1` 返回附件文件名。跨账户、不存在或完整性不符返回 404。存储故障可返回 503。 |
| `DELETE /api/video/assets/{id}` | 登录，同源，仅可撤销自己的空闲输入。204 成功，404 未找到，409 仍被任务使用，503 暂时无法清理。 |
| `POST /api/video/generations` | 登录，同源。JSON 含 `templateSlug`、`imageAssetId`。商业请求显式传 `fundingSource: 'credits'` 或 `fundingSource: 'generate_once'` 加 `entitlementId`（原订单 ID）。旧格式保留原测试赠额和访客合同。其他字段返回 400。`Idempotency-Key` 为 8–128 位字母、数字、下划线或连字符。新预订须带 `If-Match` 原样传回报价。成功均返回 `{id}`，新任务 202，原任务 200。 |
| `GET /api/video/generations/lookup` | 登录，使用相同 `Idempotency-Key` 请求头，只读查询已接受的本账户模板任务。返回 `{id}` 或 `{id:null}`。 |
| `GET /api/video/generations/{id}` | 登录，返回本账户的公开 `Creation`。含模板、公开状态、实际扣除/已返还额度、媒体可用后的同源 URL 及已知规格。不存在或跨账户 404，暂时不可读 503。 |
| `GET /api/video/generations` | 登录，返回 `{items: Creation[], next: string 或 null, hasHistory: boolean}`。`hasHistory` 表示当前所有者有生成任务。`filter` 支持 `all`、`completed`、`in-progress`（页面显示 Processing）、`failed`。D1 先筛选，再按创建时间和 ID 倒序，每页最多 20 项。将 `next` 原样传到 `before`。同一接口支持 `ids=id1,id2` 批量刷新，最多 20 个，仅限 `all` 且省略 `before`，只返回本人的匹配项。参数格式错误返回 400。 |
| `GET /api/video/input/{img_id}`、`HEAD` | Video Worker 供上游读取的短期签名入口。参数 `task,exp,sig` 必须匹配 HTTPS origin、图片、任务、HMAC、所有权、允许状态及有效期。成功返回私有图片。无效签名、过期或目标不符 404。该完整 URL 只传给授权上游。 |

正式模板使用 `templateSlug=christmas-snow-effect` 请求报价、上传一张图片并创建任务。公开页面、`/api/cards` 和 `/sitemap.xml` 可在生成关闭时访问。

### 模板单次生成权益

模板访问接口在已验证的账户和受支持模板下显式返回 `purchase: null` 或订单摘要。摘要的 `paymentStatus` 取自订单，`state` 包括 pending、confirming、available、reserved、consumed（精确查单）和 unavailable。`taskId` 与 `taskStatus` 指向关联任务。`availableCount` 为该账户和模板下已发放、授权范围匹配、未占用且未消费的总次数。普通读取优先返回在途任务，其次是可用权益、待履约及待确认订单。缺少 slug 的历史单次订单按冻结的模板 ID 归属。待付款的单次和模板充值订单仅在服务端确认原 Stripe Session 开放、未付、有效且链接匹配后提供 `resumeKey`。确认 Session 已完成或过期时更新本地 Checkout 状态，付款及发放证据仍由 Webhook 写入。

### 历史作品投影

列表和详情返回 `id`、`templateId`、`templateSlug`、`title`、`createdAt`、`completedAt`、`inputAssetId`、`fundingSource`、`status`、`errorCategory`、`message`、`chargedCredits`、`restoredCredits`、`videoUrl`、`durationSeconds`、`width`、`height`、`fileSizeBytes`。时间采用 ISO 8601。历史模板字段来自预订时的快照列，旧记录可缺少模板 ID 或 slug。缺失的媒体规格返回 `null`。`completedAt` 取成功任务的终态时间。`fundingSource` 为 `generate_once` 或 `credits`。权益返还提示取本任务已完成的结算记录。

Processing 筛选包含排队、提交、执行、转存。All 还包括提交待确认、人工复核和成片不可用的记录。列表以已登记的 R2 输出和 `output_unavailable` 为依据。详情及媒体读取实时检查 R2，观察到对象缺失或恢复后更新该资产的可用性标记。若 R2 在列表读取后失效，下一次媒体访问可先于列表发现故障。客户端仅用 `videoUrl` 播放，加 `?download=1` 下载。[作品合同](../shared/creation.ts) · [作品查询](../packages/data/src/video/creations.ts)

### 确认一次生成

1. 客户端展示 `access.creditCost`。保留该账户、模板、图片的原请求键，发送所见 `quoteTag`。后端先查 `(user_id, idempotency_key)`，已受理的相同模板、图片和资金来源返回原任务，单次来源还比较原权益 ID。旧报价、关停模型及已过期素材均不改变已受理的任务。不同业务输入返回 409。
2. 新任务缺 `If-Match` 返回 **428**，过期或无效值返回 **412**。标记绑定模板 ID、零售价修订号和实际 Credits 金额。后端再次核对解析结果，按来源扣账。单次订单的 Credits 扣账数量为零，任务记录原订单金额及币种。403 表示生成权限/就绪条件不足，409 可表示素材、预算、并发或余额问题，422 表示执行参数不可用。
3. 遇到 412/428 时刷新展示报价，保留图片、已经上传的 ID 和原请求键，等待再次点击。网络中断时先按原键 `lookup`。任务详情、恢复和轮询均无需再次提交。视频接口沿用 HTTP 状态和 `statusMessage`，尺寸校验另有 `data.category`。[创建入口](../server/api/video/generations/index.post.ts) · [预订服务](../server/services/video/create-generation.ts)

### 私有播放与下载

成片在 D1 中必须归属于当前用户的成功任务，R2 HEAD 的类型、长度和 SHA-256 需吻合。GET 支持单段、开放结束及后缀 Range，返回 206 与 `Content-Range`，不可满足的范围返回 416。条件 GET 可返回 304。`If-Range` 不匹配时返回完整对象。HEAD 保留完整长度且无响应体。内容和错误响应按各路由使用 `private, no-store` 或 `no-store`。浏览器只持有同源媒体地址。Nitro 入口为媒体保留 HEAD 协议，并在上传体进入缓冲前计数。[媒体读取](../packages/data/src/video/creations.ts) · [Worker HTTP 入口](../server/runtime/cloudflare-entry.mjs)
