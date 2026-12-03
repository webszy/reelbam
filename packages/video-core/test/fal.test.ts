import assert from 'node:assert/strict'
import test from 'node:test'
import { falModelRegistry, PRO_I2V, STANDARD_I2V } from '../src/fal-catalog.ts'
import { ModelRegistry } from '../src/model-registry.ts'
import { resolveRetail, estimateCost } from '../src/pricing.ts'
import { ProviderRouter } from '../src/router.ts'
import { FalProviderAdapter } from '../src/providers/fal.ts'
import { falMediaUrl } from '../src/providers/fal-media.ts'
import { ProviderRegistry } from '../src/providers/registry.ts'
import { authorizedTester, generationBudget } from '../src/test-access.ts'
import { generationCatalog } from '../src/catalog.ts'
import { MapperRegistry } from '../src/mappers.ts'
import { klingImageMapper, falVideoMapper } from '../src/providers/kling.ts'
import { ProviderError } from '../src/provider.ts'

const models = falModelRegistry()
const route = models.providerModel(STANDARD_I2V)!
const req = 'r-4242'
const resultUrl = `https://queue.fal.run/fal-ai/kling-video/requests/${req}`
const accepted = { request_id: req, status: 'IN_QUEUE', status_url: `${resultUrl}/status`, response_url: resultUrl, cancel_url: `${resultUrl}/cancel` }
const video = 'https://v3b.fal.media/files/generated.mp4'
const input = { modelId: route.modelId, mode: 'image-to-video', imageAssetId: 'img_1',
  prompt: 'Private prompt', parameters: { durationSeconds: 5, resolution: 'model-default' } }

function fixture(responses: (Response | Error)[], enabled = true) {
  const calls: { url: string, init: RequestInit }[] = []
  const adapter = new FalProviderAdapter({ enabled, key: 'fixture-secret', request: async (url, init = {}) => {
    calls.push({ url: String(url), init })
    const next = responses.shift()
    if (!next || next instanceof Error) throw next
    return next
  } })
  const providers = new ProviderRegistry([adapter])
  const snapshot = new ProviderRouter(models, providers).select(input, STANDARD_I2V)
  const imageUrl = 'https://images.example/input?sig=test'
  const submission = { snapshot, submissionKey: 'key', submittedAtMs: 5000,
    assets: { image: { id: input.imageAssetId, userId: 'owner', contentType: 'image/png', byteSize: 512, width: 320, height: 320 },
      urls: { async resolveForProvider(id: string) { assert.equal(id, input.imageAssetId); return imageUrl } } } }
  return { adapter, calls, providers, snapshot, submission }
}

test('fal submits the documented fields, follows returned queue URLs, validates the result and cancels using PUT', async () => {
  const f = fixture([Response.json(accepted), Response.json({ ...accepted, status: 'IN_PROGRESS' }),
    Response.json({ ...accepted, status: 'COMPLETED', metrics: { inference_time: 12.2 } }),
    Response.json({ video: { url: video, content_type: 'video/mp4', file_name: 'k.mp4', file_size: 1234 } }), Response.json({ status: 'OK' })])
  const started = await f.adapter.submit(f.submission)
  assert.ok(started.kind === 'accepted')
  assert.equal(started.handle.jobId, req)
  assert.doesNotMatch(JSON.stringify(started), /fixture-secret|sig=test|Private prompt/)
  const first = f.calls[0]!
  assert.equal(first.url, `https://queue.fal.run/${route.execution!.endpointId}`)
  assert.equal(first.init.redirect, 'manual')
  assert.deepEqual(JSON.parse(String(first.init.body)), { image_url: 'https://images.example/input?sig=test', prompt: input.prompt, duration: '5',
    negative_prompt: 'blur, distort, and low quality', cfg_scale: 0.5, enable_safety_checker: true })
  assert.deepEqual(await f.adapter.getStatus(started.handle, f.snapshot), { state: 'pending', phase: 'IN_PROGRESS' })
  assert.deepEqual(await f.adapter.getStatus(started.handle, f.snapshot), { state: 'completed', inferenceSeconds: 12.2, cost: { kind: 'unknown' },
    output: { kind: 'remote', url: video, contentType: 'video/mp4', fileName: 'k.mp4', fileSize: 1234 } })
  assert.deepEqual(await f.adapter.cancel(started.handle), { kind: 'confirmed' })
  assert.equal(f.calls.at(-1)?.init.method, 'PUT')
  assert.deepEqual(f.calls.slice(1).map(c => c.url), [accepted.status_url, accepted.status_url, resultUrl, accepted.cancel_url])
  for (const call of f.calls) assert.equal(new Headers(call.init.headers).get('authorization'), 'Key fixture-secret')
})

test('Kling rejects malformed inline input and historical routes without inline capability before sending', async () => {
  const f = fixture([])
  const prefix = 'data:image/png;base64,'
  const encoded = Buffer.alloc(f.submission.assets.image.byteSize).toString('base64')
  for (const source of [prefix + encoded.slice(1), prefix + encoded.replace('=', 'A'), prefix + '!' + encoded.slice(1),
    'data:image/jpeg;base64,' + encoded]) {
    const assets = { ...f.submission.assets, urls: { async resolveForProvider() { return source } } }
    const result = await f.adapter.submit({ ...f.submission, assets })
    assert.ok(result.kind === 'rejected' && result.failure.code === 'invalid_input')
  }
  const snapshot = { ...f.snapshot, execution: { ...f.snapshot.execution! } }
  delete snapshot.execution.supportsBase64Image
  const result = await f.adapter.submit({ ...f.submission, snapshot, assets: { ...f.submission.assets,
    urls: { async resolveForProvider() { return prefix + encoded } } } })
  assert.ok(result.kind === 'rejected' && result.failure.code === 'invalid_input')
  assert.equal(f.calls.length, 0)
})

test('terminal status still requires successful result; missing optional metadata remains absent', async () => {
  for (const [status, result, expected] of [
    [{ error_type: 'content_policy_violation' }, null, 'failed'],
    [{ error: 'Request cancelled' }, null, 'failed'],
    [{}, Response.json({ detail: 'Unsupported input format' }, { status: 400 }), 'failed'],
    [{}, Response.json({ detail: 'invalid image' }, { status: 422 }), 'failed'],
    [{}, Response.json({ video: {} }), 'failed'],
    [{}, Response.json({ video: { url: video } }), 'completed'],
  ] as const) {
    const f = fixture([Response.json(accepted), Response.json({ ...accepted, status: 'COMPLETED', ...status }), ...(result ? [result] : [])])
    const submit = await f.adapter.submit(f.submission)
    assert.ok(submit.kind === 'accepted')
    const observed = await f.adapter.getStatus(submit.handle, f.snapshot)
    assert.equal(observed.state, expected)
    if (observed.state === 'completed') assert.deepEqual(observed.output, { kind: 'remote', url: video })
  }
})

test('a result URL learned from status survives an interrupted read and cannot switch request identity', async () => {
  const f = fixture([
    Response.json({ ...accepted, response_url: null }),
    Response.json({ ...accepted, status: 'COMPLETED' }), new Error('result interrupted'),
    Response.json({ ...accepted, status: 'COMPLETED', response_url: `${resultUrl}-other` }),
    Response.json({ video: { url: video } }),
  ])
  const out = await f.adapter.submit(f.submission)
  assert.ok(out.kind === 'accepted')
  let handle = out.handle
  await assert.rejects(f.adapter.getStatus(handle, f.snapshot, async metadata => { handle = { ...handle, metadata } }),
    (error: unknown) => error instanceof ProviderError && error.code === 'provider_timeout')
  assert.equal(handle.metadata.response_url, resultUrl)
  assert.equal((await f.adapter.getStatus(handle, f.snapshot)).state, 'completed')
  assert.deepEqual(f.calls.slice(1).map(call => call.url), [accepted.status_url, resultUrl, accepted.status_url, resultUrl])

  for (const response_url of [`${resultUrl}-other`, `https://other.example/requests/${req}`]) {
    const g = fixture([Response.json({ ...accepted, response_url: null }), Response.json({ ...accepted, status: 'COMPLETED', response_url })])
    const job = await g.adapter.submit(g.submission)
    assert.ok(job.kind === 'accepted')
    await assert.rejects(g.adapter.getStatus(job.handle, g.snapshot), (error: unknown) => error instanceof ProviderError && error.code === 'invalid_result')
    assert.equal(g.calls.length, 2)
  }
})

test('ambiguous submission and definite rejection are distinct, disabled calls stay offline', async () => {
  for (const res of [new Error('sensitive fixture-secret'), new Response(null, { status: 500 }), Response.json({ status: 'COMPLETED' })]) {
    const f = fixture([res])
    assert.equal((await f.adapter.submit(f.submission)).kind, 'unknown')
    assert.equal(f.calls.length, 1)
  }
  for (const [http, code] of [[401, 'authentication_error'], [402, 'provider_balance'], [413, 'invalid_input'], [422, 'invalid_input'], [429, 'rate_limited']] as const) {
    const f = fixture([Response.json({ detail: 'private upstream response' }, { status: http })])
    const out = await f.adapter.submit(f.submission)
    assert.ok(out.kind === 'rejected')
    assert.equal(out.failure.code, code)
    assert.doesNotMatch(JSON.stringify(out), /private upstream/)
  }
  const closed = fixture([], false)
  assert.equal((await closed.adapter.submit(closed.submission)).kind, 'rejected')
  const missingKey = await new FalProviderAdapter({ enabled: true }).submit(closed.submission)
  assert.ok(missingKey.kind === 'rejected' && missingKey.failure.code === 'authentication_error')
  assert.equal(closed.calls.length, 0)
})

test('hostile queue and media addresses cannot receive credentials', async () => {
  const f = fixture([Response.json({ ...accepted, status_url: 'https://queue.fal.run.example/status' })])
  const out = await f.adapter.submit(f.submission)
  assert.ok(out.kind === 'accepted')
  assert.equal(out.handle.jobId, req)
  assert.equal(out.handle.metadata.status_url, undefined)
  assert.deepEqual(await f.adapter.cancel({ ...out.handle, metadata: { cancel_url: accepted.cancel_url.replace(req, 'other-job') } }), { kind: 'unknown' })
  for (const url of ['https://other.example/path', 'https://queue.fal.run@invalid.example/path', 'http://queue.fal.run/path']) {
    await assert.rejects(f.adapter.getStatus({ ...out.handle, metadata: { status_url: url } }, f.snapshot))
  }
  assert.equal(f.calls.length, 1)
  for (const host of ['fal.media', 'v2.fal.media', 'v3.fal.media', 'v3b.fal.media']) {
    assert.equal(falMediaUrl(`https://${host}/files/output.mp4`).hostname, host)
  }
  assert.equal(falMediaUrl('https://storage.googleapis.com/falserverless/example.mp4').pathname, '/falserverless/example.mp4')
  for (const url of ['https://127.0.0.1/', 'https://[::1]/x', 'https://fal.media.bad.test/x', 'http://fal.media/x',
    'https://unused.fal.media/files/out.mp4', 'https://v3b.fal.media/admin/file', 'https://fal.media:8443/x',
    'https://storage.googleapis.com/other/file']) assert.throws(() => falMediaUrl(url))
})

test('queue redirects leave a submit unconfirmed and never forward the key', async () => {
  const redirect = () => Response.redirect('https://other.example/target', 307)
  const f = fixture([redirect(), Response.json(accepted), redirect()])
  assert.equal((await f.adapter.submit(f.submission)).kind, 'unknown')
  const job = await f.adapter.submit(f.submission)
  assert.ok(job.kind === 'accepted')
  await assert.rejects(f.adapter.getStatus(job.handle, f.snapshot), /Unexpected queue redirect/)
  assert.deepEqual(f.calls.map(({ url, init }) => [new URL(url).hostname, init.redirect]),
    Array(3).fill(['queue.fal.run', 'manual']))
})

test('provider models have independent versioned cost, retail and explicit binding', () => {
  const f = fixture([])
  const other = { ...route, providerId: 'second', providerModelId: 'second-standard', routeId: 'another', priority: 0,
    execution: { ...route.execution!, costRule: { ...route.execution!.costRule, unitPriceMicros: 50_000 } } }
  const second = { ...f.providers.forSnapshot(f.snapshot), id: 'second' }
  const multi = new ModelRegistry(models.listModels(), [route, other])
  const router = new ProviderRouter(multi, new ProviderRegistry([f.adapter, second]))
  assert.equal(router.select(input, STANDARD_I2V).providerId, 'fal')
  assert.equal(estimateCost(router.select(input, 'second-standard').execution!.costRule, 5), 250000)
  const pro = models.providerModel(PRO_I2V)!
  assert.throws(() => new ProviderRouter(models, f.providers).select({ ...input, modelId: pro.modelId }, PRO_I2V))
  const proSnapshot = new ProviderRouter(falModelRegistry(true), f.providers).select({ ...input, modelId: pro.modelId }, PRO_I2V)
  assert.equal(f.providers.forSnapshot(proSnapshot), f.providers.forSnapshot(f.snapshot))
  for (const [r, costs] of [[route, [210000, 420000]], [pro, [350000, 700000]]] as const) {
    assert.deepEqual([5, 10].map(s => estimateCost(r.execution!.costRule, s)), costs)
  }
  for (const billingUnit of ['per_unit', 'tiered', 'per_request'] as const) assert.throws(() => estimateCost({ ...route.execution!.costRule, billingUnit }, 5))
  const defaults = route.execution!.defaultRetail
  assert.deepEqual(resolveRetail(defaults), defaults)
  assert.deepEqual(resolveRetail(defaults, { creditCost: 17 }), { ...defaults, creditCost: 17 })
  assert.throws(() => resolveRetail(defaults, { singlePriceCents: 0 }))
  assert.throws(() => new ProviderRouter(new ModelRegistry(models.listModels(), [{ ...route, enabled: false }, other]), f.providers).select(input, STANDARD_I2V))
  assert.throws(() => new ProviderRouter(new ModelRegistry(models.listModels(), [{ ...route,
    execution: { ...route.execution!, defaultParams: { enable_safety_checker: false } } }]), f.providers).select(input, STANDARD_I2V))
})

test('test access requires both switches and an exact local user ID; absent or malformed caps close admission', () => {
  const env = { GENERATION_TEST_ONLY: 'true', ENABLE_REAL_VIDEO_GENERATION: 'true', GENERATION_TEST_USER_IDS: 'alpha, beta' }
  assert.equal(authorizedTester(env, 'beta'), true)
  assert.equal(authorizedTester(env, 'bet'), false)
  assert.equal(authorizedTester({ ...env, GENERATION_TEST_ONLY: 'false' }, 'alpha'), false)
  assert.equal(authorizedTester({ ...env, ENABLE_REAL_VIDEO_GENERATION: 'false' }, 'alpha'), false)
  assert.deepEqual(generationBudget({ GENERATION_DAILY_BUDGET_MICROS: '-1' }), { maxConcurrent: 0, maxTaskMicros: 0, dailyMicros: 0 })
})

test('disabled fal routes reject new work while their saved adapter stays registered for recovery', () => {
  const f = fixture([])
  const settings = { ENABLE_REAL_VIDEO_GENERATION: 'true', GENERATION_TEST_ONLY: 'true', GENERATION_ENABLE_FAL: 'false' }
  const catalog = generationCatalog(settings, { FAL_KEY: 'test-only' })
  assert.throws(() => new ProviderRouter(catalog.models, catalog.providers).select(input, STANDARD_I2V))
  assert.equal(catalog.providers.forSnapshot(f.snapshot).readyForSubmission?.(), false)
  const web = generationCatalog({ ...settings, GENERATION_ENABLE_FAL: 'true' })
  assert.equal(web.providers.forSnapshot(f.snapshot).readyForSubmission?.(), false)
})

for (const [id, tier] of [[STANDARD_I2V, 'standard'], [PRO_I2V, 'pro']] as const) {
  test(`${tier} maps both allowed durations using the same adapter and returns only documented output`, async () => {
    const f = fixture([Response.json(accepted), Response.json(accepted), Response.json({ ...accepted, status: 'COMPLETED' }),
      Response.json({ video: { url: video, content_type: null }, private_detail: 'ignored' })])
    const catalog = falModelRegistry(true)
    const model = catalog.providerModel(id)!
    for (const seconds of [5, 10]) {
      const snapshot = new ProviderRouter(catalog, f.providers).select({ ...input, modelId: model.modelId,
        parameters: { ...input.parameters, durationSeconds: seconds } }, id, { privateParams: { cfg_scale: 0.8 } })
      const out = await f.adapter.submit({ ...f.submission, snapshot })
      assert.ok(out.kind === 'accepted')
      const payload = JSON.parse(String(f.calls.at(-1)?.init.body))
      assert.equal(f.calls.at(-1)?.url, `https://queue.fal.run/fal-ai/kling-video/v2.5-turbo/${tier}/image-to-video`)
      assert.equal(payload.duration, String(snapshot.input.parameters.durationSeconds))
      assert.equal(payload.cfg_scale, 0.8)
      assert.equal(payload.enable_safety_checker, true)
      assert.equal('tail_image_url' in payload, false)
      if (seconds === 10) {
        const status = await f.adapter.getStatus(out.handle, snapshot)
        assert.ok(status.state === 'completed')
        assert.deepEqual(status.output, { kind: 'remote', url: video })
      }
    }
  })
}

test('model registration rejects missing keys, incompatible mode, invalid capabilities, defaults or endpoint', () => {
  const config = route.execution!
  const { execution: omitted, ...unmapped } = route
  assert.ok(omitted)
  assert.throws(() => new ModelRegistry(models.listModels(), [unmapped]), /requires mapper/)
  for (const bad of [
    { inputMapper: 'missing' }, { outputMapper: 'missing' }, { endpointId: '../bad' },
    { generationDefaults: { durationSeconds: 7, resolution: 'model-default' } },
    { defaultParams: { ...config.defaultParams, duration: 10 } }, { defaultParams: { ...config.defaultParams, cfg_scale: '1' } },
    { defaultParams: { ...config.defaultParams, negative_prompt: 'x'.repeat(2501) } },
    { defaultParams: { ...config.defaultParams, cfg_scale: 1.1 } }, { defaultParams: { cfg_scale: 0.5 } },
    { defaultParams: { ...config.defaultParams, enable_safety_checker: false } },
  ]) assert.throws(() => new ModelRegistry(models.listModels(), [{ ...route, execution: { ...config, ...bad } }]))
  for (const registry of [
    new MapperRegistry([{ ...klingImageMapper, modes: ['text-to-video'] }], [falVideoMapper]),
    new MapperRegistry([klingImageMapper], [{ ...falVideoMapper, modes: ['text-to-video'] }]),
  ]) assert.throws(() => new ModelRegistry(models.listModels(), [route], registry), /mapper unavailable/)
  assert.throws(() => new MapperRegistry([klingImageMapper, klingImageMapper], []), /duplicate/)
})

test('invalid snapshots and unauthorized asset references fail before a queue request', async () => {
  const f = fixture([])
  const bad = [ { ...input, prompt: ' ' }, { ...input, prompt: 'x'.repeat(2501) }, { ...input, imageAssetId: 'https://example.com/image' },
    { ...input, parameters: { ...input.parameters, durationSeconds: 6 } }, { ...input, parameters: { ...input.parameters, durationSeconds: '10' } },
    { ...input, mode: 'reference-to-video', referenceVideoAssetId: 'reference' } ]
  const router = new ProviderRouter(models, f.providers)
  for (const value of bad) assert.throws(() => router.select(value, STANDARD_I2V))
  for (const mode of ['text-to-video', 'multi-image-to-video', 'image-audio-to-video', 'video-to-video']) {
    assert.throws(() => router.select({ ...input, mode }, STANDARD_I2V))
  }
  for (const override of [{ duration: 10 }, { enable_safety_checker: false }, { cfg_scale: '0.5' }, { tail_image_url: 'https://irrelevant.example' }]) {
    assert.throws(() => router.select(input, STANDARD_I2V, { privateParams: override as Record<string, string | number | boolean> }))
  }
  const asset = f.submission.assets
  for (const assets of [{ ...asset, image: { ...asset.image, id: 'img_other' } },
    { ...asset, urls: { async resolveForProvider() { return 'http://example.com/image' } } }]) {
    assert.equal((await f.adapter.submit({ ...f.submission, assets })).kind, 'rejected')
  }
  assert.equal(f.calls.length, 0)
  for (const raw of [{}, { video: {} }, { video: { url: 'https://elsewhere.example/v' } },
    { video: { url: video, file_size: -1 } }, { video: { url: video, content_type: 'image/png' } }]) {
    assert.throws(() => falVideoMapper.map(raw, f.snapshot), (e: unknown) => e instanceof ProviderError && e.code === 'invalid_result')
  }
})

test('an independently registered pair changes the wire format without modifying fal transport', async () => {
  const special = new MapperRegistry([{ ...klingImageMapper, key: 'other-image-v1', async map(value, ctx) {
    assert.ok(ctx.urls && ctx.image)
    return { frame: await ctx.urls.resolveForProvider(ctx.image.id), seconds: value.parameters.durationSeconds }
  } }], [{ ...falVideoMapper, key: 'other-video-v1', map(raw, snap) {
    return falVideoMapper.map({ video: raw }, snap)
  } }])
  const model = { ...route, execution: { ...route.execution!, endpointId: 'fixture/another-model',
    inputMapper: 'other-image-v1', outputMapper: 'other-video-v1' } }
  const responses = [accepted, { ...accepted, status: 'COMPLETED' }, { url: video }]
  let body: unknown
  const adapter = new FalProviderAdapter({ mappers: special, enabled: true, key: 'fixture', request: async (_url, init) => {
    if (init?.body) body = JSON.parse(String(init.body))
    return Response.json(responses.shift())
  } })
  const snapshot = new ProviderRouter(new ModelRegistry(models.listModels(), [model], special),
    new ProviderRegistry([adapter])).select(input, model.providerModelId)
  const out = await adapter.submit({ ...fixture([]).submission, snapshot })
  assert.ok(out.kind === 'accepted')
  assert.deepEqual(body, { frame: 'https://images.example/input?sig=test', seconds: 5 })
  assert.deepEqual(await adapter.getStatus(out.handle, snapshot), { state: 'completed', output: { kind: 'remote', url: video }, cost: { kind: 'unknown' } })
})

test('a persisted revision-one fal route still submits and maps a result using its original mapper keys', async () => {
  const f = fixture([Response.json(accepted), Response.json({ ...accepted, status: 'COMPLETED' }), Response.json({ video: { url: video } })])
  const { inputImageLimits: _limits, modelParams: _params, execution, ...routeV1 } = f.snapshot
  const { generationDefaults: _defaults, imageLimits: _rules, ...config } = execution!
  const snapshot = { ...routeV1, revision: 1, execution: config }
  const out = await f.adapter.submit({ ...f.submission, snapshot })
  assert.ok(out.kind === 'accepted')
  const body = JSON.parse(String(f.calls[0]?.init.body))
  assert.equal(body.negative_prompt, config.defaultParams.negative_prompt)
  assert.equal(body.duration, '5')
  const completed = await f.adapter.getStatus(out.handle, snapshot)
  assert.ok(completed.state === 'completed')
  assert.deepEqual(completed.output, { kind: 'remote', url: video })
})
