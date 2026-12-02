# Cinematic Portrait 的单次 Preview 测试

通过 `/templates/cinematic-portrait` 从一张有授权的人像生成一条视频。一次执行使用一个测试账户、一张照片、一个请求键和一个 ReelBam 任务。使用同账户登录的浏览器完成操作。预计消耗 13 个测试 Credits，fal Standard 五秒报价为 USD 0.21，核价日为 2026-12-02。[fal 官方报价](https://fal.ai/models/fal-ai/kling-video/v2.5-turbo/standard/image-to-video)

## 准备 Preview

1. 记录本次照片用于向 fal 发送并生成视频的授权，以及预算负责人的明确确认，例如「允许 Cinematic Portrait 使用该照片在 Preview 生成一次 5 秒视频，本次供应商预算上限 USD 0.21」。执行当天复核模型报价。若报价变化，先更新 Standard 成本规则、版本、测试预期及已确认的预算，再开启测试。
2. 核对 Preview Web 与 Video Worker 绑定同一个 `reelbam-preview` D1、私有 `reelbam-video-preview` R2 和 Preview Queue，Video Worker 消费主队列和 DLQ，并启用每分钟 Cron。在获准读取的目标上运行 `pnpm db:preflight preview`，确认 Web/Video 共用的 D1 已按顺序应用当前 Drizzle journal 的全部迁移（本基线至 `0007_output_availability.sql`）。预检失败时单独确认迁移授权，再修复并重查。确认 Web 构建与运行时均启用测试 Clerk。`VIDEO_INPUT_ORIGIN` 必须是 fal 可通过 HTTPS 访问的 Preview Web，签名图片路由需能在无 Clerk Cookie 时验证 Worker 签名。[Preview Web 配置](../wrangler.preview.jsonc) · [Video Worker Preview 配置](../workers/video-worker/wrangler.jsonc)
3. 核对 **Preview Video Worker** 的 `FAL_KEY` 和 `VIDEO_INPUT_SIGNING_KEY`（签名密钥至少 32 字符）。以 `/api/me` 的 `data.id` 将这一个 ReelBam 用户加入两端的 `GENERATION_TEST_USER_IDS`。使用已授权且未消费本次测试额度的账户，按既有指南在 **Preview D1** 应用测试账本 Seed，核实有 13 个可用 `video-test:` Credits。Seed 沿用 `video-test:night-walk-v01:` 来源标识，两次应用同一 Seed 仍只发一次，已花费或过期的 grant 不会补充余额。[凭证和账本操作](VIDEO_ENGINE_V01.md#单次真实-smoke-test) · [幂等 Seed](../database/grant-video-test-credits.sql.example)
4. Web 的 `GENERATION_MAX_CONCURRENT_TASKS=1`，`GENERATION_DAILY_BUDGET_MICROS=210000`，两端的 `GENERATION_MAX_TASK_COST_MICROS=210000`。检查现有在途和待复核任务占用的预算。确认两端 `GENERATION_TEST_ONLY=true`、fal 已启用、Pro 禁用、Web 支付关闭。资源和预算就绪后才在这两个 Preview Worker 启用 `ENABLE_REAL_VIDEO_GENERATION=true`。同账户请求 `GET /api/video/access?template=cinematic-portrait` 应返回 `{"enabled":true}`，访客应得到 `{"enabled":false}`。
5. 在隔离的验收记录中复制一份 [真实 Smoke JSON](reviews/evidence/STEP6_CINEMATIC_PORTRAIT/real-smoke.json)。只记 Task ID、Request ID、时间、金额和媒体元数据。照片、Cookie、私钥、临时 URL、HAR 和包含私有 Prompt 的完整请求体留在各自受控环境内。

## 创建一次并跟踪原任务

1. 打开 `/templates/cinematic-portrait`，选择一张人脸清晰且光照正常的授权照片。支持静态 JPEG、PNG、WebP，最多 10 MiB，两边各 300–8192 像素，最多 2400 万像素，宽高比 0.4–2.5。页面先显示 **YOUR INPUT IMAGE**。静态参考图只用于模板展示。
2. 打开浏览器 Network 并保留本次请求记录。点击 **Upload image** 上传原图，确认页面显示 Uploaded。检查测试按钮所示 Credits，**只点击一次 `Test generation · 13 Credits`**。生成 POST 正文为 `templateSlug` 和 `imageAssetId`，请求头保存原 `Idempotency-Key` 与从 `access.quoteTag` 原样取得的 `If-Match`。若收到 412 或 428，页面刷新报价并保留原键及图片，只有重新确认价格后才可再次点击。创建成功返回 `202` 和 `id`，页面 URL 的 `creation` 参数保存同一个 Task ID。
3. 页面会轮询 `GET /api/video/generations/{id}`，也可离开后登录 `/my-creations` 查询这一条记录。记录观察到的 Queued、Generating 和 Completed。轮询可能跳过短暂状态。`failed` 时记录错误码及账本结果。`needs_review` 或 `submission_unknown` 时保留原记录，检查同一次 attempt 的受理证据。
4. **超时后只读恢复。** 已有 Task ID 就刷新带 `?creation=...` 的原页面。创建响应丢失时，在同标签页刷新，页面会用保存的键查询。也可以在已登录的同源页面执行下面的 GET。若仍返回 `{"id":null}`，先核对该账户在 My Creations 的记录、原请求键和 Preview D1，再处理原请求。停止本次提交操作，避免误用新键启动第二次推理。已存有 fal Request ID 时，Worker 会继续查询同一上游任务。

   ```js
   const key = window.prompt('本次创建请求的原始 Idempotency-Key')
   if (key) {
     const response = await fetch('/api/video/generations/lookup', {
       headers: { 'Idempotency-Key': key },
       cache: 'no-store',
     })
     console.log(response.status, await response.json())
   }
   ```

## 对账和媒体验收

在 **Preview D1** 用实际 Task ID 替换下面的占位符。查询只读取需要留存的字段。`submitted_at` 是 Worker 记录的开始提交时刻，`started_at` 是首次观测到 fal `IN_PROGRESS` 的时刻，`storageStartedAtMs` 是取得有效结果并进入存储的时刻。D1 的任务时间精度为秒。

```sql
SELECT g.id AS taskId, g.template_id, g.template_version, g.image_asset_id,
       json_extract(g.route_snapshot, '$.model.id') AS modelId,
       json_extract(g.route_snapshot, '$.providerModelId') AS providerModelId,
       json_extract(g.route_snapshot, '$.execution.endpointId') AS endpointId,
       json_extract(g.route_snapshot, '$.execution.costRule.version') AS pricingVersion,
       json_extract(g.quote_snapshot, '$.pricingRuleRevision') AS retailRevision,
       g.quoted_credits, g.single_price_cents, g.retail_currency,
       g.estimated_cost_micros AS estimatedCostMicros,
       actual.amount_micros AS actualCostMicros, actual.source AS actualCostSource,
       actual.provider_bill_id AS billingEvidenceRef,
       a.attempt_number, a.provider_id, a.provider_request_id AS providerRequestId,
       a.acceptance_status, g.status, g.error_code, g.created_at, g.terminal_at,
       (g.started_at - a.submitted_at) * 1000 AS queueDurationMs,
       ROUND(json_extract(a.recovery_metadata, '$.inferenceSeconds') * 1000) AS inferenceDurationMs,
       json_extract(a.recovery_metadata, '$.storageStartedAtMs') - a.submitted_at * 1000 AS observedUpstreamDurationMs,
       CASE WHEN g.status = 'succeeded' THEN g.terminal_at * 1000
         - json_extract(a.recovery_metadata, '$.storageStartedAtMs') END AS outputPersistenceDurationMs,
       (g.terminal_at - g.created_at) * 1000 AS totalDurationMs,
       g.output_asset_id AS outputAssetId, v.byte_size AS outputFileSize, v.content_hash AS outputSha256
  FROM video_generations g
  LEFT JOIN video_attempts a ON a.generation_id = g.id
  LEFT JOIN video_provider_costs actual ON actual.attempt_id = a.id AND actual.cost_kind = 'actual'
  LEFT JOIN video_assets v ON v.id = g.output_asset_id AND v.user_id = g.user_id
 WHERE g.id = '<REELBAM_TASK_ID>' AND g.template_slug = 'cinematic-portrait'
 ORDER BY a.attempt_number;

SELECT operation_type, intended_quantity FROM video_credit_operations
 WHERE generation_id = '<REELBAM_TASK_ID>';
```

- 对照 fal 请求记录核实一次提交、一个 Request ID，以及 D1 一笔 `consume=13`。供应商出具可归属于这次请求的计费证据后，才填写 `actualCostMicros`。账单尚不可得时填 `null`。`queueDurationMs` 为本地观测，若未观察到 `IN_PROGRESS`，填 `null`。`inferenceDurationMs` 只取 fal 指标。`observedUpstreamDurationMs` 包含网络、上游排队、推理和轮询延迟。`outputPersistenceDurationMs` 包含转存、重试等待和 D1 登记。单次下载或存储耗时可按同一 Task ID 查 `video_output_persisted` 日志。
- 在任务为 `succeeded` 后，比较详情与 My Creations 的作品。两处的私有媒体地址应指向同一 `/api/video/assets/{outputAssetId}`。在已登录浏览器中播放、拖动，检查 Range 返回 `206`。在模板页点击 **Download video**，或在作品列表点击 **Download MP4**，核实下载响应 `Content-Disposition: attachment`、文件名、字节数、SHA-256，和私有 R2 / D1 记录一致。
- 用实际下载文件运行以下命令。填入字节数、秒数、宽高、显示宽高比、视频编码及音轨信息。容器未提供显示宽高比时可据实记录由像素宽高及样本宽高比计算的值及来源。人工对照原照，分别记录脸部身份、变形、眨眼及头部动作、背景稳定性、光照、闪烁和时间点。`qualityPassed` 由实际审片结果填写。

  ```sh
  ffprobe -v error -show_entries format=duration,size:stream=codec_type,codec_name,width,height,sample_aspect_ratio,display_aspect_ratio -of json "$VIDEO_FILE"
  shasum -a 256 "$VIDEO_FILE"
  ```

记录 `executionStatus` 为 `completed`、`failed` 或 `needs_review`，将已验证的播放和下载标记为 `true`。只有真实输入、一次受理、一次消费、R2 与 Output Asset、任务终态、私有播放和下载均有证据时才填写 `engineeringPassed: true`。核实后的请求级费用可后补。验收结束后关闭两端的 `ENABLE_REAL_VIDEO_GENERATION`。尚在恢复的任务需要保留原 Request ID、查询凭证及绑定。首页展示、公开示例与商业上线另行验收。

已接受任务的内部检查、恢复及对账使用 `pnpm video:review`。操作示例、确认值和各类证据要求见[人工复核运维](VIDEO_ENGINE_V01.md#人工复核运维)。
