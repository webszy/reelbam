# ReelBam Step 7.5 工程基线验收

**ReelBam Video Generation Baseline v0.1 — Engineering Ready / Real Smoke Test Pending**

2026-12-02，北京时间。默认生产构建、Preview 构建、本地 D1 迁移、双 Worker、账本恢复和三种屏宽的 Chrome 回归通过。真实 fal.ai 提交为 **0 次**。下方金额、视频及供应商状态均来自本地测试。[结构化验收记录](evidence/STEP7_5/results.json) · [真实推理验收记录](evidence/STEP6_CINEMATIC_PORTRAIT/real-smoke.json)

## 1. 整理前的项目状态

开始时 `main` 工作树干净，与本地 `origin/main` 引用一致。仓库已有两个 Preview 模板、四个领域包、Nuxt Web Worker、独立 Video Worker、Clerk、Creem、D1、Queue 和私有 R2。审计涵盖根配置、环境示例、TypeScript 项目、包导出、文件路由、Drizzle 与 Step 4–7 的验收材料。整理前从 HEAD 单独展开源码，实跑八组测试、类型检查、构建及两个 Preview dry-run。起点有 559 次测试通过，lint 有一条旧舞台的 `v-html` 告警。[Step 4](STEP4_MODEL_MAPPERS_AND_INPUT_ASSETS.md) · [Step 5](STEP5_REMOTE_VIDEO_OUTPUT.md) · [Step 6](STEP6_CINEMATIC_PORTRAIT.md) · [Step 7](STEP7_GENERATOR_AND_MY_CREATIONS.md)

## 2. 基准 Commit SHA

父提交为 `e31e4258def3f17c6265f8bb7a2cca6a9c2a1354`，标题为 `fix(video): harden generation recovery and media delivery`。本报告描述该提交上的本地未提交修改。可用 `git status --short` 查看新增文件，以 `git diff` 对照已跟踪文件的差异。结果 JSON 的 `workingTreeFingerprint` 记录本次工作树的文件数、SHA-256 和复核算法，计算时排除该 JSON 自身。[版本指纹](evidence/STEP7_5/results.json)

## 3. 架构审计结果

上线脚本缺少数据库迁移门槛。创建端允许省略 `If-Match`。人工复核混合了并发与成本占用。作品列表把单个对象的读取错误传播到整页。概念页和真实生成共享业务容器，开发模拟器也进入默认构建。进度文档首页仍显示 P2.4。各项处置与验收列于下文。

| 盘点口径 | 整理前 | 整理后 |
| --- | ---: | ---: |
| Nuxt 页面源文件 | 11 | 11，其中 1 个仅供开发或显式 Preview 构建 |
| `.vue` 组件 | 31 | 31，移除旧舞台，新增真实模板业务容器 |
| `app/composables` | 7 | 7 |
| 业务 HTTP handler 源文件 | 16 | 16，实际支持 19 个方法与路径组合 |
| `server/services` 业务源文件 | 4 | 9 |
| 四包及应用生产源码中直接跨边界引用 `packages/*/src` 的相对导入 | 113 处，分布于 43 个文件 | 0 |

全部页面、组件、composable、handler 文件名、服务差异和工作区依赖可在结果文件的 `inventory` 中逐项对照。静态导入分析覆盖 `.vue` 脚本、`.ts` 与 `.mjs`，Nuxt 自动导入、CSS URL、静态资源、文件路由和 Worker 入口另经源码、构建与浏览器检查。[盘点与计数](evidence/STEP7_5/results.json)

## 4. 整理后的目录结构

```text
app/                     pages · components · composables · utils · plugins · assets
server/                  api · services/{video,billing} · templates · database · runtime · utils
shared/                  公开模板、作品、商品、零售价和 SEO
packages/                video-contracts · video-core · template-core · data
workers/video-worker/    src · test · fixtures · 独立 Wrangler 配置
database/                目录种子、渠道配置及测试 Credits 示例
drizzle/                 SQL · meta 下的 snapshots 和 journal
scripts/ · tests/        开发与运维入口、跨层及浏览器回归
public/                  品牌、字体、展览素材及公开模板示例
docs/                    当前规范、阶段报告与历史证据
```

Nuxt、TypeScript、workspace 与 Web Worker 配置位于根目录。品牌源文件 `ReelBam-Logo-Kit/` 和 Clerk 补丁 `patches/` 保留。[完整模块职责](../REELBAM_ARCHITECTURE.md#目录和依赖)

## 5. 模块职责及依赖

`app` 使用公开 DTO 和同源 API，`server` 处理身份、HTTP 和应用服务。`video-contracts` 的公开入口包含零售价类型，内部入口提供执行快照。`video-core` 实现 Provider、Mapper、确定性路由、成本与状态机。`template-core` 使用合同与内核编译单步模板。`data` 持有唯一 Schema、Ledger、预算及需要同一 D1 事务的状态推进。Video Worker 负责外部 I/O、Queue、DLQ、Cron、轮询和私有成片写入。

静态导入图在整理后覆盖 178 个运行源码文件、549 条已解析依赖边。Provider 与 Mapper 有一处包含类型导入的环，类型擦除后没有运行时环。`shared` 的公开模板视图类型已移出 Vue 组件目录。成本与私有执行合同留在服务端。[架构约定](../../AGENTS.md) · [工作区包](../../packages)

## 6. 删除的代码及依据

| 删除项 | 判断依据与对应回归 |
| --- | --- |
| `home/RevolverStage.client.vue`、原始 `home.html`、`html-raw.d.ts`、`public/revolver/fixes.js`、专属 CSS 和全局样式中的舞台规则 | 首页实际挂载 `HomeFilmGallery`。核对 Nuxt 引用、动态加载、原始 HTML 注入、脚本及样式入口后，旧舞台无产品入口。Chrome 实跑全部展位与导航。 |
| 旧舞台样式和 HTML 专用的 13 个 WOFF2、6 张背景 JPG | 逐项核对 CSS、字体 URL、首页、模板注册、已知静态媒体路径和 fixture。现用品牌字体、展览素材、模板预览和开发模拟器媒体均保留。 |
| `markOutboxDelivered`、`markDispatchStarted`、`saveUnknownAttempt`、`closeAttemptRejected`、`rememberOutputObject`、`bumpPollCount` | 六个独立持久化包装函数没有运行、维护、导出入口调用或测试调用。实际 Worker 使用带状态、租约与 Outbox 的批次写入。重启、丢失回复及重复投递测试通过。 |

`GET /api/cards` 已是公开合同。Text-to-Video 的合同、旧快照、开发 Provider、测试 fixture 与实付订单回调各有现存用途，继续保留。其余历史公开媒体可能有独立书签或展示权记录，归属不明的文件留作后续核对。[首页组件](../../app/components/home/FilmGallery.vue) · [持久化](../../packages/data/src/video/durable.ts)

## 7. 正式页面及概念入口

`/`、`/templates`、`/templates/{slug}`、`/pricing`、`/login`、`/my-creations` 及三个法律页面保持可达。Pricing 补充独立 canonical，带订单参数时禁止索引。`/demo_templates?template={id}` 有 15 个真实首页入口，保留为标明 Coming soon 的概念书签，可本地选图。已知 ID 正常显示，未知 ID 返回 404。模板详情的稳定 slug 和访问权限沿用原合同。[含定位、权限、索引和产品属性的逐路由清单](../REELBAM_ARCHITECTURE.md#页面与索引)

## 8. 保留的开发预览

默认生产构建排除 `/preview/single-image-generator`，即使运行时打开开关也返回 404。`pnpm build:preview` 纳入该页面，运行时 `NUXT_PUBLIC_GENERATOR_PREVIEW=false` 返回 404，开启时返回 200。页面有 robots meta 和 `X-Robots-Tag`，无正式导航或 sitemap 入口。Chrome 切换完成态时记录到的 POST 数量为零。[Nuxt 构建配置](../../nuxt.config.ts) · [浏览器回归](../../tests/site-browser.mjs)

## 9. Component 调整

`template/Landing` 负责页面布局和说明。`creation/TemplateGenerator` 把实际上传、测试权限、报价、任务和结果接入展示层。两个模板共用 `SingleImageGenerator` 及原有 Header、Preview、Uploader、Actions、Status、Result、Information。`creation/Entry` 继续承担作品展示。概念页只传本地选图状态，模拟器独立提供模拟数据。[真实交互容器](../../app/components/creation/TemplateGenerator.vue) · [展示组件](../../app/components/generator/single-image)

## 10. Composable 和前端状态

`useTemplateVideo` 保留账户与 slug 对应的原请求键、asset ID、报价及恢复流程。412/428 之后重新读取报价并等待点击。`useVideoPhoto` 持有选图、上传和归属，登录草稿进限时 IndexedDB。`useCreationTask` 按账户和任务共享轮询，`useVideoCredits` 共享余额，`useVideoPreview` 和 `useFilmWall` 分别管理媒体及首页交互，`useLoginModal` 管理站内回跳。作品列表以账户、筛选、游标为查询条件。回归覆盖账户切换、迟到响应、任务恢复、并发请求及轮询释放。[状态所有权表](../REELBAM_ARCHITECTURE.md#vue会话和状态所有权) · [状态回归](../../tests/template-video.test.mjs)

## 11. API 调整及兼容性

保留路径、媒体下载参数、响应体和所有者隔离。创建 route 负责会话、同源、请求形状和 HTTP 映射，应用服务处理报价、模板、素材、预订和幂等。账单汇总、分页读取和 Creem 验签后的履约进入 `server/services/billing`。上传流大小保护、HEAD、206、304、416 和私有媒体缓存策略继续生效。对旧调用者的合同变更为新生成请求须传 `If-Match`。[全部 API 与状态码](../API_REFERENCE.md) · [Cloudflare HTTP 适配](../../server/runtime/cloudflare-entry.mjs)

## 12. P0 迁移一致性

当前 journal 有八个迁移，末项为 `0007_output_availability.sql`。`video_assets.output_unavailable` 为非空 INTEGER，历史行默认读取为 0。测试核对 SQL 与 journal 的顺序、snapshot 链和迁移后的实际表列。部署门槛从本次 checkout 的 journal 读取预期历史，同时核对业务所需列的类型、非空及默认值。[预检](../../scripts/check-migrations.mjs) · [迁移与数据回归](../../packages/data/test/migration-shape.test.ts)

## 13. P1 强制确认报价

认证、基本输入校验后，优先查 `(user_id, idempotency_key)`。已受理且模板与图片一致返回原 ID 和 200，同键不同业务输入返回 409。新任务缺确认返回 428，确认不匹配返回 412。报价标记涵盖模板 ID、零售价修订号和实际 Credits。最终用解析出的同一份价格快照和 Credits 数量写入任务及账本。

两个模板的 workerd HTTP 测试验证缺头、过期标记、已受理后无头或旧价重放、输入冲突及权限。原子预订回归验证争夺最后槽位和同键并发时只创建一项任务、只扣一次。前端分别注入 412 和 428，验证刷新报价后只有再次点击才以原键和原素材重试。[提交服务](../../server/services/video/submit-template.ts) · [HTTP 回归](../../workers/video-worker/test/engine-roundtrip.test.mjs)

## 14. P1 人工复核与并发

新增六个运维动作，复用原任务状态机、最新 attempt 租约、Outbox 和 Ledger。未知受理和仅有历史提交意图的记录继续占槽、占预算。已确认上游完成的复核任务可释放槽位。恢复会在同一事务检查容量，沿用原 Request ID 查询或转存。Worker 可在短期输出描述已清理时核验原 R2 成片。过期的清理操作受状态版本保护。

本地 CLI 实跑所有六个动作。容量已满、跨任务或非原样确认值、错误 Request ID、过期版本均被拒绝。确认未受理后重放只返还一次。已受理失败按模拟账单保留 180,000 micro USD。另一项任务确认成片遗失后返还用户权益，仍保留 210,000 micro USD 估算，随后凭模拟账单校为 240,000。重复补账只有一行实际费用。数据库回归另验证待核金额跨 UTC 日保留和原请求恢复。[完整操作与证据要求](../VIDEO_ENGINE_V01.md#人工复核运维) · [状态机及预算回归](../../packages/data/test/fal-generation.sqlite.test.ts)

## 15. P2 My Creations 媒体可用性

R2 返回缺失，或对象类型、大小、哈希与 D1 记录不符时，作品记录为不可用。列表遇到单个 HEAD 临时异常只隐藏该作品的媒体入口，保留其持久标志并继续处理同页其他作品。详情可返回 503 供重试。`In progress` 会复核先前已标记的成片，恢复后撤销标志并移出筛选。首次发现原本正常成片丢失需要 All、Completed 或详情实际读取。使用原有按页候选查询，无全库或全桶扫描。[作品读取](../../packages/data/src/video/creations.ts)

## 16. 数据库迁移与部署验证

| 本地 Wrangler 演练 | 结果 |
| --- | --- |
| 空 D1 应用全部迁移 | 两个 Worker 指向相同库和迁移目录，预检通过。 |
| 只应用到 `0006` | 预检以退出码 1 停止并报告缺少迁移。 |
| 已有人、任务、成片、grant 和交易的 D1 升至 `0007` | 用户、任务及版本、成片 ID、对象键、摘要、13 Credits 余额及流水前后一致。可用性列默认 0，`foreign_key_check` 返回零行，CLI 可读取旧任务。 |
| 本地打包 Preview Web 与 Video Worker | 两个 dry-run 均成功。Preview 使用同一 D1、R2 和主队列，Web 的 `VIDEO_ENGINE` 指向 Preview Video Worker。独立 Worker 还有专属 DLQ 和每分钟 Cron。 |

Web 与 Video Worker 的 Preview、Production 部署脚本均先运行目标预检。预检只读目标 D1，要求迁移名和顺序与当前 checkout 完全一致。生产默认占位不具备部署条件。两次数据库演练及本报告内的 dry-run 均为本地操作。[部署入口](../../package.json) · [复现命令](../../README.md)

## 17. 配置和依赖

检查了三个 Web Wrangler 配置、Video Worker 的默认和 Preview 配置、Nuxt、三项 TypeScript 检查、pnpm 工作区、环境示例。Web 保管 Clerk 和 Creem secrets，Video Worker 保管 fal 和输入签名 secrets。真实推理取决于双端开关、测试账户、测试 Credits、路由及预算。Preview 使用独立绑定，Web UI 模拟器另有构建与运行时开关。

根项目声明四个 `workspace:*` 依赖，`data` 声明对 `video-core` 的依赖。pnpm 11.24.0 冻结锁文件安装通过，锁文件仅增加 15 行 workspace importer。Nuxt、Vue、Clerk、Wrangler 及传递依赖版本沿用父提交。[工作区](../../pnpm-workspace.yaml) · [锁文件](../../pnpm-lock.yaml) · [配置边界](../VIDEO_ENGINE_V01.md#环境素材与恢复)

## 18. 自动化回归

| pnpm 命令 | 整理前通过 | 整理后通过 |
| --- | ---: | ---: |
| `test:unit` | 185 | 187 |
| `test:template` | 99 | 99 |
| `test:video` | 36 | 36 |
| `test:data` | 159 | 165 |
| `test:video-engine` | 72 | 72 |
| `test:video-fixture` | 2 | 2 |
| `test:video-browser` | 2 | 2 |
| `test:creation-browser` | 4 | 7 |
| **套件执行次数，含交叉覆盖** | **559** | **570** |

每组均为零失败、零跳过、零取消。`lint` 从一条告警降至零。`typecheck`、`typecheck:video`、`typecheck:video-bindings`、`db:check`、`build` 全部通过。另行运行 `build:preview` 和 3 项 Preview 站点检查。默认与 Preview Video Worker 的 JS 及 source map 均未包含 Mock Adapter 实现、开发模型目录或合成 MP4 字节。两种 Web 构建的公开文本资产通过私有 Prompt、凭证标记、成本字段、测试账户和签名媒体 URL 扫描。默认构建同时通过开发面板排除检查。[机器可读结果](evidence/STEP7_5/results.json) · [执行入口](../../package.json)

## 19. 浏览器与视觉验收

Chrome 实际点击模板目录、逐项访问 16 个首页展位的目标、核对 SEO/canonical、定价页、登录、作品及三个法律页面。任务书写的是 12 位，父提交实际为 **16 位**。保留了 1 个 Night Walk 入口和 15 个概念书签。两个模板独立 URL 均为 `noindex, nofollow`。单次生成主 CTA 为 `rgb(248, 106, 36)`，旁边的 Credits 次级操作可见。

桌面 1440×900、平板 900×1180、手机 390×844 的生成与作品流程通过。浏览器验证草稿和站内回跳目标、上传、状态、恢复、筛选、账户隔离、播放拖动、206 和下载摘要。fixture 解码为 160×90、1 秒，拖动到 0.7 秒。与 Step 7 同名截图按 RGB 像素比较，桌面及手机首屏均为 **0 个像素差异**。13 张中有 7 张完全一致，其余 6 张各自差异低于 0.2%。[浏览器回归](../../tests/creation-browser.mjs) · [Step 7 对照截图](evidence/STEP7_CREATIONS) · [逐图差异](evidence/STEP7_5/results.json)

## 20. 待验收与已知限制

- 真实 fal.ai 推理、请求级账单、用户照片的成片质量与公开展示权待验收。Night Walk 的公开示例和测试用合成 MP4 都不能作为这次推理的证据。
- Clerk 真实会话与 OAuth 回跳、Creem 实际收款、线上多 isolate 并发、远端 D1 历史和 Cloudflare 实际绑定均待目标环境核实。三份法律页仍为待发布正文。
- `In progress` 对从未被读取发现的成片丢失会有延迟。受理仍不明的任务继续占预算和并发，结案取决于供应商证据。恢复要求任务已持久化原 Request ID。库中缺少可识别 attempt 的异常记录只能检查，须先查明数据来源。
- 浏览器验收隔离了外网。现有 Nuxt Icon 远程加载模式在部分页面产生 Lucide 图标加载提示，在线图标服务可用性需在相应环境检验。

## 21. 当前文档入口

[README](../../README.md) 给出启动和验证命令。开发边界、实际架构、当前进度、API、引擎、模板新增和单次真实推理分别有独立入口。历史架构与进度在各自文件的折叠章节保留，Step 4–7 原始验收记录继续可查。[开发规范](../../AGENTS.md) · [架构](../REELBAM_ARCHITECTURE.md) · [进度](../REELBAM_PROGRESS.md) · [API](../API_REFERENCE.md) · [引擎](../VIDEO_ENGINE_V01.md) · [模板](../VIDEO_TEMPLATE_GUIDE.md) · [Smoke 指南](../CINEMATIC_PORTRAIT_SMOKE.md)

## 22. 工程基线状态

`Engineering Ready / Real Smoke Test Pending`。基线由第 2 节的父提交、本次工作树修改和第 18 节的验证结果共同标识。交付停在本地工作树，未创建提交、Tag、Release，未推送、部署或执行远端迁移。

## 23. 下一张模板的工程路径

**已有模型。** 定下名称、ID、稳定 slug 和单一搜索意图，新增公开展示与私有执行定义，绑定一个 ProviderModel。填写固定参数、图片要求、成本规则来源、售价及报价版本、海报与 SEO。以 Preview 验证解析、报价、权限、离线队列和私有作品。获单次授权后实测，核对账单、质量与展示权，再单独批准发布。

**新模型。** 先核对供应商官方输入、输出和队列 Schema，登记模型能力、ProviderModel、版本和成本，注册或复用 Mapper。验证固定参数、失败及旧快照恢复，随后完成获准的真实模型验收，再走模板路径。本阶段新增商业模板数为零。[可执行配置清单](../VIDEO_TEMPLATE_GUIDE.md) · [真实验收凭据](../CINEMATIC_PORTRAIT_SMOKE.md)
