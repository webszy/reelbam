# Phase 8.2 本地视频生成验收 · 2026-12-03

**BLOCKED（首次真实生成）**。本地工程已通过离线验收。只读查询显示共享本地 D1 有 0 个用户、0 笔可用的 13 Credits 测试 grant、0 个未完结的付费任务。`.env`、根 `.dev.vars` 和 `workers/video-worker/.dev.vars` 尚未配置。真实提交 0 次，真实账单、输出、耗时和画质待维护者实测。[本地配置及真实验收记录模板](../LOCAL_REAL_VIDEO_GENERATION.md)

## 端到端证据

- 本机 `pnpm video:dev` 的圣诞模板返回 HTTP 200。默认真实开关关闭。`/cdn-cgi/handler/scheduled` 经 local-only Web 入口转发至 Video Worker，返回 HTTP 200、`outcome=ok`。在隔离 workerd 中还验证了同一次转发会将过期草稿在共用 D1 标记删除，并在私有 R2 删除对应对象。
- 圣诞 Base64 用例中 Web 发起并发同键预订，HTTP 响应分别为 200、202，返回同一任务。Video Worker 发出的 Data URI 解码后与上传原图逐字节一致。检查了实际发送的启动消息、D1 任务、尝试记录、Outbox、资产和 Worker 输出日志。私有输入未进入这些持久化记录和日志。
- 受理后重启 Worker，关闭新提交、移除原 R2 图片、重复投递启动消息。原 fal Request ID 仍可轮询并获取结果。首次下载被截断，随后模拟 R2 成功而 D1 登记失败，再次重启后恢复成功。最终 1 次上游提交、1 笔 13 Credits 消费、1 个输出资产，预计供应商成本 210000 micro USD，实际费用未知。
- 独立的 production-mode 签名 URL fixture 校验 GET、HEAD、过期/无效访问与鉴权媒体。系统 Chrome 经本地 HTTP fixture 走过桌面、平板、手机的文件选择、上传、任务恢复、MP4 解码、Range、下载和 My Creations。浏览器、Queue 和 Worker 用例均使用合成素材或项目测试素材。

## 执行命令与结果

| 命令 | 通过 | 失败 |
| --- | ---: | ---: |
| `pnpm test:unit` | 187 | 0 |
| `pnpm test:template` | 99 | 0 |
| `pnpm test:video` | 37 | 0 |
| `pnpm test:data` | 167 | 0 |
| `pnpm test:video-fixture` | 2 | 0 |
| `pnpm test:video-engine` | 73 | 0 |
| `pnpm test:video-browser` | 3 | 0 |
| `pnpm test:creation-browser` | 8 | 0 |
| **八组测试执行合计** | **576** | **0** |

八组均跳过 0 项。部分命令会重复运行同一用例，此表统计执行次数。浏览器测试使用系统 Chrome 和现有 Playwright Core，通过 `REELBAM_PLAYWRIGHT` 指定模块路径。

| 其他实际检查 | 结果 |
| --- | --- |
| `pnpm lint`、`pnpm typecheck`、`pnpm typecheck:video`、`pnpm typecheck:video-bindings` | 通过，包括生成的 Wrangler bindings 与 Worker handler 兼容性 |
| `pnpm db:check`、`pnpm video:local:init`、`pnpm db:preflight local` | 通过，两端本地 D1 匹配 `0007_output_availability.sql` |
| `pnpm build`、`pnpm build:preview` | 均通过，检查 Preview 后重新执行 `pnpm build` 恢复生产构建 |
| `REELBAM_EXPECT_GENERATOR_PREVIEW=1 node --experimental-transform-types --import ./scripts/alias-register.mjs --test tests/site-browser.mjs` | Preview 构建另行通过 3 项，0 失败 |
| `pnpm exec wrangler deploy --dry-run --config wrangler.preview.jsonc --outdir /tmp/reelbam82/web-dry` | Web 本地打包成功 |
| `pnpm exec wrangler deploy --dry-run --config workers/video-worker/wrangler.jsonc --env preview --outdir /tmp/reelbam82/video-dry` | Video 本地打包成功 |
| `node scripts/video-local-preflight.mjs` | 当前配置缺失，按预期退出 1。另以完整的假凭证样例通过，去掉假 fal key 时准确报告字段名 |

真实 fal 推理、线上配置/迁移、部署均未执行。独立的 fal JSON 请求体硬限制尚未在该模型公开文档得到确认。本地将原图限制在最多 5 MiB；首次实测应选较小且获授权的图片。短期 CDN URL、原图和私有提示词不作为验收附件保存。

## Phase 8.2 变更文件

下列为本阶段完整清单。工作树另含此前完成的模板与素材改动，逐文件记录见 [Phase 8.1 清单](PHASE8_1_CHRISTMAS_SNOW_EFFECT.md)。本阶段删除文件数为 0。

| 文件 | 变更及职责 |
| --- | --- |
| `packages/video-contracts/src/internal.ts` | 修改，私有执行快照可声明 Base64 输入能力 |
| `packages/video-core/src/fal-catalog.ts` | 修改，Standard 路由 revision 3、输入能力及核价日期 |
| `packages/video-core/src/providers/kling.ts` | 修改，检查 Data URI MIME、长度、字符与填充，映射 `image_url` |
| `packages/video-core/src/providers/fal.ts` | 修改，缺少密钥的认证错误、413 拒绝及取消地址的任务归属校验 |
| `packages/data/src/video/images.ts` | 修改，复用已有图及读取历史尺寸前执行传输上限 |
| `workers/video-worker/src/bindings.ts` | 修改，声明传输模式与字节限制 |
| `workers/video-worker/src/input-media.ts` | 修改，选择本地或签名模式，校验原图并临时编码 |
| `workers/video-worker/src/generation-runner.ts` | 修改，接入传输策略、授权图片和冻结路由能力 |
| `workers/video-worker/src/index.ts` | 修改，内部 readiness 返回生效字节上限 |
| `workers/video-worker/.dev.vars.example` | 修改，本地 Base64、5 MiB 和关闭付费提交的示例 |
| `server/services/video/access.ts` | 修改，从已授权 Worker 读取生效上限 |
| `server/api/video/access.get.ts` | 修改，公开就绪状态沿用既有合同 |
| `server/api/video/assets/index.post.ts` | 修改，上传时应用平台、模板、模型与传输限制，流式计数 |
| `server/services/video/submit-template.ts` | 修改，预订复用素材前应用同一上限，超限返回 413 |
| `app/composables/useVideoPhoto.ts` | 修改，显示上传接口给出的实际大小提示 |
| `wrangler.video-local.jsonc` | 修改，本地 Web 入口、回环监听及端口 3000 |
| `scripts/video-local-web.mjs` | 新增，仅本地将 Web 收到的定时事件转给 Video Worker |
| `scripts/video-local-preflight.mjs` | 新增，关开关时离线检查本地配置，输出缺失字段名 |
| `packages/video-core/test/fal.test.ts` | 修改，内联格式、历史快照、缺 key、413 和受理地址验证 |
| `packages/data/test/fal-generation.sqlite.test.ts` | 修改，三种图片、字节上限、越权、历史资产、损坏或缺失 |
| `workers/video-worker/test/engine-roundtrip.test.mjs` | 修改，两种传输的完整 fal HTTP fixture、重启与隐私断言 |
| `workers/video-worker/test/local-runtime.mjs` | 修改，支持测试实际本地 Web 定时入口 |
| `tests/creation-browser.mjs` | 修改，本地 Cron 及三种视口的 Base64 生成旅程 |
| `README.md` | 修改，从项目入口链接本地运行指南 |
| `docs/API_REFERENCE.md` | 修改，上传和预订的动态上限及错误合同 |
| `docs/REELBAM_ARCHITECTURE.md` | 修改，明确 Worker 提交、临时内存及恢复边界 |
| `docs/VIDEO_ENGINE_V01.md` | 修改，分环境配置、签名专用设置和本地定时事件 |
| `docs/VIDEO_TEMPLATE_GUIDE.md` | 修改，模板与私有模型能力的边界 |
| `docs/LOCAL_REAL_VIDEO_GENERATION.md` | 新增，完整配置、七步操作与空白真实验收记录 |
| `docs/REELBAM_PROGRESS.md` | 修改，本阶段进度及真实首测阻塞项 |
| `docs/reviews/PHASE8_2_LOCAL_BASE64.md` | 新增，本阶段验收结果、命令及文件清单 |
