# Phase 8.1 · AI Christmas Snow Effect

2026-12-03，Asia/Shanghai。本地工作树验收。圣诞模板已完成离线接入，首次真实生成、请求级账单、成片质量和公开样片仍待 Phase 8.2 授权验收。

## 模板与迁移

| 项目 | 验收结果 |
| --- | --- |
| 身份与入口 | ID、slug 均为 `christmas-snow-effect`，模板和报价版本均为 1。首页和目录使用短名 Christmas Snow Effect，详情 H1 为 AI Christmas Snow Effect。分类 Christmas，标签 Christmas、Snow、Winter、Holiday。 |
| 推理合同 | 一张 JPEG、PNG 或 WebP，单步生成 5 秒 MP4。模板绑定 `kling-2.5-turbo-standard`，执行路由为 `fal-kling-25-turbo-standard-i2v` revision 2，供应商为 fal.ai。沿用 `fal-queue-v1`、`kling25-i2v-v1` 和 `fal-video-file-v1`。 |
| 请求 | 核对 Standard 的公开 OpenAPI 及离线提交的实际请求。endpoint 为 `fal-ai/kling-video/v2.5-turbo/standard/image-to-video`，请求体包含签名图片 URL、正负提示词、字符串时长 `"5"`、`cfg_scale: 0.5` 和 `enable_safety_checker: true`。镜头、发丝和衣物运动由服务端提示词描述。 |
| 素材与索引 | 使用本地绘制的 720 × 1280 静态封面。`previewVideoUrl` 为 `null`，页面明示样片待提供。SSR 返回 H1、指定标题和描述、正式 canonical、Open Graph、Twitter Card、WebPage、BreadcrumbList 和 FAQPage。`/sitemap.xml` 枚举正式模板，有效样片齐备后才输出 VideoObject。 |
| 访问与费用 | 商业报价展示 USD 1.99，授权测试扣 13 Credits。保留访客登录、图片所有权、服务端报价、幂等键、两端开关和原子预算检查。 |
| 旧测试页 | `/templates/night-walk` 直接返回 404。旧 slug 的新建任务在授权测试账户下也返回 403。离线重放已受理的旧请求时，历史作品仍使用原任务 ID、标题和持久化快照，Credits 只扣一次。旧素材迁至独立的 Neon Rain Walk 开发模拟器目录。 |

[公开定义](../../shared/templates.ts) · [服务端模板](../../server/templates/private.ts) · [fal Standard OpenAPI](https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=fal-ai%2Fkling-video%2Fv2.5-turbo%2Fstandard%2Fimage-to-video)

## 本地验证

| 检查 | 结果 |
| --- | --- |
| `lint`、`typecheck`、`typecheck:video`、`typecheck:video-bindings` | 通过 |
| `test:unit`、`test:template`、`test:video`、`test:data` | 分别通过 187、99、36、166 项 |
| `test:video-engine`、`test:video-fixture`、`test:video-browser`、`test:creation-browser` | 分别通过 72、2、2、7 项。Chrome 覆盖桌面、平板和手机视口，使用本地会话和离线 fal HTTP fixture。 |
| `db:check`、`video:local:init`、`db:preflight local` | 通过，两个本地 Worker 对齐至 `0007_output_availability.sql` |
| `build`、`build:preview` | 通过。对两个构建分别检查 SSR 及公开产物的私有提示词边界。Preview 额外通过 3 项站点检查。最后恢复默认生产构建。 |
| Web 与 Video Worker Preview dry-run | 两个配置均成功打包并由 `--dry-run` 退出 |

八组测试共 571 次通过，按脚本计数，包含重复覆盖。产品路由检查包含旧页 404、首页和目录跳转、SSR 源码、空样片状态和 sitemap。离线双 Worker 覆盖签名输入、一次上游提交、转存中断与恢复、私有 MP4 播放和下载。真实 fal 提交 0 次、推理费用 USD 0。数据库操作限于本地。构建仍有既有的账单代码 BigInt / ES2019 目标提示。

## Phase 8.2 准备

- 确认一次测试的授权账户、可使用的照片、允许提交次数与预算。仓库成本规则给出每次 210,000 micro USD 的估算。测试前核对当时费率、账户余额和可供对账的请求记录。
- Preview Web 使用 `APP_URL`、`NUXT_PUBLIC_SITE_URL` 和测试 Clerk 的 `NUXT_PUBLIC_CLERK_PUBLISHABLE_KEY`、`NUXT_CLERK_SECRET_KEY`。构建时启用 Clerk，并在目标 Worker 安全配置对应值。确认 `/api/me` 的 ReelBam 用户 ID 有至少 13 可花测试 Credits。
- Preview Video Worker 单独配置 `FAL_KEY` 和至少 32 字符的 `VIDEO_INPUT_SIGNING_KEY`。`VIDEO_INPUT_ORIGIN` 填写 fal 可经 HTTPS 访问的 Web origin，生产上传源图片保持私有。
- 两端的 `GENERATION_TEST_USER_IDS` 限定测试用户，`GENERATION_TEST_ONLY=true`、`GENERATION_ENABLE_FAL=true`、`GENERATION_ENABLE_PRO=false`、`GENERATION_MAX_TASK_COST_MICROS=210000`。单次验收时 Web 采用 `GENERATION_MAX_CONCURRENT_TASKS=1`、`GENERATION_DAILY_BUDGET_MICROS=210000`，获得授权后才在两端设置 `ENABLE_REAL_VIDEO_GENERATION=true`。
- Preview Web 与 Video Worker 共用 D1 `DB`、私有 R2 `VIDEO_BUCKET`、`VIDEO_QUEUE`。检查 `VIDEO_ENGINE` 服务绑定、Queue 和 DLQ 消费者、每分钟 Cron，并针对 Preview 核对数据库 journal。真实视频须核对身份、面部、构图、飘雪、灯光、闪烁与下载媒体规格。公开视频还需展示授权。

[双 Worker 配置与单次验收](../VIDEO_ENGINE_V01.md#单次真实-smoke-test) · [模板样片替换入口](../VIDEO_TEMPLATE_GUIDE.md)

## 变更文件

### 新增路径

- `docs/reviews/PHASE8_1_CHRISTMAS_SNOW_EFFECT.md`
- `public/assets/templates/christmas-snow-effect/poster.jpg`
- `public/preview/neon-rain-walk/cover.webp`
- `public/preview/neon-rain-walk/poster.jpg`
- `public/preview/neon-rain-walk/preview.mp4`
- `public/preview/neon-rain-walk/still.webp`
- `server/routes/sitemap.xml.get.ts`

### 修改

- `README.md`
- `app/components/billing/Plans.vue`
- `app/components/creation/Entry.vue`
- `app/components/generator/single-image/ImageUploader.vue`
- `app/components/generator/single-image/TemplatePreview.vue`
- `app/components/generator/single-image/mock.ts`
- `app/components/home/FilmGallery.vue`
- `app/components/home/FilmPreview.vue`
- `app/components/template/Card.vue`
- `app/components/template/Gallery.vue`
- `app/composables/useVideoPreview.ts`
- `app/pages/index.vue`
- `app/pages/templates/[slug].vue`
- `app/utils/exhibition-films.ts`
- `app/utils/safe-return-to.test.ts`
- `docs/API_REFERENCE.md`
- `docs/REELBAM_ARCHITECTURE.md`
- `docs/REELBAM_PROGRESS.md`
- `docs/VIDEO_ENGINE_V01.md`
- `docs/VIDEO_TEMPLATE_GUIDE.md`
- `packages/data/test/fal-generation.sqlite.test.ts`
- `server/templates/engine.test.ts`
- `server/templates/private.ts`
- `server/templates/text-to-video.test.ts`
- `shared/template-catalog.test.ts`
- `shared/template-seo.ts`
- `shared/template-view.ts`
- `shared/templates.ts`
- `tests/creation-browser.mjs`
- `tests/site-browser.mjs`
- `tests/template-video.test.mjs`
- `workers/video-worker/test/engine-roundtrip.test.mjs`

### 移出旧路径

- `public/assets/templates/night-walk/poster.jpg`
- `public/assets/templates/night-walk/preview.mp4`
- `public/exhibition/night-walk-still.webp`
- `public/exhibition/night-walk.webp`
