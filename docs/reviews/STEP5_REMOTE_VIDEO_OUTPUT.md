# ReelBam Step 5 开发与验收报告

2026 年 12 月 2 日，基于 `main` 的 `f84e588` 和工作区中的 v0.1、Step 4 实现。本地 workerd 已完成从 fal Queue 结果映射、视频转存、D1 登记到浏览器播放和下载的验证。模拟上游只受理一次，真实付费推理调用为 0 次。仓库中未发现 `AGENTS.md`，本次开发记录沿用 `docs/reviews` 格式。

## 架构审计与改动

Template Core 在预订时冻结模板和执行路由。Video Core 的 fal 适配器按已受理的 Request ID 读取结果，Kling Output Mapper 把 `video` 转为标准 `GenerationOutput`。工作区已有 `storing`、任务租约、Outbox、Cron、Credits Ledger、`video_assets`、R2 绑定和同源媒体接口。`remote_output_unsupported` 属于早期阶段记录，当前可执行链路已经接入远程处理器。

审计发现，旧实现以对象大小、类型和哈希判断可复用性，未核对任务身份。已存在的 Asset 会导致登记事务反复冲突。旧媒体接口根据 D1 的长度直接回答 `HEAD`，R2 对象丢失时也可能返回 200。本阶段在这些原入口补齐校验、登记和恢复。[生成引擎](../../packages/data/src/video/engine.ts) · [登记事务](../../packages/data/src/video/durable.ts) · [媒体读取](../../packages/data/src/video/creations.ts)

## 输出合同、媒体策略和下载

`persistRemoteVideo` 接收标准远程描述、任务和用户 ID、Provider 与 ProviderModel ID、Request ID、稳定 Asset ID、正式键、租约暂存键、已有校验和与服务端限制。输入 URL 来源为服务端 Output Mapper。存储适配器返回实存大小、SHA-256、恢复标志和耗时，生成引擎负责 D1 登记。[输出合同](../../packages/video-core/src/provider.ts) · [持久化上下文](../../packages/data/src/video/output.ts) · [远程处理器](../../workers/video-worker/src/remote-output.ts)

fal 媒体白名单使用解析后的精确主机和路径。`v3b.fal.media/files/` 对应 Standard 官方输出示例，`storage.googleapis.com/falserverless/` 对应 Pro 示例。历史 CDN 文件路径兼容 `fal.media/files/`、`v2.fal.media/files/` 和 `v3.fal.media/files/`。本次对 Standard 官网页面公布的 MP4 发起一次匿名 `HEAD`，实测为 `200`、`video/mp4`、16,536,912 字节。[媒体策略](../../packages/video-core/src/providers/fal-media.ts) · [Standard 输出](https://fal.ai/models/fal-ai/kling-video/v2.5-turbo/standard/image-to-video/api) · [Pro 输出](https://fal.ai/models/fal-ai/kling-video/v2.5-turbo/pro/image-to-video/api) · [历史 CDN 示例](https://fal.ai/models/fal-ai/kling-video/v1/standard/text-to-video)

处理器要求 HTTPS 和标准端口，检查内嵌身份、IP、内部主机和 fragment。每次 30x 都重新解析目标并应用同一策略。媒体 fetch 使用 `redirect: manual`、`credentials: omit` 和 `Accept-Encoding: identity`。`FAL_KEY` 只用于通过检查的 Queue 请求。普通 CDN 路径适用于公开可读或有效签名的结果。fal 的限制型 ACL 使用官方令牌交换和 Bearer 读取，当前处理器遇到 CDN 拒绝时按原任务恢复或复核。[fal CDN](https://fal.ai/docs/documentation/model-apis/fal-cdn) · [fal 文件访问控制](https://fal.ai/docs/documentation/model-apis/file-access-controls)

## 流式 R2 与 MP4 校验

| 来源 | Worker 的实际写入路径 |
| --- | --- |
| 有效的 HTTP `Content-Length` | 工作流逐块检查并将字节送入 `FixedLengthStream`，R2 `put` 读取该定长流，写入本次租约专属的私有暂存键。 |
| 缺少 HTTP 长度 | 使用 Multipart Upload，复用一个 5 MiB 缓冲区并等待每个分片写完。默认 64 MiB 上限使每次上传最多 13 个分片。供应商声明的大小只参与交叉校验。 |
| 暂存完成 | 核对 R2 暂存对象大小，用带原生长度的 R2 `get().body` 进行最终 `put`，同时提供 SHA-256 和创建条件。再次 `head` 验证大小、MIME、归属元数据及 R2 原生 SHA-256。 |

HTTP 须返回完整的 200 响应。对声明长度、实际累计字节及供应商 `fileSize` 分别检查。已知超限立即拒绝，读取中超限或超出声明长度立即停止。缺少 MIME 或二进制通用 MIME 时仍执行容器检查。HTML、JSON、截断、空载荷和音频轨冒充视频的响应均有回归测试。异常会取消读取、终止未完成分片并清理本租约的暂存键。[R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) · [定长流](https://developers.cloudflare.com/workers/runtime-apis/streams/transformstream/) · [分片上传](https://developers.cloudflare.com/r2/objects/upload-objects/) · [平台限制](https://developers.cloudflare.com/r2/platform/limits/)

解析器处理跨块的 32 位及 64 位 box 长度、首个 `ftyp`、`moov/trak/mdia/hdlr` 中的 `vide` 轨和非空 `mdat`，也接受延伸到 EOF 的末尾 `mdat`。`ftyp` 载荷最多 4 KiB，`moov` 最多 2 MiB。线上校验覆盖容器基础结构。样本级解码另由浏览器和 FFmpeg 在验收中执行。[MP4 校验器](../../workers/video-worker/src/mp4.ts) · [流和分片测试](../../workers/video-worker/test/remote-output.test.mjs)

## Asset、数据库和恢复

Step 5 复用迁移至 `0006` 的现有表结构，本阶段新增数据库迁移 **0 个**。`video_assets` 保存内部 ID、`user_id`、`output_video`、对象键、MIME、实存大小、SHA-256、可用状态和创建时间。宽、高、时长使用已有可空列，当前 Kling `File` 的输出保留为 `NULL`。模板要求的时长继续用于预订，结果页将这组参数标注为模板设置。作品默认 `expires_at` 为 `NULL`。HTTP ETag 取自当前 R2 对象。[Schema](../../packages/data/src/schema/video.ts) · [Step 4 迁移](../../drizzle/0006_input_asset_management.sql)

收到有效结果时，D1 在同一事务保存标准描述、预定 Asset ID、对象键、`storing` 状态及 `store_output` 事件。Asset ID 为 `asset_{generationId}_{attemptId}`。正式路径沿用 `private/{environment}/generations/{generationId}/attempts/{attemptId}/outputs/remote/output.mp4`。该 `attemptId` 属于已受理的推理，下载和存储重试只更换暂存键中的租约。正式对象元数据记录 `schemaVersion`、任务 ID、Asset ID、Provider ID 和 ProviderModel ID。[对象键规则](../../packages/data/src/video/protocol.ts) · [R2 适配器](../../workers/video-worker/src/storage.ts)

| 中断或冲突 | 恢复行为 |
| --- | --- |
| CDN 超时、429、5xx、中断、文件丢失或 R2 暂时故障 | 记录安全错误码，按原 Request ID 重查。新的有效描述先存入 D1，然后下载。结果查询失效时仍可尝试上次保存的媒体地址。 |
| R2 已写入，响应丢失或 D1 尚未登记 | 校验正式对象的任务归属、Asset 标识、MIME、实际大小、原生 SHA-256 和已有 D1 证据。下载次数用尽仍允许检查已有对象。旧版无标记对象需要本次 attempt 已持久化的键和哈希。 |
| Asset 已存在但任务仍在 `storing` | 核对所有者、ID、键、状态、类型、大小与哈希。相符后原子绑定，冲突进入 `needs_review`。 |
| 并发 Worker 或成功消息重投 | attempt 租约、任务版本、Outbox 租约、唯一对象键及 R2 创建条件约束写入。D1 批次登记 Asset、绑定本任务、检查现有消费流水、提交 `succeeded` 并关闭事件。终态重投直接确认。 |
| Queue 结果持续缺失、CDN 持续拒绝或证据冲突 | 保留 Request ID、供应商成本记录和账本，进入 `needs_review`。确认的模型失败由原账本按唯一操作键处理返还。 |

R2 和 D1 各自提交，通过可重放的登记步骤收敛。已发生的成本按供应商证据单独登记；当 fal 未提供请求级金额时保留 `unknown` 和预订估算。成功登记的事务同时清除内部临时媒体描述。[引擎与 Outbox](../../packages/data/src/video/engine.ts) · [数据库事务](../../packages/data/src/video/durable.ts) · [恢复与账本回归](../../packages/data/test/fal-generation.sqlite.test.ts)

## 私有播放、Range 和下载

`GET /api/video/assets/{assetId}` 以 `inline` 返回视频，`?download=1` 返回 `attachment`。二者先验证会话、所有者、已完成任务、可用 Asset 和 R2 对象，再处理 ETag、Range 和 `HEAD`。未登录返回 401。跨用户访问、Asset 已删除或过期、对象缺失或大小为零时返回 404。作品列表每页最多 20 项，对已完成作品核对 R2 元数据，详情也会隐藏不可用链接。R2 元数据查询临时失败时，列表、详情和媒体接口都返回 503，响应仅包含可公开的错误信息。[媒体路由](../../server/api/video/assets/%5Bid%5D.ts) · [作品及 Range 读取](../../packages/data/src/video/creations.ts)

| 请求条件 | 响应 |
| --- | --- |
| 普通 GET 或 HEAD | 200，`Content-Type: video/mp4`、全长、`Accept-Ranges: bytes`、R2 ETag 和可用的 `Last-Modified`。HEAD 仅访问元数据并忽略 Range。 |
| 单段 `bytes=a-b`、`bytes=a-`、`bytes=-n` | 206，使用 R2 offset/length 读取，返回对应的 `Content-Length` 和 `Content-Range`。 |
| 起点越界或零长度后缀 | 416，`Content-Range: bytes */总长度`。对象发生变化时重新确认 R2 元数据。 |
| `If-None-Match` 或 `If-Modified-Since` 命中 | 304，无正文。`If-None-Match` 优先，支持弱标签、列表及 `*`。 |
| `If-Range` | 强 ETag 或精确的 Last-Modified 匹配时应用 Range，其他值返回全量 200。多范围、未知单位和语法错误的 Range 按完整请求处理。 |

下载名由服务端清理模板 slug 和任务短 ID，格式为 `reelbam-{slug}-{shortId}.mp4`，仅使用安全 ASCII 字符。私有响应使用 `Cache-Control: private, no-store`，媒体内容直接流式返回。公开模板继续读取平台预览素材，私有作品链接仅在认证后的用户视图发出，My Creations 保持 `noindex, nofollow`。[Cloudflare Range 读取](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/) · [HTTP 语义](https://www.rfc-editor.org/rfc/rfc9110.html)

## 保留期和清理

| 对象 | 保留与恢复策略 |
| --- | --- |
| fal Queue 结果 JSON | fal 文档给出的完成后窗口为 1 小时，响应达到 10 KB 时为 6 分钟。启用请求历史另有存储期。本项目发送 `X-Fal-Store-IO: 0`，任务按 1 分钟 Cron 调度，查询退避上限 60 秒，最多 96 次，任务期限 90 分钟。积压或停机仍会占用该窗口。[Queue Result](https://fal.ai/docs/api-reference/inference-api/queue/result) |
| fal CDN 文件 | 每次推理设置 `X-Fal-Object-Lifecycle-Preference` 为 86,400 秒。当前使用已返回的可读 CDN URL；账户全局保留策略由运营管理。请求历史、CDN、部署方应用日志和应用存储各自有作用域。fal 支持按 Request ID 删除已完成请求的载荷及输出文件，输入 CDN 文件另行管理。主动删除和限制型 ACL 的凭据交换留待后续。[fal 保留及删除](https://fal.ai/docs/documentation/model-apis/media-expiration) |
| 用户输入图片与平台模板素材 | 输入图片沿用 Step 4 的 24 小时预订窗口，执行中或复核中保留引用。平台模板参考素材有独立所有权和访问路径。 |
| ReelBam 正式视频 | 长期保留策略由产品决定。现有 Cron 保护 Asset 引用。已完成的私有作品可在上游地址失效后继续播放和下载。 |
| 临时对象、孤立对象和分片 | 每次尝试清理自己的暂存键。Cron 仅检查已终态满 24 小时的 attempt 前缀，复核任务只扫描 `tmp/`。每次最多选择 20 个 attempt、每个前缀列 100 项，以持久游标续查。删除前重新检查 Asset 引用。复核保留正式对象和 Request ID，超过宽限期清除临时 URL。进程中断留下的未完成分片依赖 R2 默认 7 天中止策略，云端规则需按实际 Bucket 核实。[项目清理](../../packages/data/src/video/cleanup.ts) · [R2 Multipart 生命周期](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/#r2multipartupload-definition) |

## 环境配置与观测

| Video Worker 服务端配置 | 默认值及约束 |
| --- | --- |
| `VIDEO_OUTPUT_MAX_BYTES` | 67,108,864 字节，可调低 |
| `VIDEO_OUTPUT_DOWNLOAD_TIMEOUT_MS` | 50,000 毫秒，覆盖取响应、读流和暂存过程，可调低 |
| `VIDEO_OUTPUT_MAX_REDIRECTS` | 3，可设为 0 |
| `VIDEO_OUTPUT_MAX_RETRY_ATTEMPTS` | 6，包含首次下载或写入。恢复完整对象独立于下载预算 |
| 分片与租约 | 分片固定 5 MiB，Worker 租约 120 秒，存储窗口 10 分钟 |

服务端拒绝越界配置。开发和测试使用本地绑定或每次测试独立的 Miniflare 临时目录。Preview Web 和 Video Worker 配置成对使用独立 D1、私有 R2、主队列及 DLQ，根配置含开发占位 D1。生产资源和远程 Bucket 权限属于上线核实项。[配置示例](../../workers/video-worker/.dev.vars.example) · [Worker 配置](../../workers/video-worker/wrangler.jsonc) · [Preview Web 配置](../../wrangler.preview.jsonc)

结构化事件包括 `video_provider_result`、`video_output_persisted`、`video_output_failed`、`video_task_succeeded` 和 `video_needs_review`。可按 Task ID、ProviderModel 和 Request ID 关联上游报告的推理耗时、结果读取耗时、持久化序号、字节数和总任务耗时。下载时间累计等待 HTTP 和流读取的时间，存储时间取本次持久化其余时间，包含容器检查及哈希计算。日志使用安全错误码，测试签名、用户图片、私有 Prompt 和视频字节不进入结构化事件。

## 自动化与 Smoke Test

| 本次检查 | 结果 |
| --- | --- |
| `pnpm test:unit`、`pnpm test:template`、`pnpm test:video` | 173/173、98/98、35/35 |
| `pnpm test:data`、`pnpm test:video-engine`、`pnpm test:video-fixture` | 154/154、71/71、2/2 |
| `pnpm test:video-browser` | 1/1，系统 Chrome 158.0.8127.37，使用本机 Playwright |
| `pnpm typecheck`、`pnpm typecheck:video`、`pnpm typecheck:video-bindings` | 通过 |
| `pnpm lint` | 0 个错误，首页 `RevolverStage.client.vue` 有 1 条既有 `vue/no-v-html` 警告 |
| `pnpm db:check`、`pnpm build`、Video Worker Preview 配置 `wrangler deploy --dry-run` | 通过 |

套件之间有重叠。浏览器 Smoke 需要支持 H.264 的系统 Chrome 和 Playwright；独立安装的 Playwright 可通过 `REELBAM_PLAYWRIGHT` 指向其模块目录。测试以临时会话模拟 Clerk 已验证的身份，实际执行 h3 媒体路由、workerd、D1、Queue 和 R2。

1. 使用仓库自制的 1,932 字节 MP4。`ffprobe` 确认 H.264、160×90、10 帧、1 秒。首次 CDN 下载被截断，第二次下载写入 R2；D1 故障注入期间任务保持 `storing`，用户看不到成片。
2. 销毁 Worker，禁用新的模型调用，令上游返回 410。重启时保留 D1 和 R2，注入已有匹配 Asset，并使存储预算和时间窗口均耗尽。Cron 恢复后任务成功，输出 Asset 共 1 个，恢复阶段上游请求为 0。整条链路共 1 次模拟模型提交。D1 账本中仅有 1 笔 13 Credits 的 `consume`，余额从 26 降至 13，返还 0 次。
3. Chrome 从私有接口收到 206，解码播放后成功跳至 0.7 秒。小样本可以整体进入浏览器缓冲区。另用非零起点和后缀 Range 请求逐字节核对返回内容。浏览器下载文件与源文件的 SHA-256 均为 `665cc61f99b795554a96a73f9b7e3a6c61c91874501111f6c1d874076f6c4e29`。同一端点还验证了未登录、跨账户、已删除、对象缺失、304、416，以及 ETag 和日期条件同时存在时的优先级。
4. 在 workerd 中并发转存同一段超过 5 MiB、无 HTTP 长度的视频。两次发布分别记为创建和复用，最终只有一个正式对象。在最后一次条件写入前插入竞争写入，验证 R2 保留先写入的对象版本。另覆盖固定长度截断、首次 R2 写入失败、最终写入响应丢失、旧对象缺少 D1 对象键、重复 Queue/DLQ 事件、冲突 Asset 与复核清理。[转存与并发测试](../../workers/video-worker/test/remote-output.test.mjs) · [端到端测试](../../workers/video-worker/test/engine-roundtrip.test.mjs) · [浏览器验收](../../workers/video-worker/test/browser-output-smoke.mjs) · [权益与恢复](../../packages/data/test/fal-generation.sqlite.test.ts)

## 已知限制和 Step 6 前置条件

线上以容器、大小和校验和作为发布依据。真实供应商文件的逐帧可解码性、质量、线上网络时延和请求级账单仍待验证。旧版未标记且缺少 D1 哈希证据的孤立对象进入人工复核；无法取得原视频时，运营需结合现有权益政策和供应商账单处理。所有本阶段写入均在本地测试资源中完成。

Step 6 需确认隔离 Preview 的 `0006` 迁移、Web/Video Worker 绑定、Cron、私有 Bucket、Clerk 测试会话、fal 可达的签名输入域名、测试额度、白名单及一次 Standard 五秒推理授权。用该次 Request ID 验证真实输出、计费、Range 和下载，保存允许留存的核对信息。[Preview 执行指南](../VIDEO_ENGINE_V01.md)
