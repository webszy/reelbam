# 在本机用 Christmas Snow Effect 生成第一条真实视频

一次测试使用一个已授权的测试账户、一张允许发给 fal 的图片、一个 ReelBam 请求键。`christmas-snow-effect` 固定使用 `fal-ai/kling-video/v2.5-turbo/standard/image-to-video`，时长 5 秒，消费 13 个测试 Credits。2026-12-03 核实的公开报价为 USD 0.21，额外每秒 USD 0.042。执行当天复核报价，取得本次 USD 0.21 预算授权。[fal 模型、价格及输入输出 Schema](https://fal.ai/models/fal-ai/kling-video/v2.5-turbo/standard/image-to-video/api)

## 1. 配置本地凭证和开关

### 仅验证 Clerk 身份

在 Web `.dev.vars` 使用同一 Clerk 开发实例的公钥和服务端密钥，将 `APP_URL` 与 `NUXT_PUBLIC_SITE_URL` 指向实际回环端口。在 Web 和 Video 两端设置 `LOCAL_VIDEO_GUEST=false`、`ENABLE_REAL_VIDEO_GENERATION=false`，Web 两个 Stripe 支付开关均为 `false`。运行 `pnpm build:local:auth`，再用 `pnpm video:dev --port 3001` 启动本地双 Worker（端口按配置替换）。此构建显式包含 Clerk 模块，使用 Web Worker 的运行时密钥。在同一构建上运行 `pnpm test:auth` 可用临时 D1、R2 和离线 Clerk fixture 验证 Session 和所有权。

### 本机免登录、零 Credits 模式

使用 `pnpm video:local:init`、`pnpm build` 和 `pnpm video:dev` 启动本地双 Worker。若 Nuxt 已占用 3000，可将 Web `.dev.vars` 中的 `APP_URL` 和 `NUXT_PUBLIC_SITE_URL` 设为 `http://localhost:3001`，然后运行 `pnpm video:dev --port 3001`。在这个端口打开 `/templates/christmas-snow-effect`。

在两个本地 `.dev.vars` 中设置 `LOCAL_VIDEO_GUEST=true` 和 `GENERATION_TEST_USER_IDS=local-video-guests`。该模式无需配置 Clerk 或发放测试 Credits。每个浏览器通过 HttpOnly Cookie 持有独立的本地作品库，服务端冻结 0 Credits 报价。清除 Cookie 后会建立新的作品库。真实生成仍需下文的 fal 凭证、两端推理开关及预算，5 秒视频的供应商费用由 fal 账户承担。选择图片后点击 **Upload image**，再点击 **Generate in development · 0 Credits**。完成后按第 7 步关闭真实生成。

从项目根目录执行。三个真实配置文件均由 Git 忽略。已有环境文件由维护者在本机编辑。

```sh
cp -n .env.example .env
cp -n .dev.vars.example .dev.vars
cp -n workers/video-worker/.dev.vars.example workers/video-worker/.dev.vars
```

**Nuxt 构建**用根目录 `.env`。填写同一 Clerk 测试实例的 `NUXT_PUBLIC_CLERK_PUBLISHABLE_KEY` 和 `NUXT_CLERK_SECRET_KEY`，保留 `NUXT_PUBLIC_SITE_URL=http://localhost:3000` 及示例中的登录回跳、支付配置。两项 Clerk 配置齐备后重新构建，登录模块才会载入。

**Web Worker** 用根目录 `.dev.vars`。以下是本地生成需要的全部设置。将空白 Clerk 值填为上述测试凭证，白名单在第 3 步填写。

```dotenv
APP_ENVIRONMENT=development
APP_URL=http://localhost:3000
NUXT_PUBLIC_SITE_URL=http://localhost:3000
NUXT_PUBLIC_CLERK_PUBLISHABLE_KEY=
NUXT_CLERK_SECRET_KEY=
NUXT_STRIPE_PAYMENT_ENABLED=false
NUXT_PUBLIC_STRIPE_PAYMENT_ENABLED=false
ENABLE_REAL_VIDEO_GENERATION=false
GENERATION_TEST_ONLY=true
GENERATION_TEST_USER_IDS=
GENERATION_ENABLE_FAL=true
GENERATION_ENABLE_PRO=false
GENERATION_MAX_TASK_COST_MICROS=210000
GENERATION_DAILY_BUDGET_MICROS=210000
GENERATION_MAX_CONCURRENT_TASKS=1
```

**Video Worker** 用 `workers/video-worker/.dev.vars`。只在此文件填写 `FAL_KEY`。在 fal 账户中确认此密钥对应可用余额。配置存在性检查无法验证上游余额或凭证有效性。

```dotenv
APP_ENVIRONMENT=development
ENABLE_REAL_VIDEO_GENERATION=false
GENERATION_TEST_ONLY=true
GENERATION_TEST_USER_IDS=
GENERATION_ENABLE_FAL=true
GENERATION_ENABLE_PRO=false
GENERATION_MAX_TASK_COST_MICROS=210000
VIDEO_INPUT_TRANSPORT=base64
VIDEO_INPUT_BASE64_MAX_BYTES=5242880
FAL_KEY=
```

Base64 模式可留空 `VIDEO_INPUT_ORIGIN`、`VIDEO_INPUT_SIGNING_KEY`。输出限制可使用 Worker 示例中的默认值。本地 Mock 通过已有内部 fixture 路由运行。圣诞模板始终绑定 fal Standard。开关关闭时，模板的付费入口关闭。

## 2. 初始化本地 D1

```sh
pnpm video:local:init
pnpm db:preflight local
```

Web 和 Video 使用 `.wrangler/state/video-local` 下同一组本地资源。初始化只应用待执行的迁移，模板和路由注册在代码中。此测试不需要商品或订单 Seed。

## 3. 启动双 Worker 并准备测试账户

```sh
pnpm build
pnpm video:dev
```

该命令在 `127.0.0.1:3000` 启动 Nuxt 构建出的 Web Worker、Video Worker、Queue 消费者及 DLQ。确认 Wrangler 显示 `VIDEO_ENGINE [connected]`。模板页使用 `http://localhost:3000/templates/christmas-snow-effect`。登录测试账户，在同源浏览器打开 `/api/me`，将 `data.id` 原样填入两个 `.dev.vars` 的 `GENERATION_TEST_USER_IDS`。

在另一个终端读取本地账本。下文所有 `localdb` 命令须在项目根目录、同一个 shell 中执行。

```sh
localdb() { pnpm exec wrangler d1 execute DB --config wrangler.video-local.jsonc --local --persist-to .wrangler/state/video-local "$@"; }
localdb --command "SELECT id FROM users"
```

为上述唯一账户发放一次 13 Credits，使用已有幂等 Seed。将下列占位符替换为该账户真实 ID，保留同一 Seed 来源。相同来源的 grant 重复运行不会充值，Seed 有效期 24 小时。已有额度足够可直接进行预检。

```sh
TEST_ACCOUNT_ID='REPLACE_WITH_LOCAL_USER_ID'
CREDIT_SQL=$(mktemp)
node --input-type=module - "$TEST_ACCOUNT_ID" "$CREDIT_SQL" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs'
const [id, path] = process.argv.slice(2)
if (!/^[A-Za-z0-9_-]+$/.test(id) || id === 'REPLACE_WITH_LOCAL_USER_ID') throw Error('Set the actual ReelBam user ID')
writeFileSync(path, readFileSync('database/grant-video-test-credits.sql.example', 'utf8').replaceAll('__REELBAM_USER_ID__', id))
JS
localdb --file "$CREDIT_SQL"
```

Wrangler 在本机需要触发定时事件。先完成下一步的在途检查，再在单独终端运行下面的命令，并保持它运行到成片入库。Web 的本地入口将 scheduled 事件转给 Video Worker；每次成功显示 `ok`，Wrangler 打印 `Local video maintenance completed`。服务重启期间如循环退出，服务启动后重新运行。

```sh
while curl --noproxy '*' -fsS 'http://127.0.0.1:3000/cdn-cgi/handler/scheduled?cron=*/1+*+*+*+*'; do echo; sleep 60; done
```

## 4. 开关关闭时完成免费预检

```sh
node scripts/video-local-preflight.mjs
pnpm db:preflight local
pnpm test:video-engine
localdb --command "SELECT user_id,remaining_quantity,expires_at FROM entitlement_grants WHERE source_id LIKE 'video-test:%' AND status='active' AND effective_at<=unixepoch() AND (expires_at IS NULL OR expires_at>unixepoch())"
localdb --command "SELECT g.id,g.status,g.estimated_cost_micros,a.acceptance_status,a.provider_request_id FROM video_generations g LEFT JOIN video_attempts a ON a.generation_id=g.id WHERE g.estimated_cost_micros IS NOT NULL AND (g.status NOT IN ('failed','succeeded') OR g.terminal_at>=unixepoch('now','start of day'))"
```

配置预检只输出字段名，检查密钥存在、Clerk 配置匹配、模型开关、单账户、金额及传输方式。引擎测试在隔离目录用两个 Worker 验证 D1/R2 读写、Queue 投递与消费、模板绑定及 fal HTTP fixture。确认选中账户至少有 13 个有效测试 Credits。检查所有在途、受理不明及当天已用预算，遇到待复核任务，先以原 Task ID 运行 `pnpm video:review inspect --env local --task gen_...`。新任务的最终余额、并发和预算由 D1 在同一写事务内再次检查。

## 5. 维护者手动开放一次提交

确认没有待处理费用且本次素材、账户和预算均获授权后，在两个 `.dev.vars` 中将 `ENABLE_REAL_VIDEO_GENERATION` 改成 `true`。停止并重新运行 `pnpm video:dev`，恢复上述 Cron 循环。使用同一账户打开 `/api/video/access?template=christmas-snow-effect`，确认 `tester`、`uploadAllowed`、`enabled` 都为 `true`，`creditCost=13`、`testCredits>=13`、`quoteTag` 非空。`reason` 是 `test_limit`、`insufficient_credits` 或 `model_unavailable` 时先处理相应原因。

## 6. 在模板页手动生成并对账

1. 从 `http://localhost:3000/templates/christmas-snow-effect` 上传一张有授权的较小静态 JPG。两边各至少 300 像素、最多 8192 像素，最多 2400 万像素，宽高比 0.4–2.5。Base64 模式还支持静态 PNG 和 WebP。原图默认最多 5 MiB，编码后最多 6,990,508 个 Base64 字符，另有 Data URI 前缀、私有参数及 JSON 开销。官方模型文档确认 Data URI 和 10 MiB 图片上限，独立的 JSON 请求体硬上限尚未核实。
2. 核对图片预览和报价，只点击一次生成。创建请求含 `templateSlug`、`imageAssetId`、`Idempotency-Key` 和 `If-Match`，首次受理返回 `202` 及 Task ID。记录页面的 `?creation=gen_...`。刷新原标签页或打开 My Creations 均可恢复。若创建响应丢失，保留原账户、图片和请求键，使用 `GET /api/video/generations/lookup` 加原 `Idempotency-Key` 查询。受理不明时停止新的提交。
3. 在另一个终端用实际 Task ID 运行 `pnpm video:review inspect --env local --task gen_...`，或运行下列只读查询。记录 Queue 进度和原 fal Request ID。按 Task ID 对照 Worker 的 `video_provider_result`、`video_output_persisted`、`video_task_succeeded`，只记 ID、耗时、字节数及状态。不得保存包含请求正文、凭证或临时 URL 的 HAR。

   ```sh
   localdb --command "SELECT g.id,g.status,g.image_asset_id,i.byte_size AS input_bytes,a.provider_request_id,g.output_asset_id,v.byte_size AS output_bytes,g.estimated_cost_micros FROM video_generations g LEFT JOIN video_attempts a ON a.generation_id=g.id LEFT JOIN video_assets i ON i.id=g.image_asset_id LEFT JOIN video_assets v ON v.id=g.output_asset_id WHERE g.id='REPLACE_WITH_TASK_ID'"
   localdb --command "SELECT operation_type,intended_quantity FROM video_credit_operations WHERE generation_id='REPLACE_WITH_TASK_ID'"
   localdb --command "SELECT c.cost_kind,c.amount_micros,c.currency FROM video_provider_costs c JOIN video_attempts a ON a.id=c.attempt_id WHERE a.generation_id='REPLACE_WITH_TASK_ID'"
   ```

4. 等待 `succeeded` 与 `output_asset_id`。用模板页播放并拖动视频，验证私有媒体请求 `206`、`Content-Type: video/mp4`。下载 MP4，核对附件文件名、字节数，在 `/my-creations` 打开同一作品并比对 `/api/video/assets/{outputAssetId}`。刷新模板页后应恢复原 Task ID。用 `ffprobe -v error -show_entries format=duration,size:stream=codec_name,width,height -of json "$VIDEO_FILE"` 测量实际文件，记录雪花、主体和背景的画面稳定性。
5. 核对一次 `consume=13`、预计成本 `210000` micro USD。真实费用只取可归属到此 Request ID 的账单证据。缺失时保留 `unknown`。返还 Credits 与供应商账单独立核对。缺少上游时间点时，相关时长留空。

## 7. 关闭真实生成

将两端 `ENABLE_REAL_VIDEO_GENERATION` 改回 `false` 并重启 `pnpm video:dev`。检查同账户 access 的 `enabled=false`。若已有受理任务，保留原密钥、数据库、私有存储、队列和 Cron，直到已受理任务按原 Request ID 完成查询与转存。已转存的视频可用原链接播放。验收完毕后可停止本机服务与 Cron。

## 首次真实生成记录

2026-12-04，本地开发访客以 Base64 输入完成 Christmas Snow Effect 的一次真实 fal 推理。首次下载通过解码验证，初次转存因 fal 文件大小声明与 HTTP 实测差异进入 `needs_review`。Phase 8.4 使用原 Request ID 和 `video:review recover` 完成入库。完整流程、费用与播放结果见[首次真实任务验收记录](reviews/PHASE8_4_OUTPUT_RECOVERY.md)。
