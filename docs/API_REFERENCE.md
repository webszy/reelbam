# ReelBam HTTP API

适用 Phase 8.2 工作树。以下为 `server/api` 的全部业务入口。Clerk session token 在服务端映射为 ReelBam 本地用户 ID。视频创建、上传和删除执行同源检查。客户端提供的账户、价格、供应商和私有执行参数均不是授权来源。[路由源码](../server/api) · [公开作品 DTO](../shared/creation.ts)

## 用户、款项与目录

| 方法与路径 | 访问及合同 |
| --- | --- |
| `GET /api/me` | 登录，按需同步本地用户。返回 `{success,data}`，含本地 ID、公开账户资料及有效 Credits。 |
| `GET /api/cards` | 公开，返回 `{cards}` 精选展示卡。保留原有目录合同。 |
| `GET /api/billing/credit-packs` | 公开，返回 `{purchasable:[商品键]}`。支付关闭时为空数组。 |
| `POST /api/billing/checkout` | 登录且支付开启。JSON `{productKey}` 或兼容的 `{priceCode}`，同时提供时须匹配，`Idempotency-Key` 为 1–128 个可见 ASCII 字符。返回 `{success:true,data:{checkoutUrl}}`。订单、商品/价格映射、同键重放和服务端支付开关在创建服务校验。 |
| `GET /api/billing/orders/{id}` | 登录，只返回自己的 `orderId`、`status`。格式错误、非所有者或不存在均为 404 `ORDER_NOT_FOUND`。 |
| `GET /api/billing/summary` | 登录，按所有者读取下次积分到期与最近有效的已付充值包。 |
| `GET /api/billing/history` | 登录，无参数取最近付款和积分活动各最多 5 条。`kind=payments` 或 `credit-activity` 搭配 `page` 阅读单类分页，每页 20。无效查询为 400 `INVALID_HISTORY_QUERY`。 |
| `POST /api/webhooks/creem` | 使用原始请求体验证 `creem-signature`。已处理事件幂等确认。处理到账、退款和争议，响应 `{ok}`。空请求/格式错误 400、签名无效 401、缺少服务端密钥 503。 |

账单接口沿用各自的业务错误码和响应合同。用户/订单/账单响应带 `no-store`。Creem 回调只按本地订单快照发放和核对，订单详情与账单均限制所有者。[账单 DTO](../server/types/api.ts) · [HTTP 错误映射](../server/utils/errors.ts) · [账单服务](../server/services/billing)

## 生成、作品与素材

Web 从内部就绪响应 `x-reelbam-input-max-bytes` 获得当前传输上限。重用已有图片创建新任务时，超过该上限也返回 413。任务 API 使用 Asset ID，浏览器用同一套接口访问两种传输模式。[本地真实生成](LOCAL_REAL_VIDEO_GENERATION.md)

| 方法与路径 | 访问及合同 |
| --- | --- |
| `GET /api/video/access?template={slug}` | 访客可读，返回 `tester, uploadAllowed, enabled, creditCost, quoteTag, testCredits, reason`。访客和未授权用户获得关闭状态。测试员还受模型就绪、可花测试 Credits 和环境限额约束。报价按请求使用 `private, no-store`。 |
| `POST /api/video/assets?template={slug}` | 登录且有测试上传权限。原始图片字节，`Content-Type` 与实际内容一致。当前支持静态 JPEG、PNG、WebP，平台上限 10 MiB，本地 Base64 传输默认最多 5 MiB，可调低。字节和尺寸取当前有效限制的交集。成功 `{assetId}`。过大 413，媒体格式错误 415，尺寸不符 422，存储异常 503。 |
| `GET /api/video/assets/{id}`、`HEAD` | 登录。本人的有效输入图可预览。成功任务的本人成片提供私有 MP4。`?download=1` 返回附件文件名。跨账户、不存在或完整性不符返回 404。存储故障可返回 503。 |
| `DELETE /api/video/assets/{id}` | 登录，同源，仅可撤销自己的空闲输入。204 成功，404 未找到，409 仍被任务使用，503 暂时无法清理。 |
| `POST /api/video/generations` | 登录，同源。JSON 恰含 `templateSlug`、`imageAssetId`。`Idempotency-Key` 为 8–128 位字母、数字、下划线或连字符。新预订须带 `If-Match` 原样传回报价。成功均返回 `{id}`，新任务 202，原任务 200。 |
| `GET /api/video/generations/lookup` | 登录，使用相同 `Idempotency-Key` 请求头，只读查询已接受的本账户模板任务。返回 `{id}` 或 `{id:null}`。 |
| `GET /api/video/generations/{id}` | 登录，返回本账户的公开 `Creation`。含模板、公开状态、实际扣除/已返还额度、媒体可用后的同源 URL 及已知规格。不存在或跨账户 404，暂时不可读 503。 |
| `GET /api/video/generations` | 登录，返回 `{items,next}`。`filter` 支持 `all`、`in-progress`、`completed`、`failed`。传递响应中的 `next` 到 `before`，按创建时间及 ID 倒序，每次检查至多 20 个候选，可出现空页且有后续游标。无效筛选或游标 400。 |
| `GET /api/video/input/{img_id}`、`HEAD` | Video Worker 供上游读取的短期签名入口。参数 `task,exp,sig` 必须匹配 HTTPS origin、图片、任务、HMAC、所有权、允许状态及有效期。成功返回私有图片。无效签名、过期或目标不符 404。该完整 URL 只传给授权上游。 |

正式模板使用 `templateSlug=christmas-snow-effect` 请求报价、上传一张图片并创建任务。公开页面、`/api/cards` 和 `/sitemap.xml` 可在生成关闭时访问。

### 确认一次生成

1. 客户端展示 `access.creditCost`。保留该账户、模板、图片的原请求键，发送所见 `quoteTag`。后端先查 `(user_id, idempotency_key)`，已受理的相同模板和图片返回原任务。旧报价、关停模型及已过期素材均不改变已受理的任务。不同业务输入返回 409。
2. 新任务缺 `If-Match` 返回 **428**，过期或无效值返回 **412**。标记绑定模板 ID、零售价修订号和实际 Credits 金额。后端再次核对解析结果，把同一个冻结金额用于扣费。403 表示生成权限/就绪条件不足，409 可表示素材、预算、并发或余额问题，422 表示执行参数不可用。
3. 遇到 412/428 时刷新展示报价，保留图片、已经上传的 ID 和原请求键，等待再次点击。网络中断时先按原键 `lookup`。任务详情、恢复和轮询均无需再次提交。视频接口沿用 HTTP 状态和 `statusMessage`，尺寸校验另有 `data.category`。[创建入口](../server/api/video/generations/index.post.ts) · [预订服务](../server/services/video/create-generation.ts)

### 私有播放与下载

成片在 D1 中必须归属于当前用户的成功任务，R2 HEAD 的类型、长度和 SHA-256 需吻合。GET 支持单段、开放结束及后缀 Range，返回 206 与 `Content-Range`，不可满足的范围返回 416。条件 GET 可返回 304。`If-Range` 不匹配时返回完整对象。HEAD 保留完整长度且无响应体。内容和错误响应按各路由使用 `private, no-store` 或 `no-store`。浏览器只持有同源媒体地址。Nitro 入口为媒体保留 HEAD 协议，并在上传体进入缓冲前计数。[媒体读取](../packages/data/src/video/creations.ts) · [Worker HTTP 入口](../server/runtime/cloudflare-entry.mjs)
