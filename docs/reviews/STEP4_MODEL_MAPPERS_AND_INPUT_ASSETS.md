# ReelBam Step 4 验收报告

2026 年 12 月 2 日。`main` 已与 `origin/main` 同步到 `f84e588`。本次实现叠加在 v0.1 工作区改动之上。Night Walk 的上传、模板解析、扣测试 Credits、fal 提交、结果解析和私有视频读取均已通过本地测试。真实 fal 推理调用为 0 次。

## 1. 现有架构审计

原有 Template Core、Provider Router、D1 账本与 Outbox、Worker 状态机、HMAC 签名和 R2 视频存储均可复用。原来的 Fal 适配器直接维护两张模型映射表，预检需要构造图片 URL。模板解析后，创建服务还会选一次模型。图片上传只记录字节数，清理时未检查活跃引用。本次将映射移入独立注册表，由计费和调度读取同一执行快照，并将素材撤销与任务预订互斥。

## 2. Input Mapper 接口

`ModelInputMapper` 声明版本键 `key` 和支持的 `modes`，实现三个方法。

```ts
validateModel(config: ProviderModelExecution, capability: Capability): void
validate(input: GenerationInput, context: MappingContext): void
map(input: GenerationInput, context: MappingContext): Promise<JsonObject>
```

`context.snapshot` 包含模板标识与版本、模型配置、私有执行参数、标准输入和生效的图片限制。解析真实单图时，`context.image` 来自已验证的资产记录。Worker 提交时提供绑定当前任务的 `context.urls.resolveForProvider(assetId)`。预检可以完成类型和约束检查而无需签名。Kling Mapper 只构造允许发送的字段，供应商调用由适配器执行。[接口](../../packages/video-core/src/mappers.ts) · [Kling 实现](../../packages/video-core/src/providers/kling.ts)

## 3. Output Mapper 接口

`ModelOutputMapper.map(response: unknown, snapshot: RouteSnapshot): GenerationOutput` 读取 `video.url`，按 fal 媒体主机白名单验证 HTTPS URL。标准输出使用现有的 `kind: 'remote'` 判别字段。`contentType`、`fileName`、`fileSize` 有合法来源才会写入。合同允许其他模型提供宽、高和时长，Kling 的 `File` 没有这些字段。缺失视频、地址非法或元数据类型不符时返回结构化 `invalid_result`。只有取得有效模型输出并完成既有 R2 持久化后，用户任务才会成功。[输出合同](../../packages/video-core/src/provider.ts) · [输出映射](../../packages/video-core/src/providers/kling.ts)

## 4. Mapper Registry

Web 和 Worker 从同一目录构造 `MapperRegistry`。`ModelRegistry` 在模型注册时检查输入和输出键、支持模式、模型能力、默认参数、图片策略、成本规则与零售配置。生产模型必须配置执行入口。本地 Mock 路由显式标记 `simulation`。快照保存具体键，恢复时按保存的版本查找。离线测试另注册了一对采用不同 JSON 字段的 Mapper，通过同一个 Fal 适配器完成提交和结果读取。[注册目录](../../packages/video-core/src/mapper-catalog.ts) · [模型注册](../../packages/video-core/src/model-registry.ts) · [扩展模型测试](../../packages/video-core/test/fal.test.ts)

## 5. Standard / Pro 配置

| 项目 | Kling 2.5 Turbo Standard | Kling 2.5 Turbo Pro |
| --- | --- | --- |
| ProviderModel ID | `fal-kling-25-turbo-standard-i2v` | `fal-kling-25-turbo-pro-i2v` |
| fal endpoint 前缀 `fal-ai/kling-video/v2.5-turbo/` | `standard/image-to-video` | `pro/image-to-video` |
| 输入键 / 输出键 | `kling25-i2v-v1` / `fal-video-file-v1` | 同左 |
| 模型声明的输入图片限制 | 至少 300 × 300，宽高比 0.4–2.5，最多 10,485,760 字节，读取超时 20 秒 | `image_url` 的 Schema 未列出对应尺寸、比例和大小 |
| 当前用途 | Night Walk 白名单测试 | 默认关闭，在 HTTP fixture 中验收 |

两个官方 Schema 均要求 `prompt`、`image_url`，时长为字符串 `"5"` 或 `"10"`，默认 `"5"`。正、负提示词最多各 2500 个 Unicode 码点。`cfg_scale` 的范围为 0–1，默认 0.5；负面提示的默认值为 `blur, distort, and low quality`。服务端要求 `enable_safety_checker` 为 `true`。Pro 另有可选尾帧字段，本阶段的单图请求只发送首图。[Standard OpenAPI](https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai%2Fkling-video%2Fv2.5-turbo%2Fstandard%2Fimage-to-video) · [Pro OpenAPI](https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai%2Fkling-video%2Fv2.5-turbo%2Fpro%2Fimage-to-video)

## 6. Asset Schema 和迁移

`0006_input_asset_management.sql` 升级现有 `video_assets`。私有用户素材有 `user_id`，平台参考图、参考视频和预览图有 `template_id`。类型覆盖用户图像 `image`、用户视频 `reference_video`、用户音频 `input_audio`、模板参考图和视频 `template_reference_*`、生成视频 `output_video`、预览图 `preview_image`，并兼容原有 Mock fixture。平台公开预览继续使用既有模板展示入口。

迁移保留 ID、对象键、校验和、状态、到期时间及任务外键，新增可空 `width`、`height`、`duration_ms` 和清理索引。迁移在 D1 单笔事务中复制并重建资产表，恢复复合唯一索引后回填原行。历史图片首次用于新任务或首次提交时，根据原 R2 字节、长度和 SHA-256 补录尺寸。迁移不会猜测历史尺寸或时长。本地测试预置了同时引用输入和输出的历史任务，升级后 `foreign_key_check` 返回零行。云端应用需要单独安排。[迁移 SQL](../../drizzle/0006_input_asset_management.sql) · [D1 升级测试](../../workers/video-worker/test/engine-roundtrip.test.mjs)

## 7. 用户图片上传

原 SingleImageGenerator 通过 `POST /api/video/assets?template=night-walk` 上传。服务端检查会话、同源请求、测试权限和模板，然后限量读取实际字节，校验声明 MIME、容器、宽高和像素数。平台选择静态 JPEG、PNG、WebP，每张最多 **10 MiB、每边 8192 像素、总计 2400 万像素**。上传和新任务解析都取平台、模型、模板三者限制的交集。PNG 另外检查块校验和与解压扫描行，按尺寸限制解压，避免一次展开整图。

服务端生成 `img_<UUID>`、`private/inputs/<assetId>` 和 SHA-256。先写 15 分钟有效的 `pending` 记录，再条件写私有 R2，确认后发布为 `available`，只向客户端返回 `assetId`。写入或发布中断会补偿删除。进程崩溃留下的预留记录和暂时删除失败的对象由 Cron 继续处理。[上传接口](../../server/api/video/assets/index.post.ts) · [图片生命周期](../../packages/data/src/video/images.ts)

## 8. Provider Asset URL

Worker 在首次提交前检查已绑定的所有者、资产 ID 和 R2 内容完整性，再由 `AssetUrlResolver` 签发 HTTPS URL。HMAC-SHA256 绑定 origin、资产、任务和过期时间，使用恒时比较，只允许 `GET` 和 `HEAD`。链接有效 **2 小时**，覆盖配置的一小时排队启动窗口和 90 分钟任务时限。每次读取还检查任务状态和所有权，返回 `private, no-store`。快照通过内部 ID 引用输入图片，完整签名 URL 只出现在临时提交载荷中。

新的提交尝试可重新签名。已受理时沿用原 Request ID 查询，输入读取失败按上游事实结算。若提交结果不明，保留预算和积分记录并进入复核，避免重复付费。测试覆盖 R2 缺失时零提交、受理后读取失败只提交一次、签名过期和修改资产或任务后拒绝读取。[Worker 签名和读取](../../workers/video-worker/src/input-media.ts) · [提交前检查](../../workers/video-worker/src/generation-runner.ts)

## 9. 模板输入解析

服务端先按会话加载可用图片。Template Core 校验发布状态或已授权的 Preview、唯一 ProviderModel、图片 ID 和所有者，编译私有提示词，然后将模型默认参数与模板私有配置合并。当前用户字段白名单只有 `imageAssetId`。模板配置若与安全开关或模型值域冲突，解析失败。解析器调用 Input Mapper 预检并冻结快照，服务端 Pricing Engine 从该快照计算估算成本。任务创建直接持久化该快照，Worker 在提交时只替换临时访问信息。[Template Resolver](../../packages/template-core/src/resolver.ts) · [服务端模板与报价](../../server/templates/engine.ts)

## 10. 计费和执行一致性

`routeSnapshot.input.parameters.durationSeconds` 是供应商成本和 fal `duration` 的共同来源。预订时对比模板身份、标准输入与核定估算，Worker 提交前再次按原成本规则核对预订金额。D1 在同一事务内预订预算、检查图片、扣 Credits 和写入 Outbox。

| 项目内成本快照 | 5 秒 | 10 秒 |
| --- | ---: | ---: |
| Standard，42,000 微美元/秒 | 210,000 微美元 | 420,000 微美元 |
| Pro，70,000 微美元/秒 | 350,000 微美元 | 700,000 微美元 |

回归用例将私有模板改为 10 秒，解析后修改目录的单价和 `cfg_scale`。旧任务仍预订 420,000 微美元，实际发出的 fixture 请求为 `"10"`，并且使用原来的负面提示和 `cfg_scale`。伪造的 5 秒估算在扣款前被拒绝。零售报价继续走原模板规则。[计费函数](../../packages/video-core/src/pricing.ts) · [快照和账本测试](../../packages/data/test/fal-generation.sqlite.test.ts)

## 11. 安全和权限

创建 API 只接收模板 slug 与内部图片 ID。跨用户素材、外部 URL、模型切换、时长、私有提示、安全参数和价格覆盖均会被拒绝。`DELETE /api/video/assets/:id` 需要同源和本人会话，外部用户收到 `404`，活跃引用返回 `409`，完成删除或重复删除返回 `204`。Cron 和手动删除使用同一条带活跃引用条件的撤销语句；预订事务也会重新检查资产状态。已到期图片停止接受新任务，`queued` 到 `storing` 的任务以及 `needs_review` 继续保留输入，待终态后按原保留期清理。

ReelBam 的删除结果覆盖本站 R2 对象和数据库状态。fal 提交设置 `X-Fal-Store-IO: 0`、24 小时生成对象生命周期偏好。fal 单独提供按 Request ID 删除请求载荷和输出 CDN 文件的接口，输入 CDN 文件在其说明中单独处理。下游部署方的日志及副本没有逐任务删除回执。[本站删除接口](../../server/api/video/assets/%5Bid%5D.ts) · [fal 保留策略](https://fal.ai/docs/documentation/model-apis/media-expiration) · [fal 请求删除接口](https://fal.ai/docs/platform-apis/v1/models/requests/payloads)

## 12. 自动化验收

| 本次命令 | 结果 |
| --- | --- |
| `pnpm test:unit` | 173/173 |
| `pnpm test:template` | 98/98 |
| `pnpm test:video` | 35/35 |
| `pnpm test:data` | 148/148 |
| `pnpm test:video-engine` | 65/65 |
| `pnpm test:video-fixture` | 2/2 |
| `pnpm typecheck`、`pnpm typecheck:video`、`pnpm typecheck:video-bindings` | 通过 |
| `pnpm db:check`、`pnpm build` | 通过 |
| `pnpm lint` | 0 个错误。首页 `RevolverStage.client.vue` 有 1 条既有的 `vue/no-v-html` 警告 |

测试按命令记录，各套件有交集。完整 HTTP fixture 经实际 h3 上传和创建接口、本地 D1、Queue、Worker、fal 请求与结果映射、私有 R2 和视频读取。它还覆盖上游只受理一次、下载中断、重启恢复，以及输入删除后仍可访问本人作品。两种 Kling 档位和 5/10 秒均通过适配器 HTTP fixture。另扫描本次构建的 58 个公开文本文件，私有提示词、Mapper 键、fal endpoint 前缀和两个密钥变量名均为零命中。[完整链路](../../workers/video-worker/test/engine-roundtrip.test.mjs) · [Mapper 用例](../../packages/video-core/test/fal.test.ts)

## 13. 已知限制

真实供应商执行仅接通单图到视频，当前用户入口为 Night Walk 的白名单测试。视频、音频、多图和首尾帧还有各自的上传与执行工作。JPEG 与 WebP 做结构和尺寸检查，完整像素解码质量由实际解码器决定。待复核任务会继续占用输入和预算，直至取得终态证据。线上签名域名可达性、fal 实际排队与计费、生成质量和下游保留期仍需验证。

## 14. 下一阶段

在隔离 Preview 应用并复核 `0006` 后，用有权使用的图片进行一次单独授权的 Standard 五秒验证，记录任务 ID、Request ID、计费和输入读取结果。然后用同一条真实产物验收流式下载、MP4 验证、R2 完整性、Range 播放与下载。供应商侧删除回执需要独立验证。[Preview 执行指南](../VIDEO_ENGINE_V01.md)
