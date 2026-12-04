# Phase 9.4 · My Creations 与生成历史

**MY_CREATIONS_READY_FOR_MANUAL_TEST**。本次证据来自当前工作树的代码、类型、Schema、迁移文件及 Git 差异。真实账户、D1/R2 数据、浏览器和播放器均待维护者验收。[前序身份验收](PHASE9_1_AUTHENTICATION.md) · [前序权益集成](PHASE9_3_PAYMENT_GENERATION.md)

## A. 实现

- `/my-creations` 与 `?creation={id}` 分别展示列表和单项详情。服务端按当前内部用户读取 `video_generations`。旧任务的标题取预订快照，缺少标题时显示已有 slug，完全缺少快照时显示 **Video creation**。模板改名、换 slug 或下架后仍可读取任务及成片。当前目录只为仍公开的同一模板 ID 提供链接和带有 **Template cover** 标识的封面。无可用封面时使用占位。
- All、Completed、Processing、Failed 共用服务端筛选及游标。页面提供首屏加载、首次无作品、筛选无匹配、读取失败重试和 Load more。重新进入页面从服务器恢复。列表可见时每 6 秒轮到一批最多 20 个已加载的活动任务，失败后退避到最多 60 秒。隐藏页面暂停调度，进入详情释放列表请求。详情和模板使用既有的按所有者与任务键控的监视器。
- 作品卡片只为当前播放项挂载带原生 controls、`playsinline`、`preload="metadata"` 的视频。模板封面按需加载。播放失败时保留卡片和重载入口。点击下载先对同一私有附件做 HEAD，成功后由浏览器下载。服务端继续处理 Range、条件 GET 与安全文件名。
- Generate Once 任务保留 `entitlement_order_id → generation_entitlements.order_id → billing_orders.id`。成功转存时记录消费，明确失败保留原任务和订单引用。Credits 通过任务 ID 追溯 `video_credit_operations` 及对应 grant 流水。两条路径读取同一作品库。播放权限取当前所有者、成功任务与输出，查询不依赖余额或订单的当前支付状态。

## B. 本轮文件

文件路径相对仓库根。表中只列 Phase 9.4 相对开工工作树的修改，删除 0 个文件。

| 文件 | 变更及职责 |
| --- | --- |
| `app/composables/useCreationHistory.ts` | 新增。页面请求、游标、批量轮询、会话失效和旧响应清理。 |
| `app/pages/my-creations.vue` | 修改。页面描述、筛选、加载与空态，列表和详情切换。 |
| `app/components/creation/Entry.vue` | 修改。复用卡片与详情，按历史 ID 找公开模板，按需播放、下载和错误恢复。 |
| `app/composables/useCreationTask.ts` | 修改。详情继续按任务共享监视器，区分自动恢复、人工复核、终态和会话过期。 |
| `shared/creation.ts` | 修改。公开历史字段、状态文案、筛选和基于结算证据的返还提示。 |
| `packages/data/src/video/creations.ts` | 修改。所有者查询、旧快照兼容、资产投影、分页及可用性更新。 |
| `server/api/video/generations/index.get.ts` | 修改。原集合端点接受有界的 `ids`，校验游标和参数组合。 |
| `server/api/video/assets/[id].ts` | 修改。将所有者已验证的媒体缺失或恢复反映到已有可用性列。 |
| `packages/data/test/fal-generation.sqlite.test.ts` | 修改。旧任务、同时间戳分页、两类空态、复核、存储故障与权益历史用例。 |
| `tests/auth-identity.mjs` | 修改。批量读取的身份边界和请求上限用例。 |
| `tests/template-video.test.mjs` | 修改。活动任务分批、终态停轮询、换号迟到响应、会话过期及结算提示用例。 |
| `tests/creation-browser.mjs` | 修改。现有离线浏览器场景的 Processing 和空库文案断言。 |
| `workers/video-worker/test/engine-roundtrip.test.mjs` | 修改。分别断言列表读取登记信息、详情及流媒体检查实时 R2。 |
| `docs/API_REFERENCE.md` | 修改。查询参数、作品公共字段与媒体可用性合同。 |
| `docs/REELBAM_ARCHITECTURE.md` | 修改。任务和列表读取、轮询及组件职责。 |
| `docs/REELBAM_PROGRESS.md` | 修改。当前阶段结论、前置条件与待验项。 |
| `docs/reviews/PHASE9_4_MY_CREATIONS.md` | 新增。本报告及维护者手动验收清单。 |

## C. 实际 API 与数据关联

`GET /api/video/generations` 返回 `{items: Creation[], next: string | null, hasHistory: boolean}`。服务端使用 `videoUser` 解析内部所有者。默认 `filter=all`。`completed` 只选成功且关联可用输出的任务，`in-progress` 对应 UI 的 Processing，`failed` 只选明确失败。SQL 先筛选，再按 `created_at DESC, id DESC` 取最多 21 条，返回前 20 条及末条游标。调用者将 `next` 原样放入 `before`。新增、更晚的记录在重新读取首页时出现。状态在两次请求间改变时，筛选集合也会相应变化。

同一路径的 `ids` 用逗号分隔，每次 1–20 项，每项限 1–128 个字母、数字、下划线或连字符，要求 `filter=all` 且省略 `before`。响应只含该所有者的匹配项。`hasHistory` 区分账户空库与筛选无结果。`GET /api/video/generations/{id}` 返回本人的单个 `Creation`，并复验成功任务的 R2 对象。无会话为 401，其他账户的具体资源为 404，无效列表参数为 400，存储或查询故障可为 503。媒体、列表及详情使用 `private, no-store`。

| Creation 字段 | 类型与依据 |
| --- | --- |
| `id`, `inputAssetId` | 任务 ID 为 `string`，输入资产 ID 为 `string 或 null`。图片内容通过受保护的资产接口读取。 |
| `templateId`, `templateSlug`, `title` | 前两项为 `string 或 null`，取历史任务列。标题为 `string`，支持旧数据回退。 |
| `createdAt`, `completedAt` | ISO 8601 字符串。后者只在实际成功任务有终态时间时返回，否则为 `null`。 |
| `status` | `queued / processing / saving / recovering / needs_review / succeeded / failed`。 |
| `message`, `errorCategory` | 可空的安全文案与分类。分类为 `invalid_input / model_unavailable / content_safety / generation_failed / output_processing / recovery_pending`。 |
| `videoUrl`, `fileSizeBytes`, `durationSeconds`, `width`, `height` | 同源私有 URL 或 `null`，字节数、秒数、像素为 `number 或 null`。数值来自输出资产。浏览器实际解码后可在当前卡片展示测量值。下载使用同一 URL 加 `?download=1`。 |
| `fundingSource`, `chargedCredits`, `restoredCredits` | 源类型保留可选字段兼容性，服务器每项返回 `generate_once` 或 `credits`。后两项为已完成操作的可花数量或 `null`。单次预订的零额度结算仅证明这次占用结束，当前订单可能已被另一任务使用。 |

列表 SQL 选择公开投影所需列，按所有者和 `output_asset_id` 关联有效 MP4，以任务 ID 和唯一操作类型关联消费及返还。输出的 R2 key、摘要仅用于详情和媒体核验。响应不携带订单、Webhook、上游地址、模型路由、成本、Prompt 或 Base64。[公开合同](../../shared/creation.ts) · [查询与媒体读取](../../packages/data/src/video/creations.ts)

## D. 静态审查

### 问题与修复

| 级别 | 文件与代码位置 | 触发条件和影响 | 修复或剩余风险 |
| --- | --- | --- | --- |
| P0 | `server/utils/video-access.ts` 的 `videoUser`，`packages/data/src/video/creations.ts` 的 `getCreation/listCreations/ownedOutput` | 检查跨账户列表、详情、批量与直读媒体、未授权下载、作品页发起生成或删除。 | 静态审查未发现 P0。服务端绑定已验证所有者；原循环地址访客是独立开发身份。作品页的业务请求为只读，媒体读取仅可能更新可用性提示。双账户实测待执行。 |
| P1 | `packages/data/src/video/creations.ts` 的 `getCreation/listCreations/publicCreation`，`app/components/creation/Entry.vue` 的模板计算属性 | 旧行缺 `template_id` 会从历史消失。仅用旧 slug 查当前目录时，模板改名或 slug 被其他模板复用会导致错链。 | 按所有者保留旧任务，显示快照或中性占位名，按稳定 ID 确认当前公开链接。历史数据缺失的原名称无法还原。 |
| P1 | `packages/data/src/video/creations.ts` 的 `listCreations`，`shared/creation.ts` 的 `matchesCreationFilter` | 原 Processing 收入复核和输出丢失项，Completed 在取候选页后逐项剔除，可能产生有游标的空页。 | D1 在 LIMIT 前完成状态和输出筛选。复核、提交不明与已知不可用作品可在 All 查看。 |
| P1 | `app/components/creation/Entry.vue`，`app/composables/useCreationHistory.ts` 的 `pendingBatch/read` | 多张活动卡片各订阅一次详情，每张成功卡还要请求 R2 HEAD，大列表产生请求放大。 | 列表使用一个轮询请求及定时器，按批轮转，名单限 20。列表根据登记和已知可用性读取；详情、播放和下载在访问时核验 R2。真实负载与延迟待测。 |
| P1 | `shared/creation.ts` 的 `returnMessage` | 一个失败的单次任务即使缺少已结算凭据，也会宣称权益已释放。 | 只在本任务失败且存在已完成的零额度消费、返还时说明该次占用已释放。Credits 继续展示实际可花返还量。无现金退款推断。 |
| P1 | `app/pages/my-creations.vue`，`app/composables/useCreationHistory.ts` 的 `expireSession`，`app/components/creation/Entry.vue` 的详情及媒体错误处理 | 已加载数据后，下一页遇到 401 而 Clerk 状态尚未更新，旧卡片和播放入口可能停留在页面。下载遇到缺失对象时也缺少卡内反馈。 | 列表拒绝、详情或附件报告会话过期时移除作品并提示重载；换号丢弃在途响应。媒体加载失败保留卡片及只读重试。浏览器会话和原生下载体验待验。 |
| P2 | `app/pages/my-creations.vue` 的空态和 `app/components/creation/Entry.vue` 的卡片 | 初始化时可能短暂出现空库，过滤结果为空时无法判断账户是否有历史。模板封面与实测视频规格需要区分。 | 使用已加载标记、所有者历史存在标记和独立错误态；模板封面附可见标签，缺失规格省略。响应式外观待验。 |

### 六项检查

| 类别 | 静态检查结论 |
| --- | --- |
| Data | 任务是唯一历史来源。无任务的已支付订单不会进入列表。左右连接的账本操作受 `(generation_id, operation_type)` 唯一约束，资产按主键和同所有者连接。失败、旧模板和未完成任务可独立读取。 |
| Security | Clerk 映射到内部 ID，HTTP 参数无权指定所有者。私有输入、成片 GET/HEAD/Range/附件各走原访问控制。独立 Provider 输入签名绑定 origin、资产、任务和最多两小时有效期，另查任务与所有权。`noindex, nofollow` 作用于列表及查询参数详情，sitemap 由公开路径白名单生成，仓库无单独的作品页 robots.txt 放行规则。删除入口仅处理本人的空闲输入图片。 |
| State | `queued/submitting → Queued`，`processing + IN_QUEUE → Queued`，其他 `processing → Generating`，`storing → Processing video`。只有成功任务和有效登记可提供视频。`submission_unknown → recovering`，可自动查询原任务；`needs_review` 等待人工或手动查看。二者显示 Pending review。缺失输出给出明确说明。`failed` 保留安全失败原因。状态机没有 cancelled，未知状态按待复核处理。 |
| Frontend | 使用原路由、Header、详情组件、原生视频控件和响应式网格。按账户与详情重建组件，切换筛选取消旧列表，后台暂停，离页清理监听、请求和计时器。空库 CTA 进入 `/templates`。用户仅在主动选择播放时加载列表视频，详情仅加载当前一项。 |
| Performance | 常规页和批量刷新各发一次 D1 关联查询。空的子集可追加一次按所有者的存在性检查。列表逐卡 R2 HEAD 为零，不加载大 JSON，分页使用现有 `(user_id, created_at)` 索引并以 ID 打破同秒平局。当前无专用 `(user_id,status,created_at,id)` 索引，超大账户的状态过滤、同秒排序和媒体关联的查询计划与延迟待以代表性数据测量。 |
| Regression | 静态追踪 Clerk、Stripe Checkout/Webhook、Generate Once、Credits grant/ledger、生成报价与预订、fal Adapter、Base64/签名输入、Queue/Outbox、任务恢复与输出登记。作品读取无 Submit、预订、扣款或支付调用。播放、暂停、拖动与附件仍基于 Phase 8.4 的同源媒体协议。 |

**剩余风险**为运行环境中的身份切换时序、R2 登记后对象发生变化、D1 规模表现和浏览器媒体行为。列表展示的是最近已知的资产状态，外部存储变化可能直到下一次详情或媒体请求才被发现。R2 暂时抛错不会作为永久丢失的证据。未来仍需产品决定用户删除、软删除与物理删除、R2 生命周期、输入图片及输出视频的长期保留、账户注销、支付与生成历史留存、退款或争议后的访问策略。这些策略本次均未变更。

## E. 数据库

Phase 9.4 新表、新列、新索引、迁移文件均为 0。查询复用 `0005` 的可空模板列、`0007` 的 `output_unavailable`、`0008` 的订单权益及 `0009` 的 `entitlement_order_id`。原用户、任务、订单、账本和资产无需重写或回填。前序记录中本地 D1 已到 `0008`，`0009` 待应用，本次未读写实际数据库。维护者后续仅在目标本地库执行 `pnpm video:local:init`，再用 `pnpm db:preflight local` 核对 `.wrangler/state/video-local`。[Phase 9.3 迁移说明](PHASE9_3_PAYMENT_GENERATION.md)

## F. 维护者手动验收清单

全部场景均为 **NOT RUN**。准备两个独立 Clerk 开发账户 A/B、有权限使用的既有作品及隔离的离线 fixture。记录任务 ID、输出 ID、模板名称、创建时间、账户余额和任务数基线。真实生成开关保持关闭，使用 Mock 或既有数据推进可控状态。涉及破坏、恢复对象或模拟故障的步骤仅在可丢弃的 fixture 副本执行。

| 场景 | 操作与预期证据 |
| --- | --- |
| A · 已有圣诞作品 | Phase 8.4 原任务 `gen_2512447a-ea21-4728-8968-95424aca3984` 属于原本机开发访客。若原浏览器配置及访客会话可用，在相应访客环境打开作品库，核对模板名、创建时间、Completed 与详情。播放、暂停、拖动并下载；原登记长度为 2,344,811 字节，摘要见原报告。刷新和重新进入应仍见同一项。Clerk 重登另用确属 A 的持久作品，核对余额、作品及附件一致。没有该样本时把 Clerk 部分记为阻塞，保留原所有权。 [原片证据](PHASE8_4_OUTPUT_RECOVERY.md) |
| B · 在途任务 | 用离线任务依次停在 queued、processing 与 storing，记录卡片的 Queued、Generating、Processing video；上游完成但尚未登记输出时无播放或下载。离开模板、刷新、重登、进详情、切后台再返回。登记输出后才见 Completed。以请求记录核对分页和状态更新均为 GET，终态后停止定时查询，进入作品库新增 Submit 为 0。 |
| C · 失败和复核 | 对照实际消费及已完成的 return，覆盖完整返还、部分返还、0 可花返还和缺少返还。分别打开单次失败、未结算、已释放后被后续任务消费的记录，核对提示仅描述原尝试。检查提交不明、人工复核和已知缺失输出只在相符的筛选出现，无快捷重试、退款金额、原始供应商错误或虚构进度。 |
| D · 账户隔离 | A 在列表中分页、打开详情并播放。用慢响应切换到 B，随后放行旧响应，核对 A 的卡片、视频和余额消失。以 B 读取 A 的具体任务、输入、视频 GET/HEAD/Range/附件应为 404，按 ID 批量请求只返回 B 的匹配项。退出或使会话过期后首次受保护请求为 401。测试刷新、浏览器后退、前进及重登 A 后恢复。 |
| E · 列表与错误 | 准备至少 21 项，含相同创建时间和缺失模板快照的记录。切换四种筛选，翻页前插入更新的 Mock 任务，核对已翻阅 ID 无重复、下一页包含原有较旧项。分别检查空账户和有历史的空筛选、首屏加载、HTTP 错误重试及 Load more 原游标重试。模拟 R2 临时不可读和对象缺失，验证卡片、错误提示、附件重查及恢复。手机和桌面检查尺寸、封面标识和按钮；列表首次进入不请求 MP4，同一时刻最多一个列表播放器。 |
| F · 支付与权益 | 在统一联调中对照既有或 Mock 的已付未生成、Generate Once 成功、Credits 成功、失败及后续替代任务。未预订的订单只在订单侧存在。两类任务进入同一历史；原失败记录、原权益/流水和输出关联可追溯。让 A 的可花余额为零后复验已有成功作品的播放与下载。记录浏览作品前后订单、任务、Attempt、扣账及提交数量。 |

## G. 验证状态

| 检查 | 本轮结果 |
| --- | --- |
| Static Code Review | COMPLETED |
| Unit Tests | NOT RUN |
| Integration Tests | NOT RUN |
| Browser Tests（含 A–F 手测） | NOT RUN |
| Build | NOT RUN |
| Database Migration | NOT RUN |
| Stripe Checkout | NOT RUN |
| Real Video Generation | NOT RUN |

静态工具使用已有依赖和 `.nuxt` 类型配置。Web 应用 `vue-tsc`、Nuxt 服务端 `tsc`、`tsconfig.video.json` 与 `tsconfig.video-tests.json` 均使用 `--noEmit`。已检查本轮代码的 ESLint 及 Git 空白差异。回归用例仅作源码与类型审阅。

## H. 结论

`MY_CREATIONS_READY_FOR_MANUAL_TEST`
