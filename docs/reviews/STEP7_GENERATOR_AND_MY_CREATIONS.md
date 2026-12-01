# Step 7 · Generator 与 My Creations 集成验收

2026-12-02，`main` 基线 `f84e588`。本阶段在前六阶段的工作区实现上继续开发。Cinematic Portrait 的产品链路使用本地持久化任务与受控模型响应验收。真实 fal 调用 **0 次**。真实 Clerk OAuth、供应商成片及画质仍待隔离 Preview 验收。

## 1. 前六阶段审计

| 已有能力 | 本阶段复用方式 |
| --- | --- |
| Provider / Model 注册、模型计价与 fal 队列适配（Steps 1–3） | 继续从独立模板解析固定 ProviderModel。任务预订时冻结执行及零售快照。浏览器仅使用 ReelBam API。 |
| Mapper 与 Input Asset（Step 4） | 复用上传字节校验、维度及体积限制、私有 R2、保留期和所有权检查。增加可恢复的已上传草稿读取。 |
| Remote Output 与 R2（Step 5） | 复用 Queue、Outbox、租约、按原请求恢复、MP4 转存、私有流式播放、Range 和下载。 |
| Cinematic Portrait（Step 6） | 复用 `/templates/cinematic-portrait`、单图生成组件、测试报价和预览访问规则。模板当前展示标为 *Reference photo* 的静态参考图。独立 H1、canonical、OG 和结构化数据来自模板目录。 |

前六阶段的实际模型 Smoke、成本与画质状态见 [Step 6 记录](STEP6_CINEMATIC_PORTRAIT.md)。

## 2. 修改及新增文件

以下为 Step 7 涉及的文件。路径相对于仓库根目录。

| 范围 | 文件 |
| --- | --- |
| 模板与生成业务 | `app/components/template/Landing.vue`、`app/composables/useTemplateVideo.ts`、`app/composables/useVideoPhoto.ts`、`app/composables/useCreationTask.ts`、`app/composables/useVideoCredits.ts`、`app/utils/video-draft.ts`、`app/utils/creation-analytics.ts`、`shared/creation.ts`、`shared/template-view.ts` |
| 可复用单图组件 | `app/components/generator/single-image/` 下的 `SingleImageGenerator.vue`、`ImageUploader.vue`、`GenerationActions.vue`、`GenerationStatus.vue`、`GenerationResult.vue`、`TemplatePreview.vue`、`types.ts` |
| 登录、导航与作品库 | `app/composables/useLoginModal.ts`、`app/components/auth/Actions.vue`、`app/components/auth/ClerkActions.client.vue`、`app/components/auth/LoginModal.vue`、`app/layouts/default.vue`、`app/pages/my-creations.vue`、`app/components/creation/Entry.vue` |
| Web API 与报价 | `server/api/video/access.get.ts`、`server/api/video/assets/index.post.ts`、`server/api/video/assets/[id].ts`、`server/api/video/generations/index.get.ts`、`server/api/video/generations/index.post.ts`、`server/templates/engine.ts`、`server/services/video/create-generation.ts` |
| 数据与 Worker | `packages/data/src/credits/spendable.ts`、`packages/data/src/video/admission.ts`、`packages/data/src/video/creations.ts`、`packages/data/src/video/images.ts`、`packages/data/src/video/engine.ts` |
| 测试与验收 | `nuxt.config.ts`（创作页面三个图标随客户端打包）、`package.json`、`tests/template-video.test.mjs`、`tests/creation-browser.mjs`、`packages/data/test/fal-generation.sqlite.test.ts`、`workers/video-worker/test/engine-roundtrip.test.mjs`、`workers/video-worker/test/local-runtime.mjs`、本报告及[浏览器证据目录](evidence/STEP7_CREATIONS/) |

## 3–14. 用户创作链路

| 验收项 | 实现与行为 |
| --- | --- |
| 3 · SingleImageGenerator | 独立模板页将配置、会话、图片、作品和交互传给同一个生成组件。Cinematic Portrait 沿用左侧预览、右侧创作操作和移动端单栏。正式模板页面全部读应用接口。 |
| 4 · 图片上传 | 先在浏览器检查 MIME、大小、非空及能否解码，展示缩略图、文件名、像素和大小。授权用户点击 **Upload image** 后才上传。上传成功后，预览使用同源、校验所有权的 Asset 地址。输入变更会中止旧上传并使旧校验结果失效。失败可重传，服务端拒绝尺寸时提供真实限制。移除选图只重置表单。浏览器释放已替换的临时预览地址，并在卸载时清理。 |
| 5 · 登录与草稿 | 首页登录完成回 `/templates`，模板和 Pricing 保留安全回跳地址。弹窗内登录保留内存选图。访客已选图并打开登录时，浏览器可将文件存入同源 IndexedDB，用本标签页的随机引用恢复，有效期 15 分钟。恢复、移除、替换时删除，过期文件在页面打开期间或后续访问时清理。浏览器关闭期间，物理清理可能延后至下次访问。存储受限或过期时提示重选。已上传草稿按账户及模板保存内部 ID 和文件摘要，恢复时发送所有者认证的 HEAD。 |
| 6 · 商业入口与测试 | 橙色 **Generate once** 优先展示 USD 1.99。深色 **Generate with credits** 展示 13 Credits 和账户余额。正式购买关闭。测试账户看到单独的 **Test generation · 13 Credits**。可消费测试额度只来自有效的 `video-test:` 促销授予。访问接口还检查真实生成开关、白名单、Worker 就绪情况、启用模型、并发与预算。 |
| 7 · Generation API | 上传取得 `assetId`，创建请求体只含 `templateSlug`、`imageAssetId`。提交前刷新服务端报价，将服务端签发的报价标记通过 `If-Match` 随 `Idempotency-Key` 发送。报价过期时服务端在扣费前返回 412。重放已受理的请求返回原任务。原子预订继续完成最终权限、预算、Asset 所有权和 Ledger 校验。 |
| 8 · 状态与轮询 | 准备请求、已排队、生成中、保存中、已完成、失败、正在恢复与等待复核各有明确文案。`submission_unknown` 显示 Recovering，`storing` 显示 Saving。只有 R2 对象的类型、大小、摘要和数据库关联验证成功才提供播放与下载。按账户和具体任务共享查询，通常每 4 秒，复核每 30 秒，网络异常最多退避至 60 秒。隐藏标签暂停调度，重新可见或网络恢复后同步，终态停止。 |
| 9 · 刷新及离开 | 模板页和作品详情使用 `?creation=<Task ID>`。按 ID 和所有者读取，模板页还验证 slug。服务端任务脱离页面继续执行。响应丢失时用已保存的原键查询。页面打开、登录、刷新及 Recover existing request 只恢复状态。用户再次确认同一请求才可原键重发。 |
| 10 · 结果与再次创作 | **Your reel** 播放私有同源媒体，支持原生暂停、拖动、静音和全屏。可切回参考图或模板示例。下载使用带会话 Cookie 的普通链接与服务器流，浏览器无需自定义 Bearer Header 或将整段视频装入脚本内存。**Create again** 重置表单并重新询价。旧任务保存在作品库。 |
| 11 · My Creations | All / In progress / Completed / Failed 使用服务端筛选及 `(createdAt, id)` 倒序游标。每页最多 20 条。缺失媒体的已登记任务显示待复核。筛选页以游标限制每次读库与 R2 校验量，稀疏页可继续加载。作品卡片先展示中性占位，用户播放时才挂载一个视频。详情显示当前作品、创建时间、状态、实测媒体规格、下载和对应模板。另有会话加载、登录、空库、筛选无匹配、加载失败和分页重试状态。 |
| 12 · 余额 | Header、模板和作品库统一使用 `/api/me` 返回的 Ledger 余额。按账户隔离和合并并发余额查询，在登录、重新进入、创建受理和终态反馈后刷新。测试按钮额外核验可消费的测试授予。 |
| 13 · 失败与权益 | 客户端区分无效输入、上传失败、余额不足、模型不可用、内容安全、生成失败、输出处理、网络异常和恢复中。作品 DTO 读取已完成的 `consume` 和 `return` Ledger 操作。返还额采用 `spendableQuantity`。全额、部分、零和未经确认的返还各有独立文案。复核或网络失败可检查原任务，一次新生成仍需单独确认。 |
| 14 · Analytics | 沿用 GA4 入口记录模板访问、上传开始/成功/失败、生成请求、结果查看、下载点击、再次创作及作品库访问。受理、完成及失败由服务端在实际提交或结算后写结构化事件，刷新页面不会重发终态事件。当前创作事件携带 `test_mode: true`。下载点击由页面记录，验收工具另行校验实际下载字节和哈希。 |

## 15. 权限及隐私验证

- 匿名任务与私有媒体请求返回 401。其他账户访问 Task、输出 Asset 和输入草稿时返回 404，查询相同幂等键也不能获得别人的任务。普通账户绕过页面提交被服务端拒绝。
- 申请、扣费与转存继续使用既有账本和队列。测试覆盖重复键、键与输入冲突、额度不足、报价变动、模型或价格字段注入、表单换图以及退出或切换账户后的迟到响应。
- 生成事件只接收预定义元数据。图片、视频、私有 Prompt 和临时签名地址留在既有私有链路中。模板 canonical、OG 和 JSON-LD 使用公开模板数据，浏览器验收检查了带 Task ID 的 URL 与页面 head。

## 16–18. 响应式、自动化和真实浏览器验收

浏览器加载仓库的 Nuxt 生产构建。Playwright 驱动本机 Chrome，测试夹具提供隔离的会话 Cookie 和对应的页面会话状态。`/api/me` 测试响应从同一份本地 Ledger 读取余额。上传、报价、创建、查询、资产流和下载执行实际 h3 路由。D1、Queue、R2 和 Video Worker 都在 Miniflare / workerd 中运行。模型的 HTTP 提交、状态、结果和 CDN 响应全部受控。每个视口有独立数据库和桶，测试脚本可以从零重跑。

本阶段的浏览器、命令与检查结果见本节随附的[验收记录](evidence/STEP7_CREATIONS/checks.json)。媒体 fixture 的规格是 **160 × 90、1 秒、1,932 字节**。原生播放器拖至 **0.7 秒**，私有媒体端点返回 **206**，下载文件的 SHA-256 为 `665cc61f99b795554a96a73f9b7e3a6c61c91874501111f6c1d874076f6c4e29`。

- 桌面与移动均覆盖访客选图、登录跳转后的草稿、单独上传、上传失败重试、刷新已上传草稿、创建、状态查询断网与恢复、保存期间离开模板、从作品库进入详情、后台完成、按需播放、下载和 Create again。对内容安全拒绝，页面和账本均确认返还。
- 桌面扩展用例覆盖同模板多个成功任务、切换播放、23 条记录的分页失败重试，以及已保存输出临时不可读时重新检查原任务。三个视口均验证了上传、成片和失败提示中的输入图可以解码。平板与手机使用触控视口，系统相册保存和 Safari 交互仍待真机验收。
- 截图包含[桌面模板入口](evidence/STEP7_CREATIONS/desktop-entry.png)、[桌面作品库](evidence/STEP7_CREATIONS/desktop-library.png)、[平板上传](evidence/STEP7_CREATIONS/tablet-upload.png)、[移动端结果](evidence/STEP7_CREATIONS/mobile-result.png)和[移动端返还](evidence/STEP7_CREATIONS/mobile-failure.png)。截图中的实心输入图与短片均为合成测试素材。

| 检查 | 结果 |
| --- | --- |
| `test:unit`、`test:template`、`test:video` | 分别通过 182、99、35 项 |
| `test:data`、`test:video-engine`、`test:video-fixture` | 分别通过 155、72、2 项 |
| `test:video-browser`、`test:creation-browser` | 媒体回归 2/2，产品流程 3/3。Chrome 158.0.8127.37，视口为 1440 × 900、900 × 1180、390 × 844 |
| 类型、数据库和构建 | Nuxt 与视频 TypeScript、Worker 绑定、Drizzle 迁移一致性、Nuxt 构建、Web 与 Video Worker 的 Preview dry-run 均通过 |
| Lint 与差异检查 | ESLint 0 错误，首页 `RevolverStage.client.vue` 保留 1 条既有 `vue/no-v-html` 警告。`git diff --check` 通过 |

复现产品验收需要项目依赖、支持 H.264 的本机 Chrome 和 Playwright。本次使用 Playwright 1.62.1。模块独立安装时，将 `REELBAM_PLAYWRIGHT` 设为其模块目录的绝对路径。`REELBAM_BROWSER_EVIDENCE` 指定截图目录。

```sh
pnpm build
REELBAM_BROWSER_EVIDENCE=docs/reviews/evidence/STEP7_CREATIONS pnpm test:creation-browser
```

## 19. 待验收事项与开发记录

- 本地进程及检查到的项目环境文件缺少 `FAL_KEY`。远端 Preview Secret 待核验，送模照片及单次推理预算待授权。真实 Request ID、成片、供应商账单和画质仍待验收。
- D1 已存媒体规格会随作品返回。历史或新成片缺少实测字段时先留空，播放器解码后在当前视图补充尺寸与时长。模板要求的五秒不会写入成片规格。
- 开发期间修正了测试额度的来源前缀匹配，并在预订时校验报价。隔离浏览器复测后，将播放、下载及影片图标打进客户端。截图复核还发现任务切换会提前释放本地预览地址，现已改用上传后的私有 Asset，并为图片解码增加浏览器回归断言。
- 仓库中未发现 `AGENTS.md`。开发 Token 用量已单独留存于本地验收记录。

## 20. Step 8 前置条件

在隔离 Preview 配置有效 Clerk 会话、测试额度、预算、fal 凭证及公网签名输入路由。取得照片授权和单次支出确认后，执行一次真实生成，保留同一任务核对刷新、跨页恢复、播放、下载、实际扣费及成片画质。公开展示模板效果还需授权示例素材。[真实 Smoke 指南](../CINEMATIC_PORTRAIT_SMOKE.md)
