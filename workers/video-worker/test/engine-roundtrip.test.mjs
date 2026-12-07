import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createDatabase } from '../../../packages/data/src/client.ts'
import { createGeneration } from '../../../server/services/video/create-generation.ts'
import { dispatchDueOutbox } from '../../../packages/data/src/video/dispatch.ts'
import { getAvailableCredits } from '../../../packages/data/src/credits/spendable.ts'
import { localMockRegistries } from '../src/catalog.ts'
import { r2ObjectStore } from '../src/storage.ts'
import { MOCK_FIXTURE_BYTES, MOCK_FIXTURE_SHA256 } from '../src/fixture.ts'
import { pngFixture } from '../../../tests/fixtures/input-image.ts'
import { getCreation, ownedOutput } from '../../../packages/data/src/video/creations.ts'
import { Miniflare, runtimeOptions, migrate, seed } from './local-runtime.mjs'
import { webVideoApi } from './web-video-api.mjs'
import { DEFAULT_GENERATION_KEY, SINGLE_GENERATION_PRODUCTS } from '../../../shared/billing-catalog.ts'
import { getPrivateTemplateConfig } from '../../../server/templates/private.ts'

async function waitUntil(check, message, passes = 100) {
  for (let i = 0; i < passes; i += 1) {
    const found = await check()
    if (found) return found
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  assert.fail(message)
}

const quote = { schemaVersion: 1, creditAmount: 6, pricingRuleId: 'runtime', pricingRuleRevision: 1, unit: 'credit' }

test('D1 0006 preserves populated composite foreign keys, existing keys and the user/template ownership boundary', async () => {
  const mf = new Miniflare({ modules: true, script: 'export default {}', d1Databases: ['DB'], compatibilityDate: '2026-07-28' })
  try {
    const db = await mf.getD1Database('DB')
    const oldColumns = 'id,user_id,kind,object_key,content_type,byte_size,content_hash,hash_algorithm,status,created_at'
    const asset = (id, kind) => [id, 'alpha', kind, 'private/' + id, kind === 'image' ? 'image/png' : 'video/mp4', 17, '0'.repeat(64), 'sha256', 'available', 1]
    await migrate(db, async () => {
      await db.prepare("insert into users (id,clerk_user_id,created_at,updated_at,last_seen_at) values ('alpha','clerk',1,1,1)").run()
      for (const [id, kind] of [['img_legacy', 'image'], ['out_legacy', 'output_video']]) {
        await db.prepare(`insert into video_assets (${oldColumns}) values (?,?,?,?,?,?,?,?,?,?)`).bind(...asset(id, kind)).run()
      }
      await db.prepare(`insert into video_generations (id,user_id,idempotency_key,canonical_input_hash,canonical_input,route_snapshot_version,
        route_snapshot,quoted_credits,quote_snapshot,mode,image_asset_id,output_asset_id,status,status_version,deadline_at,terminal_at,created_at,updated_at)
        values ('old','alpha','old',?,'{}',1,'{}',1,'{}','image-to-video','img_legacy','out_legacy','succeeded',3,2,2,1,2)`).bind('0'.repeat(64)).run()
    })
    assert.deepEqual((await db.prepare('pragma foreign_key_check').all()).results, [])
    assert.deepEqual(await db.prepare('select image_asset_id,output_asset_id from video_generations where id=?').bind('old').first(),
      { image_asset_id: 'img_legacy', output_asset_id: 'out_legacy' })
    assert.deepEqual(await db.prepare("select width,height,object_key from video_assets where id='img_legacy'").first(),
      { width: null, height: null, object_key: 'private/img_legacy' })
    assert.equal(await db.prepare("select output_unavailable from video_assets where id='out_legacy'").first('output_unavailable'), 0)
    await assert.rejects(db.prepare("delete from video_assets where id='img_legacy'").run(), /FOREIGN KEY/)
    for (const kind of ['template_reference_image', 'template_reference_video', 'preview_image']) {
      const row = asset(kind, kind)
      row[1] = null
      await db.prepare(`insert into video_assets (${oldColumns},template_id) values (?,?,?,?,?,?,?,?,?,?,?)`).bind(...row, 'tmpl_a').run()
      await assert.rejects(db.prepare('update video_assets set user_id=? where id=?').bind('alpha', kind).run(), /CHECK/)
    }
    await db.prepare(`insert into video_assets (${oldColumns}) values (?,?,?,?,?,?,?,?,?,?)`).bind(...asset('audio', 'input_audio')).run()
    await assert.rejects(db.prepare("update video_assets set user_id=null where id='audio'").run(), /CHECK/)
  }
  finally { await mf.dispose() }
})

for (const [name, slug] of [['AI Christmas Snow Effect', 'christmas-snow-effect'], ['Cinematic Portrait', 'cinematic-portrait']]) {
  test(`${name} through fal HTTP fixtures, signed input, interrupted download, R2 and restart with one upstream submit`,
    { timeout: 45_000 }, () => exerciseFalTemplate(slug))
}

test('AI Christmas Snow Effect through fal HTTP fixtures, local Base64 input and restart',
  { timeout: 45_000 }, () => exerciseFalTemplate('christmas-snow-effect', true))

async function exerciseFalTemplate(slug, inline = false) {
  const environment = inline ? 'development' : 'production'
  const directory = mkdtempSync(join(tmpdir(), 'reelbam-fal-'))
  const options = await runtimeOptions(directory)
  let workerLog = ''
  if (inline) options.handleRuntimeStdio = (...streams) => {
    for (const stream of streams) stream.on('data', chunk => { workerLog += chunk.toString() })
  }
  let pollingAllowed = !inline
  const runtime = options.workers[1]
  Object.assign(runtime.bindings, { APP_ENVIRONMENT: environment, FAL_KEY: 'fixture-only', ENABLE_REAL_VIDEO_GENERATION: 'true',
    GENERATION_TEST_ONLY: 'true', GENERATION_TEST_USER_IDS: 'runtime-user', GENERATION_MAX_TASK_COST_MICROS: '210000',
    ...(inline ? { VIDEO_INPUT_TRANSPORT: 'base64', VIDEO_INPUT_BASE64_MAX_BYTES: String(pngFixture().length) }
      : { VIDEO_INPUT_SIGNING_KEY: 'fixture-only-signing-key-32-characters', VIDEO_INPUT_ORIGIN: 'https://web.example' }) })
  const requestId = 'fal-test-job'
  const base = `https://queue.fal.run/fal-ai/kling-video/requests/${requestId}`
  const media = 'https://v3b.fal.media/files/test.mp4?signature=fixture-cdn-signature'
  let submits = 0
  let downloads = 0
  let imageSource
  let submittedBody
  let expired = false
  const seen = []
  runtime.outboundService = async (req) => {
    seen.push([req.method, req.url, req.headers.get('authorization')])
    if (expired) return new Response(null, { status: 410 })
    if (req.method === 'POST' && req.url === 'https://queue.fal.run/fal-ai/kling-video/v2.5-turbo/standard/image-to-video') {
      submits++
      const payload = await req.json()
      submittedBody = payload
      imageSource = payload.image_url
      return Response.json({ request_id: requestId, status: 'IN_QUEUE', status_url: base + '/status', response_url: base })
    }
    if (req.url === base + '/status') return Response.json({ request_id: requestId, status: pollingAllowed ? 'COMPLETED' : 'IN_QUEUE', metrics: { inference_time: 3.2 } })
    if (req.url === base) return Response.json({ video: { url: media, file_size: MOCK_FIXTURE_BYTES.length - 12 } })
    if (req.url === media) {
      downloads++
      if (downloads === 1) return new Response(new ReadableStream({ start(c) { c.enqueue(MOCK_FIXTURE_BYTES.slice(0, 90)); c.close() } }))
      return new Response(MOCK_FIXTURE_BYTES, { headers: { 'content-type': 'video/mp4', 'content-length': String(MOCK_FIXTURE_BYTES.length) } })
    }
    return new Response(null, { status: 403 })
  }
  let mf = new Miniflare(options)
  try {
    let binding = await mf.getD1Database('DB', 'web')
    await migrate(binding)
    let db = createDatabase(binding)
    await seed(db, 26, `video-test:${slug}`)
    let bucket = await mf.getR2Bucket('VIDEO_BUCKET', 'web')
    const queue = await mf.getQueueProducer('VIDEO_QUEUE', 'web')
    let worker = await mf.getWorker('video')
    const messages = []
    const web = { DB: binding, VIDEO_ENGINE: worker, VIDEO_QUEUE: { async send(message, options) {
      messages.push(message)
      await queue.send(message, options)
    } }, VIDEO_BUCKET: bucket, APP_ENVIRONMENT: environment,
      ENABLE_REAL_VIDEO_GENERATION: 'true', GENERATION_TEST_ONLY: 'true', GENERATION_TEST_USER_IDS: 'runtime-user',
      GENERATION_MAX_TASK_COST_MICROS: '210000', GENERATION_DAILY_BUDGET_MICROS: '210000', GENERATION_MAX_CONCURRENT_TASKS: '1' }
    const api = await webVideoApi(web)
    await binding.prepare("insert into users (id,clerk_user_id,created_at,updated_at,last_seen_at) values ('viewer','viewer-clerk',unixepoch(),unixepoch(),unixepoch())").run()
    const photo = pngFixture()
    const upload = { method: 'POST', headers: { 'content-type': 'image/png', origin: 'https://web.example' }, body: photo }
    const assets = `/api/video/assets?template=${slug}`
    const access = `/api/video/access?template=${slug}`
    const { quoteTag } = await (await api(access)).json()
    assert.match(quoteTag, /^"[a-f0-9]{64}"$/)
    const allowed = { quoteTag, purchase: null, topUp: null, availableCredits: 26, tester: true, enabled: true, uploadAllowed: true, creditCost: 13, testCredits: 26, reason: null }
    assert.deepEqual(await (await api(access)).json(), allowed)
    web.GENERATION_ENABLE_FAL = 'false'
    assert.deepEqual(await (await api(access)).json(), { ...allowed, enabled: false, uploadAllowed: false, reason: 'model_unavailable' })
    web.GENERATION_ENABLE_FAL = 'true'
    assert.equal((await api(assets, upload, null)).status, 401)
    assert.equal((await api(assets, upload, 'viewer-clerk')).status, 403)
    assert.equal((await api(assets, { ...upload, headers: { origin: 'https://elsewhere.example' } })).status, 403)
    assert.equal((await api(assets, { ...upload, body: pngFixture(12, 12) })).status, 422)
    if (inline) assert.equal((await api(assets, { ...upload, body: Buffer.concat([photo, Buffer.from([0])]) })).status, 413)
    const uploaded = await api(assets, upload)
    assert.equal(uploaded.status, 200)
    const { assetId } = await uploaded.json()
    assert.equal((await api(`/api/video/assets/${assetId}`, { method: 'DELETE' }, 'viewer-clerk')).status, 404)
    assert.deepEqual(Buffer.from(await (await api(`/api/video/assets/${assetId}`)).arrayBuffer()), photo)
    assert.equal((await api(`/api/video/assets/${assetId}`, { method: 'HEAD' }, 'viewer-clerk')).status, 404)
    // Only seconds of unbound retention remain when the task books this image.
    await binding.prepare('update video_assets set expires_at=unixepoch()+30 where id=?').bind(assetId).run()
    const create = { method: 'POST', headers: { 'idempotency-key': 'paid-http-fixture', 'if-match': quoteTag, 'content-type': 'application/json', origin: 'https://web.example' },
      body: JSON.stringify({ templateSlug: slug, imageAssetId: assetId }) }
    const retired = { ...create, body: JSON.stringify({ templateSlug: 'night-walk', imageAssetId: assetId }) }
    assert.equal((await api('/api/video/generations', retired)).status, 403)
    assert.equal((await api('/api/video/generations', create, null)).status, 401)
    assert.equal((await api('/api/video/generations', create, 'viewer-clerk')).status, 403)
    web.GENERATION_DAILY_BUDGET_MICROS = '209999'
    assert.equal((await (await api(access)).json()).reason, 'test_limit')
    assert.equal((await api('/api/video/generations', create)).status, 409)
    web.GENERATION_DAILY_BUDGET_MICROS = '210000'
    for (const override of [{ prompt: 'override' }, { creditCost: 0 }, { providerModelId: 'unlisted' }]) {
      assert.equal((await api('/api/video/generations', { ...create, body: JSON.stringify({ ...JSON.parse(create.body), ...override }) })).status, 400)
    }
    assert.equal((await api('/api/video/generations', { ...create, headers: { ...create.headers, 'if-match': '"stale-quote"' } })).status, 412)
    assert.equal(await getAvailableCredits(db, 'runtime-user', new Date()), 26)
    const unquoted = { ...create, headers: { ...create.headers } }
    delete unquoted.headers['if-match']
    assert.equal((await api('/api/video/generations', unquoted)).status, 428)
    assert.equal(await getAvailableCredits(db, 'runtime-user', new Date()), 26)
    const concurrent = await Promise.all([api('/api/video/generations', create), api('/api/video/generations', create)])
    assert.deepEqual(concurrent.map(res => res.status).sort(), [200, 202])
    const { id } = await concurrent[0].json()
    assert.deepEqual(await concurrent[1].json(), { id })
    web.GENERATION_ENABLE_FAL = 'false'
    assert.deepEqual(await (await api('/api/video/generations', unquoted)).json(), { id })
    assert.deepEqual(await (await api('/api/video/generations', { ...create, headers: { ...create.headers, 'if-match': 'obsolete' } })).json(), { id })
    assert.equal((await api('/api/video/generations', { ...unquoted, body: JSON.stringify({ templateSlug: 'another', imageAssetId: assetId }) })).status, 409)
    web.GENERATION_ENABLE_FAL = 'true'
    assert.deepEqual(await (await api('/api/video/generations', create)).json(), { id })
    assert.deepEqual(await (await api('/api/video/generations/lookup', { headers: create.headers })).json(), { id })
    assert.deepEqual(await (await api('/api/video/generations/lookup', { headers: create.headers }, 'viewer-clerk')).json(), { id: null })
    await waitUntil(async () => {
      const row = await binding.prepare('select status,error_code from video_generations where id=?').bind(id).first()
      if (['submission_unknown', 'needs_review', 'failed'].includes(row.status)) {
        const attempt = await binding.prepare("select acceptance_status,json_extract(recovery_metadata,'$.providerMetadata.reason') reason from video_attempts where generation_id=?").bind(id).first()
        assert.fail(JSON.stringify({ row, attempt, outboundCalls: seen.map(([method, url]) => [method, new URL(url).pathname]) }))
      }
      if (!imageSource) await worker.scheduled({ cron: '*/1 * * * *' })
      return imageSource
    }, 'provider never received the image')
    assert.equal(submittedBody.duration, '5')
    assert.equal(submittedBody.enable_safety_checker, true)
    const template = getPrivateTemplateConfig(slug)
    assert.deepEqual(Object.keys(submittedBody).sort(), ['cfg_scale', 'duration', 'enable_safety_checker', 'image_url', 'negative_prompt', 'prompt'])
    assert.equal(submittedBody.prompt, template.prompt)
    assert.equal(submittedBody.cfg_scale, 0.5)
    if (template.privateParams) assert.equal(submittedBody.negative_prompt, template.privateParams.negative_prompt)
    const booking = await binding.prepare(`select template_id, template_version, estimated_cost_micros, quoted_credits,
      single_price_cents, retail_currency, json_extract(route_snapshot,'$.providerModelId') model,
      json_extract(route_snapshot,'$.execution.costRule.version') pricing_version, image_asset_id from video_generations where id=?`).bind(id).first()
    assert.deepEqual(booking, { template_id: template.templateId, template_version: template.templateVersion, model: template.providerModelId,
      estimated_cost_micros: 210000, quoted_credits: 13, single_price_cents: SINGLE_GENERATION_PRODUCTS[DEFAULT_GENERATION_KEY].amount, retail_currency: 'USD',
      pricing_version: '2026-12-02.v1', image_asset_id: assetId })
    assert.equal((await api(`/api/video/assets/${assetId}`, { method: 'DELETE' })).status, 409)
    await binding.prepare('update video_assets set expires_at=unixepoch()-1 where id=?').bind(assetId).run()
    if (inline) {
      const prefix = 'data:image/png;base64,'
      assert.ok(imageSource.startsWith(prefix))
      assert.ok(Buffer.from(imageSource.slice(prefix.length), 'base64').equals(photo))
    }
    else {
      const image = await api(imageSource, {}, null)
      assert.equal(image.status, 200)
      assert.equal(image.headers.get('content-type'), 'image/png')
      assert.equal(image.headers.get('cache-control'), 'private, no-store')
      assert.deepEqual(Buffer.from(await image.arrayBuffer()), photo)
      const imageHead = await api(imageSource, { method: 'HEAD' }, null)
      assert.equal(imageHead.status, 200)
      assert.equal(imageHead.headers.get('content-length'), String(photo.length))
      assert.equal(imageHead.body, null)
      const otherOrigin = new URL(imageSource)
      otherOrigin.hostname = 'other.example'
      assert.equal((await api(otherOrigin, {}, null)).status, 404)
      const offline = await webVideoApi({ ...web, VIDEO_ENGINE: { async fetch() { throw new Error('Service unavailable') } } })
      const unavailable = await offline(imageSource, {}, null)
      assert.equal(unavailable.status, 503)
      assert.equal(unavailable.headers.get('cache-control'), 'no-store')
      assert.equal(await unavailable.text(), '')
    }
    const persisted = await binding.prepare('select * from video_attempts where generation_id = ?').bind(id).first()
    assert.doesNotMatch(JSON.stringify(persisted), /sig=|fixture-only/)
    await binding.prepare("CREATE TRIGGER hold_asset BEFORE INSERT ON video_assets WHEN NEW.kind='output_video' BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: test'); END").run()
    if (inline) {
      await waitUntil(async () => (await binding.prepare('select provider_request_id from video_attempts where generation_id=?').bind(id).first())?.provider_request_id === requestId, 'request ID was not saved')
      assert.ok(messages.length && !JSON.stringify(messages).includes('data:image/'))
      await mf.dispose()
      runtime.bindings.ENABLE_REAL_VIDEO_GENERATION = 'false'
      pollingAllowed = true
      mf = new Miniflare(options)
      binding = await mf.getD1Database('DB', 'web')
      db = createDatabase(binding)
      bucket = await mf.getR2Bucket('VIDEO_BUCKET', 'web')
      worker = await mf.getWorker('video')
      const resumedQueue = await mf.getQueueProducer('VIDEO_QUEUE', 'web')
      Object.assign(web, { DB: binding, VIDEO_BUCKET: bucket, VIDEO_ENGINE: worker, VIDEO_QUEUE: resumedQueue })
      await bucket.delete(`private/inputs/${assetId}`)
      await resumedQueue.send(messages[0])
    }
    const finalKey = await waitUntil(async () => {
      await binding.prepare("update video_outbox set not_before=0 where delivery_status='pending'").run()
      await worker.scheduled({ cron: '*/1 * * * *' })
      return (await bucket.list({ prefix: `private/${environment}/generations/` })).objects.find(item => item.key.endsWith('/outputs/remote/output.mp4'))?.key
    }, 'no permanent video after interrupted first download')
    const saving = await getCreation(db, 'runtime-user', id)
    assert.equal(saving.status, 'saving')
    assert.equal(saving.videoUrl, null)
    assert.equal(saving.chargedCredits, 13)
    assert.equal(saving.restoredCredits, null)
    assert.equal((await api(`/api/video/generations/${id}`, {}, null)).status, 401)
    assert.equal((await api(`/api/video/generations/${id}`, {}, 'viewer-clerk')).status, 404)
    assert.equal((await (await api('/api/video/generations?filter=in-progress')).json()).items[0].id, id)
    const object = await bucket.head(finalKey)
    const savedId = object.customMetadata.assetId
    const storedEtag = object.httpEtag
    assert.equal(object.customMetadata.generationTaskId, id)
    assert.equal(object.httpMetadata.cacheControl, 'private, no-store')
    assert.doesNotMatch(JSON.stringify(object.customMetadata), /signature|fixture-only/)
    assert.equal((await binding.prepare("select count(*) n from video_assets where kind='output_video'").first()).n, 0)
    await binding.prepare('DROP TRIGGER hold_asset').run()
    const beforeRestart = seen.length
    expired = true
    await mf.dispose()
    runtime.bindings.GENERATION_ENABLE_FAL = 'false'
    runtime.bindings.ENABLE_REAL_VIDEO_GENERATION = 'false'
    mf = new Miniflare(options)
    binding = await mf.getD1Database('DB', 'web')
    db = createDatabase(binding)
    bucket = await mf.getR2Bucket('VIDEO_BUCKET', 'web')
    worker = await mf.getWorker('video')
    Object.assign(web, { DB: binding, VIDEO_BUCKET: bucket, VIDEO_ENGINE: worker })
    // Simulate import/older writer having created the correct Asset before linking its task.
    await binding.prepare(`insert into video_assets(id,user_id,kind,object_key,content_type,byte_size,content_hash,hash_algorithm,status,created_at)
      values (?,'runtime-user','output_video',?,'video/mp4',?,?,'sha256','available',unixepoch())`)
      .bind(savedId, finalKey, MOCK_FIXTURE_BYTES.length, MOCK_FIXTURE_SHA256).run()
    assert.equal((await api(`/api/video/assets/${savedId}`)).status, 404)
    await binding.prepare("update video_attempts set recovery_metadata=json_set(recovery_metadata,'$.storageStartedAtMs',0,'$.storageCount',6)").run()
    await binding.prepare('update video_attempts set lease_until=0 where lease_until is not null').run()
    await binding.prepare("update video_outbox set lease_until=0 where delivery_status='leased'").run()
    await binding.prepare("update video_outbox set next_retry_at=0 where delivery_status='pending'").run()
    const done = await waitUntil(async () => {
      await worker.scheduled({ cron: '*/1 * * * *' })
      const task = await (await api(`/api/video/generations/${id}`)).json()
      return task?.status === 'succeeded' && task
    }, 'persisted fal task did not recover')
    if (inline) {
      for (const table of ['video_attempts', 'video_generations', 'video_outbox', 'video_assets']) {
        const rows = (await binding.prepare(`select * from ${table}`).all()).results
        assert.ok(!JSON.stringify(rows).includes('data:image/'), table)
      }
    }
    assert.equal(submits, 1)
    assert.equal(downloads, 2)
    assert.equal(seen.length, beforeRestart)
    assert.doesNotMatch(JSON.stringify(done), /fal\.media|signature|fixture-only/)
    assert.equal((await binding.prepare("select json_extract(recovery_metadata,'$.remoteOutput') url from video_attempts").first()).url, null)
    assert.equal((await binding.prepare("select count(*) n from video_assets where kind='output_video'").first()).n, 1)
    assert.equal(await getAvailableCredits(db, 'runtime-user', new Date()), 13)
    const operations = await binding.prepare('select operation_type, intended_quantity from video_credit_operations where generation_id=?').bind(id).all()
    assert.deepEqual(operations.results, [{ operation_type: 'consume', intended_quantity: 13 }])
    assert.equal((await binding.prepare('select provider_request_id from video_attempts').first()).provider_request_id, requestId)
    const costs = (await binding.prepare('select cost_kind, amount_micros from video_provider_costs order by cost_kind').all()).results
    assert.deepEqual(costs, [{ cost_kind: 'estimated', amount_micros: 210000 }, { cost_kind: 'unknown', amount_micros: null }])
    for (const [, url, auth] of seen) assert.equal(auth, url === media ? null : 'Key fixture-only')
    const output = await ownedOutput(db, 'runtime-user', done.videoUrl.split('/').pop())
    assert.equal(output.key, finalKey)
    assert.equal(output.size, MOCK_FIXTURE_BYTES.length)
    assert.equal((await api(`/api/video/assets/${assetId}`, { method: 'DELETE' })).status, 204)
    assert.equal(await bucket.head(`private/inputs/${assetId}`), null)
    if (!inline) assert.equal((await api(imageSource, {}, null)).status, 404)
    assert.deepEqual((await (await api('/api/video/generations?filter=completed')).json()).items, [done])
    assert.deepEqual((await (await api('/api/video/generations?filter=in-progress')).json()).items, [])
    assert.equal((await api('/api/video/generations?filter=unknown')).status, 400)
    assert.equal((await api('/api/video/generations?before=invalid')).status, 400)
    assert.equal(done.durationSeconds, null)
    assert.equal(done.width, null)
    assert.deepEqual((await (await api('/api/video/generations')).json()).items, [done])
    const unavailableMedia = await webVideoApi({ ...web, VIDEO_BUCKET: { async head() { throw new Error('fixture R2 read failure') } } })
    const partial = await unavailableMedia('/api/video/generations')
    assert.equal(partial.status, 200)
    assert.equal(partial.headers.get('cache-control'), 'private, no-store')
    const { items } = await partial.json()
    assert.deepEqual(items, [done]) // List reads use the verified registration. Detail and media reads check live R2 below.
    assert.doesNotMatch(JSON.stringify(items), /fixture R2 read failure/)
    assert.equal((await binding.prepare('select output_unavailable from video_assets where object_key=?').bind(output.key).first()).output_unavailable, 0)
    assert.deepEqual((await (await api('/api/video/generations?filter=completed')).json()).items, [done])
    for (const path of [`/api/video/generations/${id}`, done.videoUrl]) {
      const failed = await unavailableMedia(path)
      assert.equal(failed.status, 503)
      assert.equal(failed.headers.get('cache-control'), 'private, no-store')
      assert.doesNotMatch(await failed.text(), /fixture R2 read failure/)
    }
    assert.equal((await api(done.videoUrl, {}, 'viewer-clerk')).status, 404)
    assert.equal((await api(done.videoUrl, { method: 'HEAD', headers: { 'if-none-match': '*' } }, null)).status, 401)
    assert.deepEqual((await (await api('/api/video/generations', {}, 'viewer-clerk')).json()).items, [])
    const stream = await api(done.videoUrl, { headers: { range: 'bytes=0-31' } })
    assert.equal(stream.status, 206)
    assert.equal(stream.headers.get('content-range'), `bytes 0-31/${output.size}`)
    assert.equal(stream.headers.get('content-length'), '32')
    assert.equal(stream.headers.get('content-disposition'), 'inline')
    assert.equal(stream.headers.get('accept-ranges'), 'bytes')
    assert.equal(stream.headers.get('cache-control'), 'private, no-store')
    assert.deepEqual(Buffer.from(await stream.arrayBuffer()), Buffer.from(MOCK_FIXTURE_BYTES.slice(0, 32)))
    const etag = stream.headers.get('etag')
    assert.equal(etag, storedEtag)
    const head = await api(done.videoUrl, { method: 'HEAD', headers: { range: 'bytes=1-3' } })
    assert.equal(head.status, 200)
    assert.equal(head.body, null)
    assert.equal(head.headers.get('content-length'), String(output.size))
    assert.equal(head.headers.get('content-range'), null)
    const precondition = await api(done.videoUrl, { headers: { 'if-none-match': `"other", W/${etag}`, range: 'bytes=2-4' } })
    assert.equal(precondition.status, 304)
    assert.equal(precondition.body, null)
    assert.equal((await api(done.videoUrl, { method: 'HEAD', headers: { 'if-modified-since': head.headers.get('last-modified') } })).status, 304)
    assert.equal((await api(done.videoUrl, { method: 'HEAD', headers: {
      'if-none-match': '"older"', 'if-modified-since': head.headers.get('last-modified'),
    } })).status, 200)
    assert.equal((await api(done.videoUrl, { headers: { 'if-none-match': etag } }, 'viewer-clerk')).status, 404)
    for (const [range, validator, status, start] of [
      ['bytes=-11', etag, 206, output.size - 11], [`bytes=${output.size - 5}-`, head.headers.get('last-modified'), 206, output.size - 5],
      ['bytes=2-5', '"older"', 200, 0], ['bytes=2-5', `W/${etag}`, 200, 0], ['bytes=0-1,3-4', etag, 200, 0], ['bytes=oops', etag, 200, 0],
    ]) {
      const res = await api(done.videoUrl, { headers: { range, 'if-range': validator } })
      assert.equal(res.status, status, range)
      assert.deepEqual(Buffer.from(await res.arrayBuffer()), Buffer.from(MOCK_FIXTURE_BYTES.slice(start)))
    }
    const unsatisfied = await api(done.videoUrl, { headers: { range: `bytes=${output.size}-` } })
    assert.equal(unsatisfied.status, 416)
    assert.equal(unsatisfied.headers.get('content-range'), `bytes */${output.size}`)
    const download = await api(done.videoUrl + '?download=1')
    assert.equal(download.headers.get('content-disposition'), `attachment; filename="reelbam-${slug}-${id.slice(4, 16)}.mp4"`)
    assert.equal(createHash('sha256').update(Buffer.from(await download.arrayBuffer())).digest('hex'), MOCK_FIXTURE_SHA256)
    if (process.env.REELBAM_BROWSER_SMOKE === '1') await (await import('./browser-output-smoke.mjs')).browserOutputSmoke(api, done.videoUrl, MOCK_FIXTURE_SHA256, `reelbam-${slug}-${id.slice(4, 16)}.mp4`)
    await binding.prepare("update video_assets set status='deleted' where id=?").bind(savedId).run()
    assert.equal((await api(done.videoUrl, { headers: { 'if-none-match': '*' } })).status, 404)
    assert.equal((await (await api('/api/video/generations')).json()).items[0].videoUrl, null)
    await binding.prepare("update video_assets set status='available' where id=?").bind(savedId).run()
    await bucket.delete(finalKey)
    assert.equal((await (await api(`/api/video/generations/${id}`)).json()).status, 'needs_review')
    for (const method of ['HEAD', 'GET']) {
      assert.equal((await api(done.videoUrl, { method, headers: { range: 'bytes=0-3', 'if-none-match': etag } })).status, 404)
    }
    if (inline) {
      assert.ok(workerLog.includes('video_provider_result'))
      assert.ok(!workerLog.includes('data:image/') && !workerLog.includes(photo.toString('base64')))
    }
  }
  finally {
    await mf.dispose()
    rmSync(directory, { recursive: true, force: true })
  }
}

test('actual Worker scheduled handler recovers R2 put / D1 registration failure across a workerd restart', { timeout: 30_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'reelbam-runtime-'))
  const options = await runtimeOptions(directory)
  let mf = new Miniflare(options)
  try {
    let binding = await mf.getD1Database('DB', 'web')
    await migrate(binding)
    let database = createDatabase(binding)
    await seed(database)
    await binding.prepare("CREATE TRIGGER review_block_output BEFORE INSERT ON video_assets WHEN NEW.kind = 'output_video' BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: temporary_storage_registration'); END").run()
    const registries = localMockRegistries('test', { nowMs: () => Date.now() })
    let queue = await mf.getQueueProducer('VIDEO_QUEUE', 'web')
    const nowMs = Date.now()
    const command = { userId: 'runtime-user', idempotencyKey: 'runtime-key',
      input: { modelId: 'mock-motion', mode: 'text-to-video', prompt: 'local mock only',
        parameters: { durationSeconds: 5, resolution: '720p' } },
      quote, nowMs, deadlineAtMs: nowMs + 3_600_000 }
    const created = await createGeneration(database, command, { ...registries, queue })
    assert.ok(created.ok)
    let bucket = await mf.getR2Bucket('VIDEO_BUCKET', 'web')
    const saved = await waitUntil(async () => {
      await dispatchDueOutbox({ database, queue, workerId: 'test-cron', nowMs: Date.now() })
      const row = await binding.prepare('select * from video_generations where id = ?').bind(created.generationId).first()
      const objects = await bucket.list()
      if (row?.status === 'storing' && objects.objects.length) {
        const attempts = await binding.prepare('select * from video_attempts').all()
        return { row, key: objects.objects[0].key, attempt: attempts.results[0] }
      }
      return null
    }, 'object was not stored before the injected D1 failure')
    assert.equal(saved.attempt.acceptance_status, 'accepted')
    assert.ok(saved.attempt.provider_request_id)
    assert.equal((await binding.prepare('select count(*) n from video_assets').first()).n, 0)
    assert.equal(await getAvailableCredits(database, 'runtime-user', new Date()), 4)
    await binding.prepare('DROP TRIGGER review_block_output').run()
    await mf.dispose()

    // New Miniflare and workerd processes share only persisted D1/R2; Queue memory is discarded.
    mf = new Miniflare(options)
    binding = await mf.getD1Database('DB', 'web')
    database = createDatabase(binding)
    bucket = await mf.getR2Bucket('VIDEO_BUCKET', 'web')
    queue = await mf.getQueueProducer('VIDEO_QUEUE', 'web')
    // Deterministically advance the persisted lease, avoiding a 30-second test sleep.
    await binding.prepare("update video_attempts set lease_until = 0 where lease_until is not null").run()
    await binding.prepare("update video_outbox set lease_until = 0 where delivery_status = 'leased'").run()
    await binding.prepare("update video_outbox set next_retry_at = 0 where delivery_status = 'pending'").run()
    const restartedWorker = await mf.getWorker('video')
    const done = await waitUntil(async () => {
      const scheduled = await restartedWorker.scheduled({ cron: '*/1 * * * *' })
      assert.equal(scheduled.outcome, 'ok')
      const row = await binding.prepare('select * from video_generations where id = ?').bind(created.generationId).first()
      return row?.status === 'succeeded' ? row : null
    }, 'worker did not register its existing object after restart')

    const assets = (await binding.prepare('select * from video_assets').all()).results
    assert.equal(assets.length, 1)
    assert.equal(assets[0].id, done.output_asset_id)
    assert.equal(assets[0].object_key, saved.key)
    assert.equal(assets[0].content_hash, MOCK_FIXTURE_SHA256)
    const output = await bucket.get(saved.key)
    assert.ok(output)
    const bytes = new Uint8Array(await output.arrayBuffer())
    assert.deepEqual(bytes, MOCK_FIXTURE_BYTES)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), MOCK_FIXTURE_SHA256)
    const attempts = (await binding.prepare('select * from video_attempts').all()).results
    assert.equal(attempts.length, 1)
    assert.equal(attempts[0].provider_request_id, saved.attempt.provider_request_id)
    assert.equal(await getAvailableCredits(database, 'runtime-user', new Date()), 4)
    const costs = (await binding.prepare('select * from video_provider_costs').all()).results
    assert.equal(costs.length, 1)
    assert.equal(costs[0].amount_micros, 0)
    assert.equal(costs[0].currency, 'USD')
    const replay = await createGeneration(database, { ...command, quote: null, deadlineAtMs: 0 }, registries)
    assert.ok(replay.ok && replay.replay)
    assert.equal(replay.generationId, created.generationId)

    // Conditional writes protect the referenced object even from a stale writer.
    const store = r2ObjectStore(bucket)
    await store.put(saved.key, new Uint8Array([1, 2, 3]), 'video/mp4',
      createHash('sha256').update(new Uint8Array([1, 2, 3])).digest('hex'))
    assert.deepEqual(new Uint8Array(await (await bucket.get(saved.key)).arrayBuffer()), MOCK_FIXTURE_BYTES)
    assert.equal((await store.head(saved.key)).contentHash, MOCK_FIXTURE_SHA256)

    await binding.prepare("CREATE TRIGGER fail_outbox BEFORE INSERT ON video_outbox BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: test_outbox'); END").run()
    const rejected = await createGeneration(database, { ...command, idempotencyKey: 'rollback', quote: { ...quote, creditAmount: 2 } }, registries)
    assert.equal(rejected.ok, false)
    assert.equal((await binding.prepare('select count(*) n from video_generations').first()).n, 1)
    assert.equal(await getAvailableCredits(database, 'runtime-user', new Date()), 4)
  } finally {
    await mf.dispose()
    rmSync(directory, { recursive: true, force: true })
  }
})

test('actual Worker rejects an invalid environment and production never executes a saved Mock route', { timeout: 30_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'reelbam-environment-'))
  const options = await runtimeOptions(directory)
  options.workers[1].bindings.APP_ENVIRONMENT = 'staging'
  let mf = new Miniflare(options)
  try {
    let binding = await mf.getD1Database('DB', 'web')
    await migrate(binding)
    let database = createDatabase(binding)
    await seed(database)
    const registries = localMockRegistries('test', { nowMs: () => Date.now() })
    const nowMs = Date.now()
    const created = await createGeneration(database, {
      userId: 'runtime-user', idempotencyKey: 'environment-boundary',
      input: { modelId: 'mock-motion', mode: 'text-to-video', prompt: 'environment boundary',
        parameters: { durationSeconds: 5, resolution: '720p' } },
      quote, nowMs, deadlineAtMs: nowMs + 3_600_000,
    }, registries)
    assert.ok(created.ok)
    const invalid = await (await mf.getWorker('video')).scheduled({ cron: '*/1 * * * *' })
    assert.equal(invalid.outcome, 'exception')
    assert.equal((await binding.prepare('select status from video_generations where id = ?').bind(created.generationId).first()).status, 'queued')
    assert.equal((await binding.prepare('select count(*) n from video_attempts').first()).n, 0)
    await mf.dispose()

    options.workers[1].bindings.APP_ENVIRONMENT = 'production'
    mf = new Miniflare(options)
    binding = await mf.getD1Database('DB', 'web')
    database = createDatabase(binding)
    const production = await (await mf.getWorker('video')).scheduled({ cron: '*/1 * * * *' })
    assert.equal(production.outcome, 'ok')
    const parked = await waitUntil(async () => {
      const row = await binding.prepare('select * from video_generations where id = ?').bind(created.generationId).first()
      return row?.status === 'needs_review' ? row : null
    }, 'production unexpectedly executed the saved Mock route')
    assert.equal(parked.error_code, 'provider_adapter_missing')
    const attempts = (await binding.prepare('select * from video_attempts').all()).results
    assert.equal(attempts.length, 1)
    assert.equal(attempts[0].acceptance_status, 'not_submitted')
    assert.equal(attempts[0].provider_request_id, null)
    assert.equal(attempts[0].submitted_at, null)
    assert.equal((await binding.prepare('select count(*) n from video_credit_operations where operation_type = ?').bind('return').first()).n, 0)
    assert.equal((await binding.prepare('select count(*) n from video_provider_costs').first()).n, 0)
    assert.equal((await (await mf.getR2Bucket('VIDEO_BUCKET', 'web')).list()).objects.length, 0)
    assert.equal(await getAvailableCredits(database, 'runtime-user', new Date()), 4)
  }
  finally {
    await mf.dispose()
    rmSync(directory, { recursive: true, force: true })
  }
})
