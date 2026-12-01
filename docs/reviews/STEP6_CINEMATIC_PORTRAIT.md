# Step 6 · Cinematic Portrait 开发与验收

2026-12-02，`main` 基线 `f84e588`，包含工作区中的 v0.1、Step 4、Step 5 实现。状态为 **Engineering Ready / Real Smoke Test Pending**。付费 fal 提交为 **0 次**。当前进程及项目实际环境文件未配置 `FAL_KEY`，远端 Preview Secret 未核验。本次也没有取得具体测试照片的推理授权和一次供应商支出的确认。[真实 Smoke 记录](evidence/STEP6_CINEMATIC_PORTRAIT/real-smoke.json)

## 模板、执行参数和测试报价

| 项目 | 已实现 |
| --- | --- |
| 页面 | `/templates/cinematic-portrait`，`Photo Animation`，`single-image`，状态 `preview`、`featured: false`。页面使用 `noindex, nofollow`，未列入首页、示例目录或正式 sitemap。 |
| 展示素材 | 独立页复用仓库 Soft Portrait 静态海报并标为 **REFERENCE PHOTO**。选图后显示 **YOUR INPUT IMAGE**，完成后读取当前账户的私有作品。`previewVideoUrl` 为空，页面不输出示例播放器或 `VideoObject`。 |
| 执行 | ID 和 slug 均为 `cinematic-portrait`，模板 v1。逻辑模型 `kling-2.5-turbo-standard`，ProviderModel `fal-kling-25-turbo-standard-i2v`，endpoint `fal-ai/kling-video/v2.5-turbo/standard/image-to-video`。 |
| 私有配置 | 需求指定的完整正负 Prompt 均保存在服务端，描述轻微呼吸、眨眼、头部运动和缓慢推镜，并抑制面部变形、身份漂移与闪烁。浏览器只传图片 Asset ID 和模板标识。 |
| 模型请求 | `kling25-i2v-v1` 从原始 Asset 解析临时 `image_url`，发送 `prompt`、`negative_prompt`、`duration: "5"`、`cfg_scale: 0.5` 和 `enable_safety_checker: true`。分辨率和宽高比使用模型原生输出。 |
| 成本与售价 | 官方 Standard 页面在 2026-12-02 标示五秒 USD 0.21。成本引擎使用 `2026-12-02.v1` 的每秒 42,000 micro USD，得出 210,000 micro USD。独立零售快照 v1 为 **13 个测试 Credits / USD 1.99**，单次测试从测试账本扣减。 |

配置与价格来源见[公开目录](../../shared/templates.ts)、[私有定义](../../server/templates/private.ts)、[模型注册表](../../packages/video-core/src/fal-catalog.ts)、[fal 字段文档](https://fal.ai/models/fal-ai/kling-video/v2.5-turbo/standard/image-to-video/api)和[官方模型报价](https://fal.ai/models/fal-ai/kling-video/v2.5-turbo/standard/image-to-video)。

## 前五阶段的基础设施审计

| 环节 | 已在现有入口验证的行为 |
| --- | --- |
| Provider / Model Registry、定价和 Template Resolver | ProviderRegistry 选择版本化 fal 适配器，ModelRegistry 解析固定 ProviderModel。Resolver 合并模板私参、校验输入、冻结模型和计价快照。任务保存用户、模板 ID/版本、模型与 endpoint、输入 Asset ID、执行参数、成本规则、估算、零售价和 Credits 报价。Worker 读取已保存的快照。[解析器](../../server/templates/engine.ts) · [成本估算](../../packages/video-core/src/pricing.ts) |
| 图片与访问权限 | `POST /api/video/assets?template=cinematic-portrait` 接收文件字节。Web 检查会话、测试白名单与模型可用性，按内容检测格式、尺寸和大小，保存私有 R2 输入及 D1 Asset。预订时再验证所有权和有效期。Worker 在提交时签发绑定任务、Asset、站点和有效期的 HTTPS 读取地址。[上传与资产](../../packages/data/src/video/images.ts) · [签名读取](../../workers/video-worker/src/input-media.ts) |
| Generation API、预算、Credits 和 Outbox | 客户端用 `templateSlug`、`imageAssetId` 和 `Idempotency-Key` 调用现有 API。D1 原子检查并发与预算、创建任务、扣除 `video-test:` 来源的额度并写入 Outbox。Queue 异步投递。重复键和相同输入返回原 Task ID，身份、模型和报价由服务端确定。[创建 API](../../server/api/video/generations/index.post.ts) · [账本与预订](../../server/services/video/create-generation.ts) |
| Video Worker 和 fal Request ID | Queue 消费者用租约认领任务，记录提交意图，按快照调用 Input Mapper 与 FalProviderAdapter。受理后保存 Request ID，在后续消息中查询状态、获取结果并运行 Output Mapper。Cron 补发到期事件，提交结果不确定时保留原 attempt 进入恢复或复核。[引擎](../../packages/data/src/video/engine.ts) · [fal 适配器](../../packages/video-core/src/providers/fal.ts) |
| Remote Output、R2、Output Asset 和 Media API | `COMPLETED` 后验证结果中的视频，校验可信地址、实收字节、MP4 容器和 SHA-256，经暂存写入私有 R2。登记 Asset、绑定 Task、更新 `succeeded` 后，才向所有者提供同源播放与下载。Task/attempt 可追踪错误码、终态时间和请求级成本证据。[转存](../../workers/video-worker/src/remote-output.ts) · [登记](../../packages/data/src/video/durable.ts) · [作品读取](../../packages/data/src/video/creations.ts) |

本阶段使用既有迁移至 `0006` 的结构。普通访客可在本机预览照片。有权测试的账户使用独立 **Generate test video** 操作。两个商业报价入口在 Preview 关闭。详情轮询、错误提示、刷新恢复和作品列表均沿用现有页面。[模板页](../../app/components/template/Landing.vue) · [提交与恢复](../../app/composables/useTemplateVideo.ts)

## 本地验收证据

**Cinematic Portrait 的一次 fixture 任务。** 测试通过 h3 上传 320×320 的合成 PNG，取得 Asset ID。同一请求重放返回原任务。实际 workerd 消费本地 Queue 并发出一个被拦截的 fal 提交，验证六个请求字段、授权输入字节和原始图片 ID。初始 26 个测试 Credits，成功后余 13，一笔 `consume=13`，返还 0 笔。D1 分别保存 210,000 micro USD 的预计成本和金额为空的未知成本。[双模板端到端回归](../../workers/video-worker/test/engine-roundtrip.test.mjs)

**持久化和故障恢复。** 第一次下载被截断，第二次写入本地 R2。注入 D1 登记故障期间，作品没有可见媒体链接。销毁并重启 Worker，关闭提交、令上游过期，Cron 从持久化状态恢复。最终只有一个已绑定的 Output Asset，重启后的上游请求为 0。本地 Chrome 从私有接口收到 `206`，解码 160×90、1 秒的 fixture，跳至 0.7 秒并下载 1,932 字节。下载 SHA-256 与入库值相同，均为 `665cc61f99b795554a96a73f9b7e3a6c61c91874501111f6c1d874076f6c4e29`。[浏览器媒体回归](../../workers/video-worker/test/browser-output-smoke.mjs)

**权限、拒绝和返还。** 覆盖未登录和非白名单、非法或跨账户图片、禁用模型、普通额度或测试额度不足、预算与并发上限、重复创建和 Queue 重投。已确认的上游拒绝或技术失败按账本规则幂等返还。受理结果不明、上游结果缺失或存储持续失败时按证据恢复或进入复核。已经取得 Request ID 的任务继续使用该 ID，待复核任务持续占用预算。[权益与恢复回归](../../packages/data/test/fal-generation.sqlite.test.ts) · [R2 故障回归](../../workers/video-worker/test/remote-output.test.mjs)

**独立页面。** 在本地双 Worker 上打开最终构建的页面，Chrome 确认 HTTP 200、H1、canonical、`noindex, nofollow`、参考图实际加载、双报价禁用和访客测试权限关闭。访客选择并移除一张本地生成的 PNG，参考图与用户预览正确切换，POST 次数为 0。首页和目录都没有该模板的链接。对 `.output/public` 中的 58 个脚本、样式及数据文件进行检索，未发现私有正负 Prompt 的标记、fal endpoint 或私有执行字段。

**授权测试界面。** 另一项 Chrome 检查给同一构建提供本地测试会话和 API 响应。点击一次测试按钮产生一次上传和一次创建。页面依次显示 Queued、Generating 和完成结果，处理中刷新后仍读取原 Task ID。在模板页播放并下载的字节与 fixture 一致，进入 My Creations 可看到同一作品。单独提供失败响应时页面显示了失败原因。真实 Clerk 登录和供应商视频仍待 Preview 验收。

| 检查 | 结果 |
| --- | --- |
| `pnpm test:unit` / `pnpm test:template` / `pnpm test:video` | 174/174、99/99、35/35 |
| `pnpm test:data` / `pnpm test:video-engine` / `pnpm test:video-fixture` | 154/154、72/72、2/2 |
| `pnpm test:video-browser` | 2/2，Night Walk 和 Cinematic Portrait，Chrome 158.0.8127.37 |
| `pnpm typecheck` / `pnpm typecheck:video` / `pnpm typecheck:video-bindings` | 均通过 |
| `pnpm lint` | 0 错误。首页 `RevolverStage.client.vue` 第 171 行有 1 条既有 `vue/no-v-html` 警告 |
| `pnpm db:check` / `pnpm build` | 均通过 |
| Wrangler `deploy --dry-run` | Preview Web 与 Preview Video Worker 均打包成功 |

测试套件有重叠。正式执行前可运行项目脚本复现。浏览器套件需本机 Chrome 和 Playwright，后者可以通过 `REELBAM_PLAYWRIGHT` 指向已安装的模块。仓库内未发现 `AGENTS.md`，开发记录沿用 `docs/reviews`。

## 真实验收与 Step 7

| 验收 | 当前证据及后续条件 |
| --- | --- |
| Engineering Pass | 待执行。用授权照片在具备 Clerk、测试额度、预算、fal 凭证及公网签名输入路由的隔离 Preview 运行一个任务。核对一个 ReelBam Task ID、一个真实 fal Request ID、一次扣减、真实 R2 成片和同源播放下载。 |
| 实际成本与耗时 | `actualCostMicros`、排队、供应商推理、ReelBam 观测上游、持久化与总耗时均为空。执行后从 D1、Worker 日志及该 Request ID 的计费记录取证。 |
| Quality Pass | 待取得真实 MP4。在下载文件上测量秒数、分辨率、宽高比、编码和音轨，再对照原照审查面部身份、畸变、动作、背景、光照和闪烁。 |
| Commercial Ready | 待画质、公开示例使用权及商业发布验收。当前海报仅作参考，成片与原始输入属于测试账户私有资产。 |
| Step 7 前置条件 | 保留可复查的真实任务及核验过的媒体记录，在同一 Clerk 账户上验证从模板页到 My Creations 的刷新、状态、余额、失败反馈和成片访问，再据此推进完整业务集成。 |

按[单次 Preview 测试指南](../CINEMATIC_PORTRAIT_SMOKE.md)执行并填写[结构化记录](evidence/STEP6_CINEMATIC_PORTRAIT/real-smoke.json)。后续使用相同 ProviderModel 的模板可按[模板新增指南](../VIDEO_TEMPLATE_GUIDE.md)配置。
