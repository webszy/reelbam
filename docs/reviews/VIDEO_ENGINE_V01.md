# ReelBam 多供应商视频引擎 v0.1 开发验收报告

2026-12-02，基线为 `main` 的 `f84e588`。Night Walk v2 的上传、创建、单次上游提交、恢复、私有 R2 存储、播放和下载已在本地验证。真实 fal 推理、云端作品和实际账单仍待授权的单次 Preview smoke 验收。操作步骤见[开发指南](../VIDEO_ENGINE_V01.md)。

## 1. 开发前审计与复用

基线已有 ProviderAdapter、ProviderRegistry、ModelRegistry、Router、Template Core、Generation Task、状态机、账本、Outbox、Queue 消费者和 Cron。生产组合缺少可用的真实适配器，本地执行使用 Mock，存储阶段只接受内置 fixture。Night Walk 的后端仍编译文本任务，单图生成器只处理交互演示。基线没有可读取本人任务的 My Creations 页面。本次扩展原有模块和 D1 事务，在同一状态机内完成任务。仓库中未发现 `AGENTS.md` 或逐次 token 记账要求。

## 2. 文件清单

以下相对路径以仓库根目录为起点。同一行内的文件属于左侧所示目录。

| 目录 | 修改 | 新增 |
| --- | --- | --- |
| 根目录 | `README.md`、`package.json`、`nuxt.config.ts`、`.env.example`、`.dev.vars.example`、`wrangler.jsonc`、`wrangler.preview.jsonc`、`wrangler.video-local.jsonc` | |
| `database/`、`drizzle/` | `drizzle/meta/_journal.json` | `database/grant-video-test-credits.sql.example`、`drizzle/0005_video_generation_booking.sql`、`drizzle/meta/0005_snapshot.json` |
| `packages/video-contracts/src/` | `public.ts`、`internal.ts` | |
| `packages/video-core/src/` | `index.ts`、`model-registry.ts`、`provider.ts`、`providers/registry.ts`、`router.ts` | `catalog.ts`、`fal-catalog.ts`、`pricing.ts`、`providers/fal.ts`、`providers/kling.ts`、`test-access.ts` |
| `packages/video-core/test/` | | `fal.test.ts` |
| `packages/template-core/src/` | `compiler.ts`、`registry.ts`、`resolver.ts`、`types.ts`、`validator.ts` | |
| `packages/data/src/` | `schema/video.ts`、`video/durable.ts`、`video/engine.ts`、`video/maintenance.ts`、`video/protocol.ts` | `video/admission.ts`、`video/creations.ts`、`video/images.ts` |
| `packages/data/test/` | `ledger-harness.ts`、`migration-shape.test.ts`、`video-engine.sqlite.test.ts` | `fal-generation.sqlite.test.ts` |
| `server/` | `services/video/create-generation.ts`、`templates/engine.ts`、`templates/private.ts`、`templates/engine.test.ts`、`templates/text-to-video.test.ts` | `utils/video-access.ts`、`runtime/cloudflare-entry.mjs` |
| `server/api/video/` | | `access.get.ts`、`assets/index.post.ts`、`assets/[id].ts`、`generations/index.post.ts`、`generations/index.get.ts`、`generations/[id].get.ts`、`generations/lookup.get.ts`、`input/[id].ts` |
| `shared/` | `templates.ts`、`template-view.ts`、`template-catalog.test.ts` | `creation.ts`、`video-retail.ts` |
| `app/` | `components/auth/ClerkActions.client.vue`、`components/template/Landing.vue`、`components/generator/single-image/{SingleImageGenerator,ImageUploader,TemplatePreview,GenerationResult}.vue`、`pages/templates/[slug].vue`、`pages/templates/index.vue` | `composables/useTemplateVideo.ts`、`pages/my-creations.vue` |
| `workers/video-worker/` | `wrangler.jsonc`、`src/bindings.ts`、`src/generation-runner.ts`、`src/index.ts`、`src/queue.ts`、`src/storage.ts`、`test/engine-roundtrip.test.mjs` | `.dev.vars.example`、`src/input-media.ts`、`src/remote-output.ts`、`test/remote-output.test.mjs`、`test/web-video-api.mjs` |
| 测试与文档 | | `tests/template-video.test.mjs`、`docs/VIDEO_ENGINE_V01.md`、`docs/reviews/VIDEO_ENGINE_V01.md` |

## 3. Provider、Model 和 ProviderModel

Provider 在现有注册表以 `id + adapterVersion` 唯一标识。逻辑 Model 描述身份和能力，ProviderModel 是携带 `providerId`、`modelId`、endpoint、映射版本、默认参数、成本规则和默认销售价格的执行路由。不同供应商可以注册同一个逻辑模型的不同执行入口。可执行的服务端模板绑定一个 `providerModelId`。Router 按绑定校验兼容性，恢复阶段使用已存的版本与快照。

## 4. 数据库与迁移

`0005_video_generation_booking.sql` 为 `video_generations` 增加模板 ID、slug、标题、版本、预计成本、单次价、零售币种、最近观察的上游阶段和开始时间，并为带预计成本的任务增加部分索引。新列可空，旧行可继续读取，无需重算历史余额。现有 `route_snapshot` 固化执行合同和成本版本，`quote_snapshot` 固化 Credits 报价。`video_attempts` 保存上游身份、URL 和可用指标，`video_provider_costs` 分别记录 `estimated`、`unknown`、有证据的 `actual`。本次迁移仅在本地数据库验证。

## 5. 成本与销售定价

以 ProviderModel 为定价维度，使用整数 micro USD。测试覆盖 Standard 五秒和十秒的 210,000 / 420,000，以及 Pro 的 350,000 / 700,000。同一逻辑模型通过另一测试供应商可使用独立单价。零售价优先取模板覆盖，其余字段继承绑定入口的默认值。Night Walk 测试报价为 13 Credits 或 USD 1.99。调整供应商价格、默认参数或模板报价后，原任务重放仍保持原快照。

## 6. fal 适配器

`FalProviderAdapter` 按模型输入 mapper 构造原生异步 Queue REST 请求。保存有效 Request ID 和经校验的返回地址。提交、状态、结果及取消操作都限制在已批准的队列域，带密钥的请求拒绝重定向。`COMPLETED` 还需核查上游错误、取回结果及验证可用视频。凭证错误、余额不足、限流、内容安全、取消、无效输入和不可用结果有独立处理路径。fal 未提供可信费用时，实际成本保持 NULL。

## 7. Standard 与 Pro 配置

两个模型分别绑定 `fal-ai/kling-video/v2.5-turbo/standard/image-to-video` 和 `fal-ai/kling-video/v2.5-turbo/pro/image-to-video`，共用适配器和单图输入输出 mapper。时长支持 `"5"` 和 `"10"`，安全检查保持启用。Night Walk v2 只调用 Standard 五秒。Pro 默认关闭，团队可调整其内部示例零售价 20 Credits / USD 2.99。两者均有手工核对的版本化成本规则。[Standard](https://fal.ai/models/fal-ai/kling-video/v2.5-turbo/standard/image-to-video) · [Pro](https://fal.ai/models/fal-ai/kling-video/v2.5-turbo/pro/image-to-video)

## 8. 图片输入资产

上传检查会话、测试授权、大小和实际文件格式。图片写入私有 R2 并登记为可用后，客户端取得 `img_…` 标识。任务和签名读取均核对用户与资产关系。两小时签名限于该任务、资产和站点。Web 转发 GET 和 HEAD 时保留原始状态码、类型和长度，更换域名返回 404。图片 24 小时到期，Cron 删除对象。界面在提交前说明照片将交给 fal.ai 动画处理。Web Worker 在 Nitro 缓冲请求体之前即限制上传大小。

## 9. Remote Output 与 R2

适配器返回远程视频描述。存储层检查域名、每次重定向、响应、实际字节数和 MP4 容器结构，流式计算 SHA-256，使用分片 R2 暂存和条件写入。固定的最终对象键可在崩溃后重新查验。用户从本站受鉴权的作品地址读取视频，测试覆盖下载、HTTP 206 和完整文件哈希。

## 10. Queue、恢复、幂等与失败处理

同一账户的请求键绑定模板和图片。创建、预算预占、原账本扣款、Outbox 写入一次提交。Worker 在发起推理前持久化意图，使用已有租约、任务版本和唯一约束抵抗消息重投。提交结果不明时保留预算和 Credits 待审。取得 Request ID 后可重试查询、下载或存储。故障注入中第一次下载截断，第二次保存 R2 成功后 D1 登记失败。测试关闭 fal 和真实生成开关，重启 Worker，原对象仍成功登记。整个用例只有一次上游提交和一笔 13 Credits 扣款。

## 11. Single Image Generator

保留原深色模板页、示例视频及双 CTA。授权测试员使用单独标识的测试按钮。界面上传所选文件，保存请求键与 Asset ID，轮询本站任务。状态不确定时锁定原图，刷新后复用原键。图片预览在队列、生成和结果视图之间持续有效，重置时释放。失败信息、Create again 和作品导航接入后端状态。

## 12. My Creations

新增 `/my-creations`，从当前会话读取本人任务，按创建时间倒序分页，更新运行中的状态。已完成作品显示 R2 视频和下载入口。列表返回模板名、状态、时间及可供用户操作的信息。跨账户的任务与作品请求均有自动化验证。

## 13. 环境与密钥

Web 与 Video Worker 独立配置，Preview 有专属服务绑定、D1、R2、Queue 与 DLQ。两端核对测试白名单及真实生成开关，Worker 独占 `FAL_KEY` 与签名密钥。Web 在事务中执行并发、UTC 日预算和单次限额，Worker 在实际提交前复核。测试只消费来源以 `video-test:` 开头的 promotion grants。测试额度脚本由操作者执行，重复执行不重置已消费余额。[环境变量与账户授权](../VIDEO_ENGINE_V01.md#环境素材与恢复)

## 14. 自动化与运行时验证

| 检查 | 结果 |
| --- | --- |
| `pnpm test:unit` | 173/173，通过，含页面未确认请求重试和首次状态读取失败 |
| `pnpm test:template` | 96/96，通过，含单图绑定、私有提示词、模板状态与定价 |
| `pnpm test:video` | 29/29，通过，含 HTTP 合同、域名、取消、价格、双供应商及模型禁用 |
| `pnpm test:data` | 138/138，通过，含竞争额度、账本退款、跨日预占、资产所有权和幂等测试 grant |
| `pnpm test:video-engine` | 64/64，通过，含真实 h3 路由处理器、本地 workerd/D1/R2/Queue、带签名的输入和重启恢复 |
| `pnpm test:video-fixture` | 2/2，通过，含 FFmpeg 解码。这两项也包含在视频引擎套件中 |
| 类型、迁移、构建 | Nuxt、视频源与测试类型、Wrangler 生成绑定、Drizzle 一致性检查及 Nuxt 构建通过 |
| `pnpm lint` | 0 错误，首页 `RevolverStage.client.vue` 有一条既有 `vue/no-v-html` 警告 |
| Chromium 访客与上传 | 访客可选择和移除本地图片，页面保持正式生成入口关闭。预览组件经过排队、生成和完成后能播放视频，重置时释放图片 URL。构建后的 Web Worker 对未登录上传返回 401，对定长和分块超限上传均返回 413 |
| Chromium 授权测试流程 | 从 Night Walk 页面上传照片，经过排队和生成，结果播放器显示本人 R2 资产并播放。刷新模板页和 My Creations 后能找回同一作品，Range 返回 206。浏览器下载的 MP4 与模拟 fal 媒体服务返回的视频具有相同的 SHA-256。Create again 返回初始状态，上游提交与扣款各一次 |
| 浏览器静态产物 | 普通构建及启用 Clerk 的构建分别扫描 64 个公开文本文件，其中各有 40 个 JavaScript 文件。私有提示词、fal endpoint、Worker 密钥变量名及注入的测试密钥标记均为 0 命中 |

各测试命令存在重叠，表格按命令报告。浏览器使用构建后的页面、测试登录身份及项目实际的 h3 API 处理器。D1、R2 和 Queue 由本地 workerd 运行，fal HTTP 响应和模型输出 MP4 由测试提供。

## 15. 真实 Smoke Test

执行次数 **0**，本次 fal 推理费用 **USD 0**。尚无真实 ReelBam Task ID、fal Request ID、实测排队和推理耗时、云端 R2 视频大小、播放下载结果或实际账单。单次测试规格、只读查询及记录表已准备好。[单次真实 Smoke Test](../VIDEO_ENGINE_V01.md#单次真实-smoke-test)

## 16. 待验收项与已知限制

真实 Clerk 登录、fal 对 Preview 签名图片的读取、实际产物的编码兼容性、视觉质量、云端播放及计费核对仍待线上验证。当前媒体校验针对常规带视频轨的 MP4，64 MiB 以上或超出解析器支持范围的文件会进入有限存储重试或复核。无法确认受理的提交需要运营人工对账。供应商文件与模型应用日志的保留策略须结合实际账号确认。商业单次支付、自动对账与自动价格同步留待后续。

## 17. 下一阶段建议

先在隔离 Preview 用有权使用的照片完成一次 Standard 五秒 smoke，按任务、供应商账单和 R2 哈希归档结果。再以这条真实记录核实预算估算、生成质量、输入保留和实际下载体验，决定模板是否可以公开发布。Pro 实测、更多供应商或单次支付各自另行验收。
