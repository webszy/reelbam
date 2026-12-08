# 新增一个单图视频模板

Cinematic Portrait v1 是一个配置示例。它把一张用户图片交给一个固定的 ProviderModel。下一张使用同一模型、同一输入结构的模板可以复用上传接口、映射器、队列、账本和存储。以下路径均相对于仓库根目录。

公开模板允许访客在浏览器预览本地图片。选图后的 Generate 打开现有 Clerk 弹窗，模板通过 15 分钟的 IndexedDB 草稿跨回跳恢复图片。登录后重新读取个人余额和模板资格，用户可显式上传，也可在确认生成时提交已选图片。单次权益与模板版本、模型和解析参数绑定。变更配置前应清点尚未消费的订单，并为已付款用户准备原版本执行或人工处理。圣诞模板的时长及模型参数来自模板定义。

从模板发起的单次购买和 Credits 充值都使用订单快照中的 slug 回跳。通用支付结果弹框使用该模板的公开封面、名称和订单冻结的生成规格。用户照片按账户、模板和订单恢复到生成器。回到模板后，页面按当前账户查单。普通访问通过 Step 02 显示服务端统计的可用次数。缺少照片时，Generate now 保留已付款文案并禁用。用户选好有效照片并主动确认后，使用订单权益生成。已有任务优先提供查看或恢复入口，失败后重新查询权益。右侧 Credits 独立报价和扣费。本地关闭真实生成后，可以从模板完成 Stripe 测试付款并查看剩余次数。[支付验收](STRIPE_LOCAL_TEST.md)

| 项目 | 修改位置与验收方式 |
| --- | --- |
| 1. ID 与 Slug | 在公开目录增加稳定、唯一的 `id` 和 URL 友好的 `slug`。私有配置的 `templateId`、`slug` 与之逐字一致，`templateVersion` 从 1 起。动态路由自动提供 `/templates/{slug}`。Cinematic Portrait 的两项标识都是 `cinematic-portrait`。[公开目录](../shared/templates.ts) · [私有定义](../server/templates/private.ts) |
| 2. 模型绑定 | 私有配置指定一个 `providerModelId`、与其对应的 `modelId` 和 `generationMode: 'image-to-video'`。本例使用 `fal-kling-25-turbo-standard-i2v`、`kling-2.5-turbo-standard`。注册表决定 endpoint 及映射器版本。[模型注册表](../packages/video-core/src/fal-catalog.ts) · [模板解析](../server/templates/engine.ts) |
| 3. 私有 Prompt | 在私有配置的 `prompt` 写动作和主体保持目标，在 `privateParams.negative_prompt` 写需要抑制的瑕疵。修改影响成片的内容时递增 `templateVersion`。回归检查公开页面、作品 API 和客户端构建产物，确认用户只获得展示数据。[私有定义](../server/templates/private.ts) · [公开数据回归](../shared/template-catalog.test.ts) |
| 4. 固定参数 | 本例的 `defaultParameters` 为 5 秒、`resolution: 'model-default'`，`privateParams` 固定 `cfg_scale: 0.5` 和 `enable_safety_checker: true`。公开 `generationOptions.duration` 与实际时长设置对齐。Kling Mapper 将时长转成 `"5"`，分辨率及宽高比由模型决定。用模板解析和 Worker 请求断言核对新增配置。[Kling Mapper](../packages/video-core/src/providers/kling.ts) · [官方 Schema](https://fal.ai/models/fal-ai/kling-video/v2.5-turbo/standard/image-to-video/api) |
| 5. 图片要求 | `inputFields` 声明一个必填的 `imageAssetId`，类型为 `image-asset`。需要更严约束时设置私有 `imageLimits`。最终边界取平台、模型、模板限制的交集，并在服务端验证文件内容和所有者。公开填写对象、清晰度和采光建议。用有效、无效及跨账户素材回归。[限制解析](../packages/video-core/src/input-image.ts) · [Asset 管理](../packages/data/src/video/images.ts) |
| 6. 供应商成本 | 使用绑定 ProviderModel 的 `execution.costRule`，同一路由的多个模板共用这条规则。核实官方价格后记录币种、计费单位、整数 micro USD 单价、版本和日期。用 `estimateSnapshotCost` 校验模型实际接收的时长。Standard 当前规则为每秒 42,000 micro USD。[成本注册](../packages/video-core/src/fal-catalog.ts) · [估算器](../packages/video-core/src/pricing.ts) |
| 7. 模板售价 | 模板用 `pricing.singleGeneration.productKey` 选择商品，页面和服务端均从商品目录取得实际现金售价。当前模板共用 `generate_once`。Credits 报价由路由默认值和模板的 `retail.override.creditCost` 解析，本例为 13 Credits。调整 Credits 报价时递增 `pricing.revision`。[商品目录](../shared/billing-catalog.ts) · [报价快照](../server/templates/engine.ts) |
| 8. 真实示例视频 | 先用有明确生成授权的图片走一次 Preview 正常任务，保存 Request ID、私有作品和实测媒体信息。另取得公开展示该照片、人物及成片的授权，再制作平台持有的海报和公开示例文件。审核后填写 `posterUrl`、`previewVideoUrl`、实测 `previewDurationSeconds` 和 `previewUploadDate`。等待审核时可用已获展示权的参考图并将视频字段置为 `null`。[单次测试指南](CINEMATIC_PORTRAIT_SMOKE.md) |
| 9. 质量测试 | 从 ReelBam 下载成片，以 `ffprobe` 测量真实尺寸、宽高比、时长、编码和音轨。对照输入，逐项观看身份和服装、脸部形变、眨眼与呼吸、背景、照明及闪烁。记录具体时间点，分别给出工程、画质和商业发布结论。[报告字段与取证方法](CINEMATIC_PORTRAIT_SMOKE.md#对账和媒体验收) |
| 10. 测试与发布 | 开始使用 `status: 'preview'`、`featured: false`，在隔离的 Preview 配置测试账户、预算和两端开关。QA 时验证访客、跨用户和超限请求均被服务端拒绝。正式发布需单独验收和批准，再变更 `status` 与发布日。当前服务端生成入口仍要求测试账户，支付另有开关。[服务端权限](../server/utils/video-access.ts) · [预订与预算](../packages/data/src/video/admission.ts) |
| 11. SEO | 每页设置单一搜索意图、独立 `seoTitle`、`seoDescription`、H1、海报和 FAQ。核对 canonical `/templates/{slug}`。Preview 页输出 `noindex, nofollow`，只将正式发布并批准索引的模板加入正式 sitemap。真实示例的 URL、缩略图、实测时长和日期齐备才输出 `VideoObject`。[页面元数据](../app/pages/templates/%5Bslug%5D.vue) · [结构化数据](../shared/template-seo.ts) |
| 12. 首页素材 | 目录枚举所有已发布模板，以及具有 `previewVideoUrl` 的 Preview 模板，首页进一步筛选 `featured`。仅在批准公开示例后设置其 URL，在批准首页展示后才设置 `featured: true`。按需提供 `posterSrcset` 和 `TEMPLATE_WHEEL_THEMES[id]`，检查卡片直达正确模板及响应式海报的实际加载。[公开目录与精选筛选](../shared/templates.ts) · [首页影片](../app/utils/exhibition-films.ts) |

输入传输能力由私有 ProviderModel 声明。Kling Standard 的路由 revision 3 支持本地 `base64`，缺少声明的历史快照或 Pro 在此模式下会被拒绝。模板只接收 Asset ID。新增模板时用 HTTP fixture 对照两种输入的固定模型参数。[首次本地生成](LOCAL_REAL_VIDEO_GENERATION.md)

圣诞模板使用 `christmas-snow-effect` 作为公开与私有 ID，`shortName` 供卡片使用。独立封面位于 `public/assets/templates/christmas-snow-effect/poster.jpg`。审核样片后将 MP4 放在同目录并填写第 8 项字段。

本机免登录测试共用模板的私有参数、模型与成本规则，服务端为开发访客冻结 0 Credits 报价。正式目录维护模板零售价。配置及单次真实推理流程见[本机测试指南](LOCAL_REAL_VIDEO_GENERATION.md)。

本地可运行 `pnpm test:template`、`pnpm test:unit`、`pnpm test:video-engine`。在 `workers/video-worker/test/engine-roundtrip.test.mjs` 已有的模板参数表中加入新配置，令公开 API、请求映射、扣费、恢复和私有成片路径一并经过本地回归。带系统 Chrome 与 Playwright 的环境再运行 `pnpm test:video-browser`。[端到端用例](../workers/video-worker/test/engine-roundtrip.test.mjs)

模板生成页在 `shared/template-view.ts` 合并模板问答与 [公共 FAQ](../shared/template-faq.ts)。每条问答使用固定 ID，同一份问答数据用于服务端页面和 FAQ 结构化数据。上传提示的 Learn more 指向本页 `#faq-uploaded-photos`。仅本地预览图片的概念页沿用本地处理提示。

## 尚未接入的模型

1. 从供应商官方 Schema 核对上游身份、输入、时长、能力、排队状态及输出形态，记录版本和核价日期。
2. 在 Video Core 登记逻辑模型与唯一的 `providerModelId` 执行入口，配置 Adapter 版本、可用开关、整数成本规则和独立零售默认值。已有供应商复用其 Adapter。
3. 为实际差异实现或复用带版本号的 Mapper，测试有效输入、拒绝参数、输出映射、旧路由快照回放以及成本估算。保留旧版本直到在途任务结清。
4. 使用 HTTP fixture 验证拒绝、未知受理、原 Request ID 查询、转存和权限。获准使用指定素材和预算后，在隔离 Preview 实测模型，核对账单、成片、画质和权利。
5. 再按本指南的同模型路径增加模板配置，冻结模板版本与售价，完成模板级验收后单独批准发布。新增模板沿用现有独立页面、生成器和一次生成流程。[模型和映射器](../packages/video-core/src/mapper-catalog.ts) · [单次真实验收](CINEMATIC_PORTRAIT_SMOKE.md)
