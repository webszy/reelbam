import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { crc32 } from 'node:zlib'
import test from 'node:test'
import { eq } from 'drizzle-orm'
import { billingOrders, generationEntitlements, generationPurchaseRefunds } from '../src/schema/billing.ts'
import { insertCatalog, insertGrant, insertGrantTransaction, insertUser, openLedgerDatabase } from './ledger-harness.ts'
import { getAvailableCredits } from '../src/credits/spendable.ts'
import { submitTemplate } from '../../../server/services/video/submit-template.ts'
import { findTemplatePurchase } from '../../../server/services/billing/template-purchase.ts'
import { DEMO_TEMPLATES } from '../../../shared/templates.ts'
import { createGeneration } from '../../../server/services/video/create-generation.ts'
import { resolvePublicTemplateGeneration, type ServerTemplateCatalog } from '../../../server/templates/engine.ts'
import { deleteOwnedImage, expireImages, imageType, MAX_IMAGE_BYTES, ownedInputImage, readImageBody, saveImage } from '../src/video/images.ts'
import { getCreation, listCreations, outputResponse, ownedOutput } from '../src/video/creations.ts'
import { readAttempts, readGeneration, readInflightOutbox } from '../src/video/rows.ts'
import { handleVideoMessage, type VideoEngineDeps } from '../src/video/engine.ts'
import { applyReview, inspectReview } from '../src/video/review.ts'
import { cleanupTerminalObjects } from '../src/video/cleanup.ts'
import { OutputPersistenceError, outputMetadata, type StoredVideoObject } from '../src/video/output.ts'
import { videoAssets, videoGenerations } from '../src/schema/video.ts'
import { falModelRegistry, PRO_I2V, STANDARD_I2V } from '../../video-core/src/fal-catalog.ts'
import { ModelRegistry } from '../../video-core/src/model-registry.ts'
import { resolveImageLimits } from '../../video-core/src/input-image.ts'
import { estimateSnapshotCost } from '../../video-core/src/pricing.ts'
import { listPrivateTemplateConfigs } from '../../../server/templates/private.ts'
import { imageMetadata } from '../src/video/image-metadata.ts'
import { engineDeps } from '../../../workers/video-worker/src/generation-runner.ts'
import { ProviderRegistry } from '../../video-core/src/providers/registry.ts'
import { FalProviderAdapter } from '../../video-core/src/providers/fal.ts'
import { base64InputResolver, inputTransport, inputUrlResolver, serveSignedInput, signInput } from '../../../workers/video-worker/src/input-media.ts'
import { pngFixture } from '../../../tests/fixtures/input-image.ts'
import type { VideoWorkerEnv } from '../../../workers/video-worker/src/bindings.ts'

const photo = pngFixture()
const now = new Date('2026-12-02T08:00:00Z')

async function world(t: { after(fn: () => void): void }, responses: Response[] = [], sourceId = 'video-test:dec') {
  const handle = openLedgerDatabase(':memory:')
  t.after(() => handle.close())
  const db = handle.database
  for (const id of ['alpha', 'beta']) {
    await insertUser(db, id, now)
    await insertGrant(db, { id: `grant-${id}`, userId: id, sourceType: 'promotion', sourceId: `${sourceId}:${id}`, granted: 100, remaining: 100, now })
    await insertGrantTransaction(db, { id: `tx-${id}`, userId: id, grantId: `grant-${id}`, quantity: 100, sourceType: 'promotion', sourceId: `${sourceId}:${id}`, idempotencyKey: `tx-${id}`, now })
  }
  const objects = new Map<string, Uint8Array>()
  const bucket: VideoWorkerEnv['VIDEO_BUCKET'] = {
    async put(key, value) { if (value instanceof Uint8Array) objects.set(key, value) },
    async get(key) { return objects.has(key) ? { body: new Blob([Buffer.from(objects.get(key)!)]).stream(), size: objects.get(key)!.length } : null },
    async head(key) {
      const bytes = objects.get(key)
      return bytes ? { size: bytes.length, checksums: { sha256: Uint8Array.from(createHash('sha256').update(bytes).digest()).buffer } } : null
    }, async delete(key) { objects.delete(key) }, async list() { return { objects: [], truncated: false } },
  }
  const images = []
  for (const id of ['alpha', 'beta']) {
    images.push((await saveImage(db, { async put(key, body) { await bucket.put(key, body) }, delete: key => bucket.delete(key) },
      id, photo, 'image/png', now)).assetId)
  }
  const env = { DB: db.$client, VIDEO_BUCKET: bucket, VIDEO_QUEUE: { async send() {} },
    VIDEO_INPUT_ORIGIN: 'https://app.example', VIDEO_INPUT_SIGNING_KEY: 'fixture-signing-key-long-enough-for-test' }
  const models = falModelRegistry()
  const calls: string[] = []
  const payloads: Record<string, unknown>[] = []
  const providers = new ProviderRegistry([new FalProviderAdapter({ key: 'test-only', enabled: true, request: async (url, init) => {
    calls.push(String(url))
    if (init?.body) payloads.push(JSON.parse(String(init.body)))
    if (!responses.length) throw new Error('interrupted')
    return responses.shift()!
  } })])
  function command(userId: string, key: string, imageAssetId: string, dailyMicros = 210000, maxConcurrent = 1, catalog?: ServerTemplateCatalog) {
    const template = (catalog?.publicTemplates ?? DEMO_TEMPLATES)[0]!
    const result = resolvePublicTemplateGeneration({ slug: template.slug, userInputs: { imageAssetId }, environment: 'test',
      modelRegistry: models, providerRegistry: providers, allowPreview: true,
      owner: { userId, image: { id: imageAssetId, userId, width: 320, height: 320, contentType: 'image/png', byteSize: photo.length } } }, catalog)
    return { userId, idempotencyKey: key, input: result.generationInput, quote: result.creditQuote,
      nowMs: now.getTime(), deadlineAtMs: now.getTime() + 3600_000,
      template: { templateId: result.templateSnapshot.templateId, templateSlug: template.slug, templateTitle: template.title,
        templateVersion: result.templateSnapshot.templateVersion, routeSnapshot: result.routeSnapshot, estimatedCostMicros: result.estimatedCostMicros!,
        singlePriceCents: 199, retailCurrency: 'USD',
        budget: { dailyMicros, maxConcurrent, maxTaskMicros: 210000 } } }
  }
  const deps: VideoEngineDeps = { database: db, environment: 'test', providers, store: { async put() {}, async head() { return null }, async delete() {} },
    fixture: { fixtureId: '', bytes: new Uint8Array(), contentHash: '', contentType: '' }, limits: { pollDelaySeconds: 0 },
    clock: { nowMs: () => now.getTime() }, workerId: 'test', async authorizeInput(task) {
      const image = await ownedInputImage(db, bucket, task.userId, task.imageAssetId!, { forDispatch: true })
      return image ? { image, urls: inputUrlResolver(env, image.id, task.id, now) } : null
    } }
  return { db, handle, images, env, models, providers, command, deps, calls, payloads, objects }
}

test('development inline transport requires a capable model, honors the raw limit and needs no signing secrets', async t => {
  const w = await world(t)
  const { DB, VIDEO_BUCKET, VIDEO_QUEUE } = w.env
  const env = { DB, VIDEO_BUCKET, VIDEO_QUEUE, APP_ENVIRONMENT: 'development', VIDEO_INPUT_TRANSPORT: 'base64' }
  const execution = w.models.providerModel(STANDARD_I2V)!.execution!
  assert.deepEqual(inputTransport(env, execution), { mode: 'base64', maxBytes: 5242880 })
  assert.equal(inputTransport({ ...env, APP_ENVIRONMENT: 'production' }, execution), null)
  const historical = { ...execution }
  delete historical.supportsBase64Image
  assert.equal(inputTransport(env, historical), null)
  assert.equal(inputTransport(env, w.models.providerModel(PRO_I2V)?.execution), null)
  for (const invalid of ['0', '-1', '0.5', '', '5242881']) assert.equal(inputTransport({ ...env, VIDEO_INPUT_BASE64_MAX_BYTES: invalid }, execution), null)
  assert.deepEqual(inputTransport({ ...w.env, VIDEO_INPUT_TRANSPORT: 'signed_url' }, execution), { mode: 'signed_url', maxBytes: MAX_IMAGE_BYTES })
  for (const [mime, bytes] of [
    ['image/jpeg', readFileSync(new URL('../../../public/assets/templates/christmas-snow-effect/poster.jpg', import.meta.url))],
    ['image/webp', readFileSync(new URL('../../../public/exhibition/soft-portrait-still.webp', import.meta.url))],
    ['image/png', photo],
  ] as const) {
    const { assetId } = await saveImage(w.db, { async put(key, bytes) { w.objects.set(key, bytes) }, async delete() {} }, 'alpha', bytes, mime, now)
    const image = await ownedInputImage(w.db, env.VIDEO_BUCKET, 'alpha', assetId, { forDispatch: true })
    assert.ok(image)
    const resolver = base64InputResolver(env, image, bytes.length)
    const encoded = await resolver.resolveForProvider(assetId)
    const prefix = `data:${mime};base64,`
    assert.ok(encoded.startsWith(prefix) && Buffer.from(encoded.slice(prefix.length), 'base64').equals(bytes))
    await assert.rejects(resolver.resolveForProvider(w.images[1]!))
    await assert.rejects(base64InputResolver(env, { ...image, userId: 'beta' }, bytes.length).resolveForProvider(assetId))
    await assert.rejects(base64InputResolver(env, image, bytes.length - 1).resolveForProvider(assetId))
    await assert.rejects(base64InputResolver(env, { ...image, byteSize: 0 }, bytes.length).resolveForProvider(assetId))
    await assert.rejects(base64InputResolver(env, { ...image, contentType: 'text/plain' }, bytes.length).resolveForProvider(assetId))
    const oversized = { ...env, VIDEO_BUCKET: { ...VIDEO_BUCKET, async get() {
      return { size: bytes.length, body: new Blob([bytes, new Uint8Array(1)]).stream() }
    } } }
    await assert.rejects(base64InputResolver(oversized, image, bytes.length).resolveForProvider(assetId), /image_too_large/)
    w.objects.set(`private/inputs/${assetId}`, Buffer.alloc(bytes.length))
    await assert.rejects(resolver.resolveForProvider(assetId))
    w.objects.delete(`private/inputs/${assetId}`)
    await assert.rejects(resolver.resolveForProvider(assetId))
  }
})

test('competing owners reserve the last global budget atomically; retries, private history and price snapshots use the original booking', async (t) => {
  const w = await world(t)
  const deps = { models: w.models, providers: w.providers }
  const commands = ['alpha', 'beta'].map((id, i) => w.command(id, 'same-client-key', w.images[i]!, 210000, 10))
  const created = await Promise.all(commands.map(cmd => createGeneration(w.db, cmd, deps)))
  const winners = created.filter(r => r.ok)
  assert.equal(winners.length, 1, JSON.stringify(created))
  const i = created.findIndex(r => r.ok)
  const winner = winners[0]!
  const command = commands[i]!
  const other = commands[1 - i]!
  assert.equal(await getAvailableCredits(w.db, command.userId, now), 87)
  assert.equal(await getAvailableCredits(w.db, other.userId, now), 100)
  const saved = await readGeneration(w.db, winner.generationId)
  assert.equal(saved?.estimatedCostMicros, 210000)
  assert.equal(saved?.quoteSnapshot.creditAmount, 13)
  assert.equal(saved?.retailCurrency, 'USD')
  const route = w.models.providerModel(STANDARD_I2V)!
  const changed = new ModelRegistry(w.models.listModels(), [{ ...route, enabled: false, execution: {
    ...route.execution!, costRule: { ...route.execution!.costRule, version: 'later', unitPriceMicros: 99_000 },
    defaultParams: { ...route.execution!.defaultParams, cfg_scale: 0.9 },
  } }])
  const replay = await createGeneration(w.db, { ...command, quote: null, deadlineAtMs: 0,
    template: { ...command.template, singlePriceCents: 999 } }, { ...deps, models: changed })
  assert.ok(replay.ok && replay.replay)
  const original = await readGeneration(w.db, winner.generationId)
  assert.equal(original?.singlePriceCents, 199)
  assert.deepEqual(original?.routeSnapshot.execution, route.execution)
  assert.equal(await getCreation(w.db, other.userId, winner.generationId), null)
  assert.equal((await listCreations(w.db, other.userId)).items.length, 0)
  assert.doesNotMatch(JSON.stringify(await getCreation(w.db, command.userId, winner.generationId)), /prompt|negative_prompt|pricing|cost|fal-|endpoint|test-only/)
  const mismatch = await createGeneration(w.db, w.command(command.userId, 'same-client-key', w.images[1 - i]!), deps)
  assert.deepEqual(mismatch, { ok: false, reason: 'idempotency_conflict' })
  assert.deepEqual(await createGeneration(w.db, w.command(command.userId, 'another-key', w.images[1 - i]!), deps), { ok: false, reason: 'asset_not_owned' })
  assert.deepEqual(await createGeneration(w.db, w.command(other.userId, 'new-key', w.images[1 - i]!, 1000000, 1), deps), { ok: false, reason: 'test_limit_reached' })
})

test('a retired template booking retains its identity and replays from the saved request', async (t) => {
  const w = await world(t)
  const old = { ...DEMO_TEMPLATES[0]!, id: 'tmpl_01_night_walk', slug: 'night-walk', title: 'Night Walk', status: 'preview' as const }
  const definition = { ...listPrivateTemplateConfigs()[0]!, templateId: old.id, slug: old.slug,
    templateVersion: 2, prompt: 'Archived fixture prompt.', privateParams: {} }
  const assetId = w.images[0]!
  const command = w.command('alpha', 'retired-request', assetId, 210000, 1, { publicTemplates: [old], privateConfigs: [definition] })
  const created = await createGeneration(w.db, command, w)
  assert.ok(created.ok)
  const before = await readGeneration(w.db, created.generationId)
  const replay = await submitTemplate(w.db, {}, 'alpha', command.idempotencyKey, { templateSlug: old.slug, imageAssetId: assetId }, undefined)
  assert.deepEqual(replay, { id: created.generationId, replay: true })
  assert.deepEqual(await readGeneration(w.db, replay.id), before)
  const history = await getCreation(w.db, 'alpha', replay.id)
  assert.equal(history?.title, old.title)
  assert.equal(history?.templateSlug, old.slug)
  assert.equal(await getAvailableCredits(w.db, 'alpha', now), 87)
})

test('creation filters and keyset pagination preserve same-time siblings, recovery and ledger evidence', async (t) => {
  const w = await world(t)
  const created = await createGeneration(w.db, w.command('alpha', 'library', w.images[0]!), w)
  assert.ok(created.ok)
  const row = (await readGeneration(w.db, created.generationId))!
  for (let i = 0; i < 24; i++) {
    const id = `gen_library_${String(i).padStart(2, '0')}`
    await w.db.insert(videoGenerations).values({ ...row, id, idempotencyKey: id,
      status: i < 22 ? 'failed' : i === 22 ? 'submission_unknown' : 'needs_review',
      errorCode: i < 22 ? 'content_policy' : i === 23 ? 'storage_deadline_exceeded' : null,
      terminalAt: i < 22 ? now : null, errorAt: i !== 22 ? now : null })
  }
  const first = await listCreations(w.db, 'alpha', undefined, undefined, 'failed')
  assert.equal(first.items.length, 20)
  assert.ok(first.next)
  const [time, id] = first.next.split('.')
  await w.db.insert(videoGenerations).values({ ...row, id: 'gen_newer', idempotencyKey: 'gen_newer', status: 'failed',
    terminalAt: now, errorAt: now, errorCode: 'invalid_input', createdAt: new Date(row.createdAt.getTime() + 1000) })
  const rest = await listCreations(w.db, 'alpha', { time: Number(time), id: id! }, undefined, 'failed')
  assert.equal(rest.next, null)
  const ids = [...first.items, ...rest.items].map(item => item.id)
  assert.equal(new Set(ids).size, 22)
  assert.deepEqual(ids, [...ids].sort().reverse())
  assert.ok(first.items.every(item => item.errorCategory === 'content_safety' && item.restoredCredits === null))
  const progress = await listCreations(w.db, 'alpha', undefined, undefined, 'in-progress')
  assert.deepEqual(progress.items.map(item => item.id), [created.generationId])
  const selected = ['gen_library_22', 'gen_library_23']
  const batch = await listCreations(w.db, 'alpha', undefined, undefined, 'all', selected)
  assert.deepEqual(batch.items.map(item => item.status), ['needs_review', 'recovering'])
  assert.equal(batch.items[0]?.errorCategory, 'output_processing')
  assert.equal((await listCreations(w.db, 'alpha', undefined, undefined, 'completed')).hasHistory, true)
  assert.deepEqual(await listCreations(w.db, 'beta', undefined, undefined, 'failed'), { items: [], next: null, hasHistory: false })
  await w.db.update(videoGenerations).set({ templateId: null, templateTitle: null, templateSlug: null }).where(eq(videoGenerations.id, created.generationId))
  const legacy = await getCreation(w.db, 'alpha', created.generationId)
  assert.equal(legacy?.title, 'Video creation')
  assert.equal(legacy?.templateId, null)
  assert.equal((await listCreations(w.db, 'alpha', undefined, undefined, 'in-progress')).items[0]?.id, created.generationId)
})

test('library pages use registered outputs and reflect integrity checks without per-card R2 reads', async (t) => {
  const w = await world(t)
  const created = await createGeneration(w.db, w.command('alpha', 'library-progress', w.images[0]!), w)
  assert.ok(created.ok)
  const row = (await readGeneration(w.db, created.generationId))!
  const checksum = new Uint8Array(32).buffer
  const available = new Set<string>()
  let heads = 0
  const bucket = { async head(key: string) {
    heads++
    return available.has(key) ? { size: 1, httpEtag: '"media"', httpMetadata: { contentType: 'video/mp4' }, checksums: { sha256: checksum } } : null
  } }
  const newer = new Date(row.createdAt.getTime() + 1000)
  for (let i = 0; i < 21; i++) {
    const id = `gen_done_${i}`, key = `private/${id}`
    await w.db.insert(videoAssets).values({ id, userId: 'alpha', kind: 'output_video', status: 'available', objectKey: key,
      contentType: 'video/mp4', byteSize: 1, hashAlgorithm: 'sha256', contentHash: '0'.repeat(64), createdAt: newer })
    available.add(key)
    await w.db.insert(videoGenerations).values({ ...row, id, idempotencyKey: id, createdAt: newer, status: 'succeeded', outputAssetId: id, terminalAt: newer })
  }
  const progress = () => listCreations(w.db, 'alpha', undefined, bucket, 'in-progress')
  const first = await progress()
  assert.deepEqual(first.items.map(item => item.id), [created.generationId])
  assert.equal(first.next, null)
  assert.equal(heads, 0)

  const id = 'gen_done_9', key = `private/${id}`
  const completed = () => listCreations(w.db, 'alpha', undefined, bucket, 'completed')
  const selected = () => listCreations(w.db, 'alpha', undefined, bucket, 'all', [id])
  assert.equal((await completed()).items.length, 20)
  assert.equal(heads, 0)
  await assert.rejects(getCreation(w.db, 'alpha', id, { async head() { throw new Error('R2 read interrupted') } }), /R2 read interrupted/)
  assert.equal((await selected()).items[0]?.status, 'succeeded')
  available.delete(key)
  assert.equal((await getCreation(w.db, 'alpha', id, bucket))?.status, 'needs_review')
  assert.equal((await selected()).items[0]?.videoUrl, null)
  assert.deepEqual((await progress()).items.map(item => item.id), [created.generationId])
  const filtered = await completed()
  assert.equal(filtered.items.length, 20)
  assert.equal(filtered.next, null)
  assert.ok(filtered.items.every(item => item.id !== id && item.fileSizeBytes === 1 && item.completedAt === newer.toISOString()))
  available.add(key)
  assert.equal((await getCreation(w.db, 'alpha', id, bucket))?.status, 'succeeded')
  assert.equal((await selected()).items[0]?.videoUrl, `/api/video/assets/${id}`)
  assert.equal(heads, 2)
})

test('a ten-second private template books and submits its saved duration and parameters after a catalog update', async (t) => {
  const w = await world(t, [Response.json({ request_id: 'historical-job' })])
  const privateConfig = listPrivateTemplateConfigs()[0]!
  const cmd = w.command('alpha', 'historical', w.images[0]!, 1_000_000, 2, {
    privateConfigs: listPrivateTemplateConfigs().map(config => config === privateConfig
      ? { ...config, defaultParameters: { durationSeconds: 10 }, privateParams: { cfg_scale: 0.8, negative_prompt: 'Original' } } : config),
  })
  const route = w.models.providerModel(STANDARD_I2V)!
  const changed = new ModelRegistry(w.models.listModels(), [{ ...route, execution: { ...route.execution!,
    costRule: { ...route.execution!.costRule, unitPriceMicros: 999999 }, defaultParams: { ...route.execution!.defaultParams, cfg_scale: 0.1 } } }])
  cmd.template.budget.maxTaskMicros = 420000
  const mismatch = await createGeneration(w.db, { ...cmd, input: { ...cmd.input, parameters: { ...cmd.input.parameters, durationSeconds: 5 } } }, w)
  assert.deepEqual(mismatch, { ok: false, reason: 'invalid_input' })
  assert.deepEqual(await createGeneration(w.db, { ...cmd, template: { ...cmd.template, estimatedCostMicros: 210000 } }, w),
    { ok: false, reason: 'invalid_quote' })
  const task = await createGeneration(w.db, cmd, { models: changed, providers: w.providers })
  assert.ok(task.ok)
  const saved = (await readGeneration(w.db, task.generationId))!
  assert.equal(saved.estimatedCostMicros, 420000)
  assert.equal(saved.estimatedCostMicros, estimateSnapshotCost(saved.routeSnapshot))
  const start = (await readInflightOutbox(w.db, task.generationId, 'start_submission'))!
  await handleVideoMessage(w.deps, start.payload, 'queue')
  const [payload] = w.payloads
  assert.equal(payload?.duration, '10')
  assert.equal(payload.cfg_scale, 0.8)
  assert.equal(payload.negative_prompt, 'Original')
  assert.doesNotMatch(JSON.stringify(saved.routeSnapshot), /sig=|https:\/\/app.example/)
})

test('real PNG, JPEG and WebP dimensions are taken from the bytes; byte, pixel, template and model limits run before storage', async (t) => {
  const w = await world(t)
  const jpeg = readFileSync(new URL('../../../public/assets/templates/christmas-snow-effect/poster.jpg', import.meta.url))
  const webp = readFileSync(new URL('../../../public/exhibition/soft-portrait-still.webp', import.meta.url))
  assert.deepEqual(imageMetadata(jpeg), { width: 720, height: 1280, contentType: 'image/jpeg', byteSize: jpeg.length })
  assert.equal(imageMetadata(webp)?.width, 320)
  assert.equal(imageMetadata(webp)?.contentType, 'image/webp')
  const info = await ownedInputImage(w.db, w.env.VIDEO_BUCKET, 'alpha', w.images[0]!, { bookingTime: now })
  assert.deepEqual(info, { width: 320, height: 320, id: w.images[0], userId: 'alpha', contentType: 'image/png', byteSize: photo.length })
  const limits = resolveImageLimits(w.models.providerModel(STANDARD_I2V)!.execution!.imageLimits)
  const store = { async put() { assert.fail('invalid image reached R2') }, async delete() {} }
  for (const bytes of [pngFixture(299, 300), pngFixture(300, 1000), pngFixture(8193, 300), pngFixture(5000, 5000)]) {
    await assert.rejects(saveImage(w.db, store, 'alpha', bytes, 'image/png', now, limits), /image_dimensions/)
  }
  for (const bytes of [Buffer.from('GIF89a'), photo.subarray(0, -1), Buffer.concat([photo, Buffer.from('extra')])]) {
    await assert.rejects(saveImage(w.db, store, 'alpha', bytes, 'image/png', now), /invalid_image/)
  }
  const wrongScanlines = Buffer.from(photo)
  wrongScanlines.writeUInt32BE(319, 16)
  wrongScanlines.writeUInt32BE(crc32(wrongScanlines.subarray(12, 29)), 29)
  await assert.rejects(saveImage(w.db, store, 'alpha', wrongScanlines, 'image/png', now, limits), /invalid_image/)
  await assert.rejects(saveImage(w.db, store, 'alpha', photo, 'image/png', now, resolveImageLimits({ mimeTypes: ['image/jpeg'] })), /invalid_image/)
  await assert.rejects(saveImage(w.db, store, 'alpha', Buffer.alloc(MAX_IMAGE_BYTES + 1), 'image/png', now), /image_too_large/)
  for (const id of ['https://example.com/img', '../img_other', w.images[1]!]) {
    assert.equal(await ownedInputImage(w.db, w.env.VIDEO_BUCKET, 'alpha', id, { bookingTime: now }), null)
  }
})

test('previous uploads gain dimensions from matching original bytes; wrong-owner and altered objects cannot backfill', async (t) => {
  const w = await world(t)
  const id = w.images[0]!
  await w.db.update(videoAssets).set({ width: null, height: null }).where(eq(videoAssets.id, id))
  assert.equal(await ownedInputImage(w.db, w.env.VIDEO_BUCKET, 'beta', id, { bookingTime: now }), null)
  await assert.rejects(ownedInputImage(w.db, {}, 'alpha', id, { bookingTime: now, maxBytes: photo.length - 1 }), /image_too_large/)
  assert.equal(await ownedInputImage(w.db, {}, 'alpha', id, { forDispatch: true, maxBytes: photo.length - 1 }), null)
  const key = `private/inputs/${id}`
  const original = w.objects.get(key)!
  w.objects.set(key, original.slice(0, -1))
  assert.equal(await ownedInputImage(w.db, w.env.VIDEO_BUCKET, 'alpha', id, { bookingTime: now }), null)
  w.objects.set(key, original)
  assert.equal((await ownedInputImage(w.db, w.env.VIDEO_BUCKET, 'alpha', id, { bookingTime: now }))?.width, 320)
  assert.equal((await ownedInputImage(w.db, {}, 'alpha', id, { bookingTime: now }))?.height, 320)
})

test('interrupted R2 writes and failed D1 publication remove unpublished rows and objects', async (t) => {
  const w = await world(t)
  for (const failure of ['put', 'publish']) {
    if (failure === 'publish') w.handle.sqlite.exec(`CREATE TRIGGER reject_publish BEFORE UPDATE ON video_assets
      WHEN NEW.status='available' BEGIN SELECT RAISE(ABORT, 'fixture publication failure'); END`)
    const store = { async put(key: string, bytes: Uint8Array) {
      w.objects.set(key, bytes)
      if (failure === 'put') throw new Error('R2 response interrupted')
    }, delete: w.env.VIDEO_BUCKET.delete }
    await assert.rejects(saveImage(w.db, store, 'alpha', photo, 'image/png', now))
    assert.equal(w.objects.size, 2)
    assert.deepEqual((await w.db.select({ status: videoAssets.status }).from(videoAssets)).map(row => row.status), ['available', 'available'])
  }
})

test('revoked images with interrupted deletes stay inaccessible and cron completes cleanup', async (t) => {
  const w = await world(t)
  const bucket = w.env.VIDEO_BUCKET
  const id = w.images[0]!
  assert.equal(await deleteOwnedImage(w.db, bucket, 'beta', id, now), 'not_found')
  await assert.rejects(deleteOwnedImage(w.db, { async delete() { throw new Error('R2 unavailable') } }, 'alpha', id, now))
  assert.equal(await ownedInputImage(w.db, bucket, 'alpha', id, { bookingTime: now }), null)
  assert.deepEqual(await createGeneration(w.db, w.command('alpha', 'revoked', id), w), { ok: false, reason: 'asset_not_available' })
  await expireImages(w.db, bucket, now, 20)
  assert.equal(w.objects.has(`private/inputs/${id}`), false)
  assert.equal(await deleteOwnedImage(w.db, bucket, 'alpha', id, now), 'deleted')
})

test('booking and owner deletion can race without a charged task referencing a deleted image', async (t) => {
  const w = await world(t)
  const id = w.images[0]!
  const [booked, removed] = await Promise.all([
    createGeneration(w.db, w.command('alpha', 'racing-delete', id), w),
    deleteOwnedImage(w.db, w.env.VIDEO_BUCKET, 'alpha', id, now),
  ])
  assert.equal(removed, booked.ok ? 'in_use' : 'deleted')
  assert.equal(w.objects.has(`private/inputs/${id}`), booked.ok)
  assert.equal(await getAvailableCredits(w.db, 'alpha', now), booked.ok ? 87 : 100)
})

test('after a crash or a failed compensation cron reaps abandoned reservations and orphan bytes', async (t) => {
  const w = await world(t)
  let failedKey = ''
  await assert.rejects(saveImage(w.db, { async put(key, bytes) {
    failedKey = key
    w.objects.set(key, bytes)
    throw new Error('upload interrupted')
  }, async delete() { throw new Error('R2 unavailable') } }, 'alpha', photo, 'image/png', now))
  assert.equal((await w.db.select().from(videoAssets).where(eq(videoAssets.objectKey, failedKey)))[0]?.status, 'expired')
  await expireImages(w.db, w.env.VIDEO_BUCKET, now, 20)
  assert.equal(w.objects.has(failedKey), false)
  const id = w.images[0]!
  await w.db.update(videoAssets).set({ status: 'pending', expiresAt: now }).where(eq(videoAssets.id, id))
  await expireImages(w.db, w.env.VIDEO_BUCKET, now, 20)
  assert.equal(w.objects.has(`private/inputs/${id}`), false)
})

test('a task retains its image across upload expiry, rejection or review; the original signed URL still has a finite lifetime', async (t) => {
  const w = await world(t)
  const id = w.images[0]!
  const task = await createGeneration(w.db, w.command('alpha', 'active', id), w)
  assert.ok(task.ok)
  await w.db.update(videoAssets).set({ expiresAt: now }).where(eq(videoAssets.id, id))
  const signed = signInput(w.env, id, task.generationId, now)
  const later = new Date(now.getTime() + 90_000)
  for (const status of ['queued', 'submitting', 'submission_unknown', 'processing', 'storing', 'needs_review']) {
    w.handle.sqlite.prepare(`update video_generations set status=?,error_code=?,error_at=? where id=?`)
      .run(status, status === 'needs_review' ? 'unconfirmed' : null, status === 'needs_review' ? 1 : null, task.generationId)
    await expireImages(w.db, w.env.VIDEO_BUCKET, later, 20)
    assert.equal(await deleteOwnedImage(w.db, w.env.VIDEO_BUCKET, 'alpha', id, later), 'in_use', status)
    assert.equal(w.objects.has(`private/inputs/${id}`), true)
    const response = await serveSignedInput(new Request(signed, { method: 'HEAD' }), w.env, later)
    assert.equal(response.status, ['queued', 'storing'].includes(status) ? 404 : 200)
  }
  assert.equal((await serveSignedInput(new Request(signed, { method: 'POST' }), w.env, later)).status, 404)
  assert.equal((await serveSignedInput(new Request(signed), w.env, new Date(now.getTime() + 7200_000))).status, 404)
  w.handle.sqlite.prepare("update video_generations set status='failed',terminal_at=1 where id=?").run(task.generationId)
  assert.equal((await serveSignedInput(new Request(signed), w.env, later)).status, 404)
  await expireImages(w.db, w.env.VIDEO_BUCKET, later, 1)
  assert.equal(w.objects.has(`private/inputs/${id}`), false)
})

test('an unavailable R2 input is rejected before fal dispatch and returns the local test credits', async (t) => {
  const w = await world(t)
  const id = w.images[0]!
  const task = await createGeneration(w.db, w.command('alpha', 'missing-bytes', id), w)
  assert.ok(task.ok)
  w.objects.delete(`private/inputs/${id}`)
  const { authorizeInput } = engineDeps({ ...w.env, APP_ENVIRONMENT: 'production', FAL_KEY: 'fixture-only',
    GENERATION_TEST_ONLY: 'true', ENABLE_REAL_VIDEO_GENERATION: 'true', GENERATION_TEST_USER_IDS: 'alpha',
    GENERATION_MAX_TASK_COST_MICROS: '210000' })
  const start = (await readInflightOutbox(w.db, task.generationId, 'start_submission'))!
  await handleVideoMessage({ ...w.deps, authorizeInput: authorizeInput! }, start.payload, 'queue')
  const row = await readGeneration(w.db, task.generationId)
  assert.equal(row?.status, 'failed')
  assert.equal(w.calls.length, 0)
  const [entry] = (await listCreations(w.db, 'alpha', undefined, undefined, 'failed')).items
  assert.equal(entry?.chargedCredits, 13)
  assert.equal(entry?.restoredCredits, 13)
  assert.equal(entry?.videoUrl, null)
  assert.equal(await getAvailableCredits(w.db, 'alpha', now), 100)
})

test('input validation lasting longer than the dispatch lease allows one submission across duplicate deliveries', async (t) => {
  const w = await world(t, [Response.json({ request_id: 'slow-input' })])
  const cmd = w.command('alpha', 'slow-input', w.images[0]!)
  const task = await createGeneration(w.db, cmd, w)
  assert.ok(task.ok)
  const start = (await readInflightOutbox(w.db, task.generationId, 'start_submission'))!
  let time = now.getTime()
  const slow: VideoEngineDeps = {
    ...w.deps, limits: { ...w.deps.limits, leaseMs: 120_000 }, clock: { nowMs: () => time },
    async authorizeInput(task, date) {
      const assets = await w.deps.authorizeInput!(task, date)
      time = now.getTime() + 121_000
      return assets
    },
  }
  await Promise.all([handleVideoMessage(slow, start.payload, 'queue'), handleVideoMessage({ ...slow, workerId: 'second' }, start.payload, 'queue')])
  await handleVideoMessage(slow, start.payload, 'queue')
  const attempts = await readAttempts(w.db, task.generationId)
  assert.equal(attempts.length, 1)
  assert.equal(attempts[0]?.submittedAt?.getTime(), time)
  assert.equal(attempts[0]?.providerRequestId, 'slow-input')
  assert.equal((await readGeneration(w.db, task.generationId))?.status, 'processing')
  assert.equal(w.payloads.length, 1)
  assert.equal(await getAvailableCredits(w.db, 'alpha', now), 87)
})

test('a booking that expires during input validation is refunded without dispatch', async (t) => {
  const w = await world(t)
  const cmd = w.command('alpha', 'expired-preflight', w.images[0]!)
  const task = await createGeneration(w.db, cmd, w)
  assert.ok(task.ok)
  const start = (await readInflightOutbox(w.db, task.generationId, 'start_submission'))!
  let time = now.getTime()
  const slow: VideoEngineDeps = { ...w.deps, clock: { nowMs: () => time }, async authorizeInput(task, date) {
    time = cmd.deadlineAtMs
    return w.deps.authorizeInput!(task, date)
  } }
  assert.equal(await handleVideoMessage(slow, start.payload, 'queue'), 'ack')
  assert.equal((await readGeneration(w.db, task.generationId))?.status, 'failed')
  assert.equal(w.calls.length, 0)
  assert.equal(await getAvailableCredits(w.db, 'alpha', new Date(time)), 100)
})

test('a delayed fal result resumes with its validated response URL and original debit after redelivery', async (t) => {
  const job = 'delayed-result', url = `https://queue.fal.run/fal-ai/kling-video/requests/${job}`
  const ready = { request_id: job, status: 'COMPLETED' }
  const w = await world(t, [
    Response.json({ request_id: job, status_url: `${url}/status`, response_url: '' }),
    Response.json({ ...ready, response_url: url }),
    Response.json({ detail: 'Request is still in progress', request_id: job }, { status: 400 }),
    Response.json(ready), Response.json({ video: { url: 'https://v3b.fal.media/files/ready.mp4' } }),
  ])
  const task = await createGeneration(w.db, w.command('alpha', 'delayed-result', w.images[0]!), w)
  assert.ok(task.ok)
  const event = async (kind: 'start_submission' | 'poll_status') => (await readInflightOutbox(w.db, task.generationId, kind))!.payload
  await handleVideoMessage(w.deps, await event('start_submission'), 'queue')
  const poll = await event('poll_status')
  assert.equal(await handleVideoMessage(w.deps, poll, 'queue'), 'ack')
  assert.equal((await readGeneration(w.db, task.generationId))?.status, 'processing')
  assert.equal(await getAvailableCredits(w.db, 'alpha', now), 87)
  const next = await event('poll_status')
  await handleVideoMessage(w.deps, poll, 'queue')
  await handleVideoMessage({ ...w.deps, workerId: 'restarted' }, next, 'queue')
  assert.equal((await readGeneration(w.db, task.generationId))?.status, 'storing')
  assert.equal((await readAttempts(w.db, task.generationId))[0]?.providerRequestId, job)
  assert.deepEqual(w.calls.slice(1), [`${url}/status`, url, `${url}/status`, url])
  assert.equal(w.payloads.length, 1)
  assert.equal(await getAvailableCredits(w.db, 'alpha', now), 87)
})

test('an accepted fal job reporting input-read failure is settled once with its original request ID', async (t) => {
  const url = 'https://queue.fal.run/fal-ai/kling-video/requests/read-failure'
  const w = await world(t, [Response.json({ request_id: 'read-failure', status_url: `${url}/status`, response_url: url }),
    Response.json({ request_id: 'read-failure', status: 'COMPLETED' }), Response.json({ detail: 'input image unavailable' }, { status: 422 })])
  const task = await createGeneration(w.db, w.command('alpha', 'failed-fetch', w.images[0]!), w)
  assert.ok(task.ok)
  const start = (await readInflightOutbox(w.db, task.generationId, 'start_submission'))!
  await handleVideoMessage(w.deps, start.payload, 'queue')
  const poll = (await readInflightOutbox(w.db, task.generationId, 'poll_status'))!
  await handleVideoMessage(w.deps, poll.payload, 'queue')
  await handleVideoMessage(w.deps, start.payload, 'queue')
  assert.equal(w.payloads.length, 1)
  assert.equal((await readGeneration(w.db, task.generationId))?.status, 'failed')
  assert.equal((await readAttempts(w.db, task.generationId))[0]?.providerRequestId, 'read-failure')
  assert.equal(await getAvailableCredits(w.db, 'alpha', now), 100)
})

for (const scenario of ['result_expired', 'cdn_expired', 'refreshed_link', 'lost_put_reply', 'unbound_legacy_hash', 'conflicting_asset'] as const) {
  test(`accepted fal job recovers or parks with one debit and one submission: ${scenario}`, async (t) => {
    const base = 'https://queue.fal.run/fal-ai/kling-video/requests/job'
    const accepted = Response.json({ request_id: 'job', status_url: `${base}/status`, response_url: base })
    const ready = () => Response.json({ request_id: 'job', status: 'COMPLETED' })
    const cdn = 'https://v3b.fal.media/files/'
    const result = (name: string) => Response.json({ video: { url: cdn + name } })
    const gone = () => new Response(null, { status: 410 })
    const responses = scenario === 'result_expired' ? [accepted, ready(), gone(), ready(), gone()] :
      [accepted, ready(), result('old.mp4'), ready(), result('fresh.mp4'), ready(), gone()]
    const w = await world(t, responses)
    const task = await createGeneration(w.db, w.command('alpha', scenario, w.images[0]!), w)
    assert.ok(task.ok)
    const { MOCK_FIXTURE_SHA256: contentHash, MOCK_FIXTURE_BYTES: bytes } = await import('../../../workers/video-worker/src/fixture.ts')
    let object: StoredVideoObject | null = null
    const downloads: string[] = []
    const deps: VideoEngineDeps = { ...w.deps, limits: { pollDelaySeconds: 0, maxStorageAttempts: scenario === 'lost_put_reply' ? 1 : 3 },
      store: { ...w.deps.store, async head() { return object }, async persistRemote(context, descriptor) {
        assert.equal(context.providerRequestId, 'job')
        assert.equal(context.userId, 'alpha')
        downloads.push(descriptor.url)
        if (scenario === 'cdn_expired' || (scenario === 'refreshed_link' && downloads.length === 1)) throw new OutputPersistenceError('output_remote_missing')
        if (scenario === 'refreshed_link' && downloads.length === 2) throw new OutputPersistenceError('storage_unavailable')
        object = { byteSize: bytes.length, contentHash, contentType: 'video/mp4', customMetadata: outputMetadata(context) }
        if (scenario === 'lost_put_reply') throw new OutputPersistenceError('storage_unavailable')
        if (scenario === 'unbound_legacy_hash') {
          delete object.customMetadata
          w.handle.sqlite.prepare(`update video_attempts
            set recovery_metadata=json_set(json_remove(recovery_metadata,'$.outputKey'),'$.contentHash',?)
            where generation_id=?`).run(contentHash, task.generationId)
          throw new OutputPersistenceError('storage_unavailable')
        }
        if (scenario === 'conflicting_asset') await w.db.insert(videoAssets).values({
          id: context.assetId, userId: 'beta', objectKey: context.objectKey, kind: 'output_video', status: 'available',
          byteSize: bytes.length, contentType: 'video/mp4', contentHash, hashAlgorithm: 'sha256', createdAt: now,
        })
        return { byteSize: bytes.length, contentHash, recovered: false, downloadDurationMs: 1, storageDurationMs: 1 }
      } } }
    let last
    for (let i = 0; i < 9; i++) {
      const row = await readGeneration(w.db, task.generationId)
      if (!row || row.status === 'needs_review' || row.status === 'succeeded') break
      const type = row.status === 'queued' ? 'start_submission' : row.status === 'processing' ? 'poll_status' : 'store_output'
      last = (await readInflightOutbox(w.db, task.generationId, type))!.payload
      await handleVideoMessage(deps, last, 'queue')
    }
    assert.ok(last)
    await Promise.all([handleVideoMessage(deps, last, 'queue'), handleVideoMessage(deps, last, 'dlq')])
    const row = await readGeneration(w.db, task.generationId)
    const success = scenario === 'refreshed_link' || scenario === 'lost_put_reply'
    assert.equal(row?.status, success ? 'succeeded' : 'needs_review')
    const errors = { cdn_expired: 'output_remote_missing', result_expired: 'provider_result_expired',
      unbound_legacy_hash: 'storage_object_mismatch', conflicting_asset: 'storage_asset_mismatch' }
    assert.equal(row?.errorCode, success ? null : errors[scenario])
    if (!success) assert.equal(row?.outputAssetId, null)
    if (scenario === 'refreshed_link') assert.deepEqual(downloads, ['old.mp4', 'fresh.mp4', 'fresh.mp4'].map(name => cdn + name))
    if (scenario === 'lost_put_reply') assert.equal(downloads.length, 1)
    if (scenario === 'result_expired') assert.equal(downloads.length, 0)
    const attempts = await readAttempts(w.db, task.generationId)
    assert.equal(attempts.length, 1)
    assert.equal(attempts[0]?.providerRequestId, 'job')
    assert.equal(w.payloads.length, 1)
    assert.equal(await getAvailableCredits(w.db, 'alpha', now), 87)
    assert.equal(w.handle.sqlite.prepare("select count(*) n from video_credit_operations where operation_type='return'").get()?.n, 0)
    assert.equal(w.handle.sqlite.prepare("select count(*) n from video_assets where kind='output_video' and user_id='alpha'").get()?.n, success ? 1 : 0)
    assert.deepEqual(w.handle.sqlite.prepare('select cost_kind from video_provider_costs order by cost_kind').all().map(row => row.cost_kind),
      ['estimated', 'unknown'])
    if (scenario === 'result_expired') {
      const later = new Date(+now + 2 * 86400_000)
      const report = await inspectReview(w.db, task.generationId, later)
      assert.equal(report.concurrent, false)
      assert.equal(report.budgetMicros, 210000)
      const recovered = await applyReview(w.db, { taskId: task.generationId, version: report.version, requestId: 'job',
        action: 'recover', actor: 'reviewer', reason: 'Provider restored the result', evidence: 'case-22' }, 1, later)
      assert.equal(recovered.status, 'processing')
      responses.push(ready(), result('restored.mp4'))
      for (const event of ['poll_status', 'store_output'] as const) {
        const work = await readInflightOutbox(w.db, task.generationId, event)
        assert.ok(work)
        await handleVideoMessage({ ...deps, clock: { nowMs: () => +later } }, work.payload, 'queue')
      }
      assert.equal((await readGeneration(w.db, task.generationId))?.status, 'succeeded')
      assert.equal(w.payloads.length, 1)
    }
    if (scenario === 'cdn_expired') {
      const attempt = attempts[0]!
      const prefix = `private/test/generations/${task.generationId}/attempts/${attempt.id}/`
      const staleTemp = prefix + 'tmp/interrupted.mp4'
      const deleted: string[] = []
      const maintenance = { ...deps, store: { ...deps.store, async list(scope: string) {
        assert.equal(scope, prefix + 'tmp/')
        return { objects: [staleTemp, prefix + 'outputs/remote/output.mp4'].map(key => ({ key, uploadedAtMs: now.getTime() })) }
      }, async delete(key: string) { deleted.push(key) } } }
      await cleanupTerminalObjects(maintenance, new Date(now.getTime() + 23 * 3600_000))
      assert.equal(deleted.length, 0)
      await cleanupTerminalObjects(maintenance, new Date(now.getTime() + 25 * 3600_000))
      assert.deepEqual(deleted, [staleTemp])
      const [review] = await readAttempts(w.db, task.generationId)
      assert.equal(review?.providerRequestId, 'job')
      assert.equal(review?.recoveryMetadata?.remoteOutput, undefined)
    }
  })
}

test('an ordinary grant cannot fund a real test; an expired input is rejected before the charge', async (t) => {
  const w = await world(t, [], 'ordinary-promo')
  const cmd = w.command('alpha', 'unique-key', w.images[0]!)
  assert.deepEqual(await createGeneration(w.db, cmd, w), { ok: false, reason: 'insufficient_credits' })
  await w.db.update(videoAssets).set({ expiresAt: now }).where(eq(videoAssets.id, w.images[0]!))
  assert.deepEqual(await createGeneration(w.db, cmd, w), { ok: false, reason: 'asset_not_available' })
  await expireImages(w.db, w.env.VIDEO_BUCKET, now, 20)
  assert.equal(w.objects.has(`private/inputs/${w.images[0]}`), false)
})

test('simultaneous requests for one image and key share the last budget slot and one debit', async (t) => {
  const w = await world(t)
  const cmd = w.command('alpha', 'same-fal-task', w.images[0]!)
  const results = await Promise.all([createGeneration(w.db, cmd, w), createGeneration(w.db, cmd, w)])
  assert.ok(results[0]?.ok && results[1]?.ok)
  assert.equal(results[0].generationId, results[1].generationId)
  assert.equal(await getAvailableCredits(w.db, 'alpha', now), 87)
})

test('reapplying the Preview grant example never refills a spent smoke-test grant', async (t) => {
  const w = await world(t, [], 'other-promotion')
  const grant = readFileSync(new URL('../../../database/grant-video-test-credits.sql.example', import.meta.url), 'utf8')
    .replaceAll('__REELBAM_USER_ID__', 'alpha')
  w.handle.sqlite.exec(grant)
  const time = new Date()
  await w.db.update(videoAssets).set({ expiresAt: new Date(time.getTime() + 86400_000) })
  const cmd = { ...w.command('alpha', 'smoke-grant', w.images[0]!), nowMs: time.getTime(), deadlineAtMs: time.getTime() + 3600_000 }
  assert.ok((await createGeneration(w.db, cmd, w)).ok)
  w.handle.sqlite.exec(grant)
  const record = w.handle.sqlite.prepare("select remaining_quantity from entitlement_grants where source_id='video-test:night-walk-v01:alpha'").get()
  assert.equal(record?.remaining_quantity, 0)
  assert.equal(w.handle.sqlite.prepare("select count(*) n from entitlement_transactions where source_id='video-test:night-walk-v01:alpha' and transaction_type='grant'").get()?.n, 1)
})

for (const uncertain of [true, false]) {
  test(uncertain ? 'submit timeout parks once and holds budget across midnight' : 'confirmed upstream rejection refunds only once', async (t) => {
    const w = await world(t, uncertain ? [] : [Response.json({}, { status: 422 })])
    const cmd = w.command('alpha', 'submit-once', w.images[0]!)
    const task = await createGeneration(w.db, cmd, w)
    assert.ok(task.ok, JSON.stringify(task))
    const start = (await readInflightOutbox(w.db, task.generationId, 'start_submission'))!
    await Promise.all([handleVideoMessage(w.deps, start.payload, 'queue'), handleVideoMessage(w.deps, start.payload, 'queue')])
    if (uncertain) {
      const poll = (await readInflightOutbox(w.db, task.generationId, 'poll_status'))!
      await handleVideoMessage({ ...w.deps, workerId: 'restart' }, poll.payload, 'queue')
      const nextDay = { ...cmd, idempotencyKey: 'nextday', nowMs: cmd.nowMs + 86400_000, deadlineAtMs: cmd.deadlineAtMs + 86400_000,
        input: { ...cmd.input, imageAssetId: w.images[0]! } }
      await w.db.update(videoAssets).set({ expiresAt: new Date(nextDay.deadlineAtMs + 86400_000) })
      assert.deepEqual(await createGeneration(w.db, nextDay, w), { ok: false, reason: 'test_limit_reached' })
    }
    await handleVideoMessage(w.deps, start.payload, 'queue')
    assert.equal(w.calls.length, 1)
    assert.equal((await readGeneration(w.db, task.generationId))?.status, uncertain ? 'needs_review' : 'failed')
    assert.equal(await getAvailableCredits(w.db, 'alpha', now), uncertain ? 87 : 100)
    assert.equal((await readAttempts(w.db, task.generationId)).length, 1)
  })
}

test('private image signatures are limited to the asset, task and expiry; media Range responses use owned output', async (t) => {
  const w = await world(t)
  const task = await createGeneration(w.db, w.command('alpha', 'signed', w.images[0]!), w)
  assert.ok(task.ok)
  w.handle.sqlite.prepare("update video_generations set status = 'submitting' where id = ?").run(task.generationId)
  const signed = signInput(w.env, w.images[0]!, task.generationId, now)
  assert.deepEqual(Buffer.from(await (await serveSignedInput(new Request(signed), w.env, now)).arrayBuffer()), photo)
  assert.equal((await serveSignedInput(new Request(signed.replace('app.example', 'other.example')), w.env, now)).status, 404)
  assert.equal((await serveSignedInput(new Request(signed.replace(w.images[0]!, w.images[1]!)), w.env, now)).status, 404)
  assert.equal((await serveSignedInput(new Request(signed.replace(task.generationId, 'gen_other')), w.env, now)).status, 404)
  assert.equal((await serveSignedInput(new Request(signed), w.env, new Date(now.getTime() + 7200_000))).status, 404)
  assert.equal(await ownedOutput(w.db, 'beta', w.images[0]!), undefined)
  const digest = createHash('sha256').update(photo).digest()
  const asset = { key: 'test', size: photo.length, taskId: 'gen_12345', templateSlug: 'christmas-snow-effect', hash: digest.toString('hex') }
  const fakeBucket = { async head() { return { size: photo.length, httpEtag: '"abc"', httpMetadata: { contentType: 'video/mp4' },
    checksums: { sha256: Uint8Array.from(digest).buffer } } }, async get(_key: string, options?: { range?: { offset: number, length: number } }) {
    const r = options?.range
    return { size: photo.length, httpEtag: '"abc"', body: new Blob([r ? photo.subarray(r.offset, r.offset + r.length) : photo]).stream() }
  } }
  for (const [header, start, end] of [['bytes=0-5', 0, 5], ['bytes=-3', photo.length - 3, photo.length - 1]] as const) {
    const r = await outputResponse(asset, fakeBucket, new Headers({ range: header }), true)
    assert.equal(r.status, 206)
    assert.equal(r.headers.get('content-range'), `bytes ${start}-${end}/${photo.length}`)
    assert.match(r.headers.get('content-disposition')!, /attachment/)
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), photo.subarray(start, end + 1))
  }
  assert.equal((await outputResponse(asset, fakeBucket, new Headers({ range: 'bytes=99999-' }), false)).status, 416)
  const raced = await outputResponse(asset, { ...fakeBucket, async get() { throw new Error('range unavailable (10039)') } },
    new Headers({ range: 'bytes=0-5' }), false)
  assert.equal(raced.status, 416)
  assert.equal(raced.headers.get('content-range'), `bytes */${photo.length}`)
  assert.equal(raced.headers.get('content-length'), null)
  const emptyHash = createHash('sha256').digest()
  const empty = { ...asset, size: 0, hash: emptyHash.toString('hex') }
  const emptyBucket = { async head() { return { size: 0, httpEtag: '"empty"', httpMetadata: { contentType: 'video/mp4' },
    checksums: { sha256: Uint8Array.from(emptyHash).buffer } } } }
  assert.equal((await outputResponse(empty, emptyBucket, new Headers({ 'if-none-match': '*' }), false, true)).status, 404)
  const filename = await outputResponse({ ...asset, templateSlug: '片段\r\n"clip' }, fakeBucket, new Headers(), true, true)
  assert.equal(filename.headers.get('content-disposition'), 'attachment; filename="reelbam-clip-12345.mp4"')
  assert.equal(imageType(photo), 'image/png')
  assert.equal(imageType(Buffer.from('<html/>')), null)
  await assert.rejects(saveImage(w.db, w.deps.store, 'alpha', photo, 'image/jpeg', now), /invalid_image/)
  await assert.rejects(readImageBody(new Blob([new Uint8Array(MAX_IMAGE_BYTES + 1)]).stream()), /image_too_large/)
})

for (const resolution of ['recover', 'recover-after-cleanup', 'recover-while-cleaning', 'resolve-output-lost'] as const) {
  test(`operator ${resolution} uses the original completed job, fenced outbox and separate cost exposure`, async t => {
    const base = 'https://queue.fal.run/fal-ai/kling-video/requests/job'
    const w = await world(t, [Response.json({ request_id: 'job', status_url: `${base}/status`, response_url: base }),
      Response.json({ request_id: 'job', status: 'COMPLETED' }), Response.json({ video: { url: 'https://v3b.fal.media/files/film.mp4' } })])
    const cmd = w.command('alpha', 'parked-task', w.images[0]!, 420000)
    const booked = await createGeneration(w.db, cmd, w); assert.ok(booked.ok)
    const taskId = booked.generationId
    const later = new Date(now.getTime() + 25 * 3600_000)
    const faulty = { ...w.deps, limits: { pollDelaySeconds: 0, maxStorageAttempts: 1 },
      store: { ...w.deps.store, async persistRemote() { throw new OutputPersistenceError('storage_unavailable') } } }
    for (const event of ['start_submission', 'poll_status', 'store_output', 'store_output'] as const) {
      const row = await readInflightOutbox(w.db, taskId, event); assert.ok(row)
      await handleVideoMessage(faulty, row.payload, 'queue')
    }
    const report = await inspectReview(w.db, taskId, later)
    assert.equal(report.status, 'needs_review'); assert.equal(report.concurrent, false); assert.equal(report.budgetMicros, 210000)
    assert.deepEqual(report.actions, ['recover', 'resolve-output-lost'])
    const action = resolution === 'resolve-output-lost' ? resolution : 'recover'
    const review = { taskId, version: report.version, action, reason: 'Storage incident checked', actor: 'fixture-reviewer', evidence: 'case-101', requestId: 'job' } as const
    await assert.rejects(applyReview(w.db, { ...review, requestId: 'wrong' }, 1, later), /request ID/)
    assert.equal((await createGeneration(w.db, { ...cmd, idempotencyKey: 'no-budget', template: { ...cmd.template, budget: { ...cmd.template.budget, dailyMicros: 210000 } } }, w)).ok, false)
    if (action === 'recover') {
      const other = await createGeneration(w.db, { ...cmd, idempotencyKey: 'freed-slot' }, w); assert.ok(other.ok)
      await assert.rejects(applyReview(w.db, review, 1, later), /concurrent limit/)
      if (resolution === 'recover-after-cleanup' || resolution === 'recover-while-cleaning') {
        await cleanupTerminalObjects({ ...w.deps, store: { ...w.deps.store, async list() {
          if (resolution === 'recover-while-cleaning') await applyReview(w.db, review, 2, later)
          return { objects: [] }
        } } }, later)
        const [saved] = await readAttempts(w.db, taskId)
        assert.equal(Boolean(saved?.recoveryMetadata?.remoteOutput), resolution === 'recover-while-cleaning')
      }
      const resumed = await applyReview(w.db, review, 2, later); assert.equal(resumed.status, 'storing')
      await applyReview(w.db, review, 2, later)
      const row = await readInflightOutbox(w.db, taskId, 'store_output'); assert.ok(row)
      const bytes = await import('../../../workers/video-worker/src/fixture.ts')
      await handleVideoMessage({ ...w.deps, clock: { nowMs: () => later.getTime() }, store: { ...w.deps.store, async head() {
        if (resolution !== 'recover-after-cleanup') return null
        const attempt = resumed.attempts[0]!
        return { byteSize: bytes.MOCK_FIXTURE_BYTES.length, contentHash: bytes.MOCK_FIXTURE_SHA256, contentType: 'video/mp4',
          customMetadata: { schemaVersion: '1', generationTaskId: taskId, assetId: `asset_${taskId}_${attempt.id}`, providerId: 'fal', providerModelId: STANDARD_I2V } }
      }, async persistRemote(ctx) {
        assert.notEqual(resolution, 'recover-after-cleanup')
        assert.equal(ctx.providerRequestId, 'job')
        return { contentHash: bytes.MOCK_FIXTURE_SHA256, byteSize: bytes.MOCK_FIXTURE_BYTES.length, recovered: false, downloadDurationMs: 1, storageDurationMs: 2 }
      } } }, row.payload, 'queue')
      assert.equal((await inspectReview(w.db, taskId, later)).status, 'succeeded')
    } else {
      const resolved = await applyReview(w.db, review, 1, later)
      assert.equal(resolved.status, 'failed'); assert.equal(resolved.budgetMicros, 210000)
      assert.equal((await inspectReview(w.db, taskId, new Date(+later + 86400_000))).budgetMicros, 210000)
      const replay = await applyReview(w.db, review, 1, later)
      assert.equal(replay.credits.filter(c => c.operation === 'return').length, 1); assert.equal(await getAvailableCredits(w.db, 'alpha', later), 100)
      const invoice = { ...review, version: replay.version, action: 'record-cost' as const, evidence: 'invoice-10', bill: { id: 'bill-10', micros: 240000 } }
      const invoiceDate = new Date(+later + 86400_000)
      const reconciled = await applyReview(w.db, invoice, 1, invoiceDate)
      assert.equal(reconciled.budgetMicros, 240000); assert.equal(reconciled.concurrent, false)
      assert.equal((await applyReview(w.db, invoice, 1, invoiceDate)).attempts[0]?.costs?.filter(c => c.costKind === 'actual').length, 1)
      assert.deepEqual((await inspectReview(w.db, taskId, later)).actions, [])
    }
    assert.equal(w.payloads.length, 1)
  })
}

test('uncertain dispatch requires positive absence evidence before a single ledger return', async t => {
  const w = await world(t), booked = await createGeneration(w.db, w.command('alpha', 'uncertain-review', w.images[0]!), w)
  assert.ok(booked.ok)
  const taskId = booked.generationId
  for (const e of ['start_submission', 'poll_status'] as const) await handleVideoMessage(w.deps, (await readInflightOutbox(w.db, taskId, e))!.payload, 'queue')
  const later = new Date(+now + 300000), report = await inspectReview(w.db, taskId, later)
  assert.equal(report.concurrent, true); assert.equal(report.budgetMicros, 210000); assert.deepEqual(report.actions, ['resolve-absent'])
  const cmd = { taskId, version: report.version, action: 'resolve-absent' as const, actor: 'fixture', reason: 'Provider confirmed no acceptance', evidence: 'support-77' }
  await assert.rejects(applyReview(w.db, { ...cmd, evidence: '' }, 1, later), /evidence/)
  await assert.rejects(applyReview(w.db, { ...cmd, action: 'recover' }, 1, later), /unavailable/)
  // Historical checkpoints can record dispatch intent in metadata alone.
  w.handle.sqlite.prepare(`update video_attempts set acceptance_status='not_submitted', submitted_at=null,
    recovery_metadata=json_set(recovery_metadata,'$.phase','dispatch_started') where generation_id=?`).run(taskId)
  const intent = await inspectReview(w.db, taskId, later)
  assert.equal(intent.concurrent, true)
  assert.equal(intent.budgetMicros, 210000)
  const result = await applyReview(w.db, cmd, 1, later); assert.equal(result.status, 'failed'); assert.equal(result.budgetMicros, 0); assert.equal(result.concurrent, false)
  assert.equal((await applyReview(w.db, cmd, 1, later)).credits.filter(op => op.operation === 'return').length, 1)
  assert.equal(w.payloads.length, 1)
})

for (const refundDuringRetry of [false, true]) {
  test(`failed template generation can be retried once; refund during replacement: ${refundDuringRetry}`, async (t) => {
    const responses: Response[] = []
    const w = await world(t, responses)
    const cmd = w.command('alpha', 'first-tab', w.images[0]!, 1_000_000, 4)
    const product = await insertCatalog(w.db, now)
    const orderId = crypto.randomUUID()
    const snapshot = cmd.template.routeSnapshot
    await w.db.insert(billingOrders).values({ ...product, id: orderId, userId: 'alpha', status: 'paid', provider: 'stripe',
      amount: 199, providerPaidAmount: 199, currency: 'USD', providerOrderId: 'pi_fixture', providerCheckoutId: 'cs_test_fixture',
      priceCodeSnapshot: 'single', productNameSnapshot: 'Single generation', entitlementSnapshot: [],
      productSnapshot: { productKey: 'generation_199', providerProductId: 'product_fixture', productType: 'single_generation',
        templateSlug: cmd.template.templateSlug, generation: { successfulGenerations: 1, modelId: snapshot.model.id,
          templateId: cmd.template.templateId, templateVersion: cmd.template.templateVersion,
          generationMode: snapshot.input.mode, normalizedInputs: {}, resolvedParameters: snapshot.input.parameters } },
      createdAt: now, updatedAt: now, fulfilledAt: now, paidAt: now })
    await w.db.insert(generationEntitlements).values({ orderId, templateId: cmd.template.templateId, createdAt: now })
    assert.equal((await listCreations(w.db, 'alpha')).hasHistory, false)
    const book = (idempotencyKey: string) => createGeneration(w.db, { ...cmd, idempotencyKey,
      funding: { fundingSource: 'generate_once', entitlementId: orderId }, quote: { ...cmd.quote, creditAmount: 0 } }, w)
    const concurrent = await Promise.all([book('tab-a'), book('tab-b')])
    const first = concurrent.find(outcome => outcome.ok)
    assert.ok(first?.ok)
    assert.equal(concurrent.filter(outcome => outcome.ok).length, 1)
    const payload = (await readInflightOutbox(w.db, first.generationId, 'start_submission'))!.payload
    const blocked = { ...w.deps, async authorizeInput() { return null } }
    await handleVideoMessage(blocked, payload, 'queue'); await handleVideoMessage(blocked, payload, 'queue')
    assert.equal((await readGeneration(w.db, first.generationId))?.status, 'failed')
    assert.equal(w.calls.length, 0)
    const restored = await findTemplatePurchase(w.db, 'alpha', cmd.template.templateSlug)
    assert.equal(restored?.orderId, orderId)
    assert.equal(restored.state, 'available')
    assert.equal(restored.failedAttempts, 1)
    assert.equal(await findTemplatePurchase(w.db, 'beta', cmd.template.templateSlug), null)
    assert.equal(await findTemplatePurchase(w.db, 'alpha', 'other-template'), null)
    const second = await book('explicit-retry')
    assert.ok(second.ok && second.generationId !== first.generationId)
    if (refundDuringRetry) {
      await w.db.batch([
        w.db.update(billingOrders).set({ status: 'refunded' }).where(eq(billingOrders.id, orderId)),
        w.db.insert(generationPurchaseRefunds).values({ orderId, chargeId: 'ch_refund', refundedAmount: 199,
          chargeAmount: 199, currency: 'USD', updatedAt: now }),
      ])
    }
    const base = 'https://queue.fal.run/fal-ai/kling-video/requests/job'
    responses.push(Response.json({ request_id: 'job', status_url: `${base}/status`, response_url: base }),
      Response.json({ request_id: 'job', status: 'COMPLETED' }), Response.json({ video: { url: 'https://v3b.fal.media/files/video.mp4' } }))
    const { MOCK_FIXTURE_SHA256: contentHash, MOCK_FIXTURE_BYTES: bytes } = await import('../../../workers/video-worker/src/fixture.ts')
    const deps: VideoEngineDeps = { ...w.deps, store: { ...w.deps.store, async persistRemote() {
      return { byteSize: bytes.length, contentHash, recovered: false, downloadDurationMs: 1, storageDurationMs: 1 }
    } } }
    for (const phase of ['start_submission', 'poll_status', 'store_output'] as const) {
      const event = (await readInflightOutbox(w.db, second.generationId, phase))!.payload
      await handleVideoMessage(deps, event, 'queue'); await handleVideoMessage(deps, event, 'queue')
    }
    assert.equal((await readGeneration(w.db, second.generationId))?.status, 'succeeded')
    assert.equal((await w.db.select().from(generationEntitlements))[0]?.consumedGenerationId, second.generationId)
    const entries = (await listCreations(w.db, 'alpha', undefined, w.env.VIDEO_BUCKET)).items
    assert.equal(entries.length, 2)
    assert.ok(entries.every(item => item.fundingSource === 'generate_once'))
    assert.equal(entries.find(item => item.id === first.generationId)?.restoredCredits, 0)
    assert.equal(entries.find(item => item.id === second.generationId)?.status, 'succeeded')
    assert.equal((await book('third-tab')).ok, false)
    assert.equal(w.payloads.length, 1)
    assert.equal(await getAvailableCredits(w.db, 'alpha', now), 100)
    if (refundDuringRetry) assert.equal((await w.db.select().from(generationPurchaseRefunds))[0]?.usedGenerationId, second.generationId)
  })
}
