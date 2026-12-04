import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { createDatabase } from '../packages/data/src/client.ts'
import { insertQueuedGeneration } from '../packages/data/test/ledger-harness.ts'
import { readGeneration } from '../packages/data/src/video/rows.ts'
import { videoGenerations } from '../packages/data/src/schema/video.ts'
import { saveImage } from '../packages/data/src/video/images.ts'
import { getAvailableCredits } from '../packages/data/src/credits/spendable.ts'
import { Miniflare, runtimeOptions, migrate, seed } from '../workers/video-worker/test/local-runtime.mjs'
import { webVideoApi } from '../workers/video-worker/test/web-video-api.mjs'
import { MOCK_FIXTURE_BYTES, MOCK_FIXTURE_SHA256 } from '../workers/video-worker/src/fixture.ts'
import { signInput } from '../workers/video-worker/src/input-media.ts'
import { r2ObjectStore } from '../workers/video-worker/src/storage.ts'
import { pngFixture } from './fixtures/input-image.ts'

const slug = 'christmas-snow-effect', templatePath = `/templates/${slug}`
const evidence = process.env.REELBAM_BROWSER_EVIDENCE

test('loopback guest can book at zero Credits and other guests cannot read the task', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'reelbam-local-guest-'))
  const options = await runtimeOptions(directory, { withApp: true, localWebEntry: true })
  for (const worker of options.workers) Object.assign(worker.bindings, {
    APP_ENVIRONMENT: 'development', LOCAL_VIDEO_GUEST: 'true', ENABLE_REAL_VIDEO_GENERATION: 'true',
    GENERATION_TEST_ONLY: 'true', GENERATION_TEST_USER_IDS: 'local-video-guests', GENERATION_ENABLE_FAL: 'true',
    GENERATION_MAX_CONCURRENT_TASKS: '1', GENERATION_DAILY_BUDGET_MICROS: '210000', GENERATION_MAX_TASK_COST_MICROS: '210000',
  })
  Object.assign(options.workers[1].bindings, { FAL_KEY: 'fixture-only', VIDEO_INPUT_TRANSPORT: 'base64' })
  options.workers[1].outboundService = () => Response.json({ detail: 'fixture refusal' }, { status: 422 })
  const mf = new Miniflare(options)
  t.after(async () => { await mf.dispose(); await rm(directory, { recursive: true, force: true }) })
  const db = await mf.getD1Database('DB', 'web')
  await migrate(db)
  const origin = 'http://localhost:3001'
  async function session() {
    const page = await mf.dispatchFetch(origin + templatePath, { headers: { accept: 'text/html' } })
    const cookie = page.headers.get('set-cookie')
    assert.match(cookie, /HttpOnly/)
    assert.match(await page.text(), /local-video-[a-f0-9]{64}/)
    return cookie.split(';')[0]
  }
  const cookie = await session()
  const accessPath = `/api/video/access?template=${slug}`
  const quote = await (await mf.dispatchFetch(origin + accessPath, { headers: { cookie } })).json()
  assert.equal(quote.enabled, true)
  assert.equal(quote.creditCost, 0)
  assert.equal((await (await mf.dispatchFetch(`https://web.example${accessPath}`, { headers: { cookie } })).json()).tester, false)
  const upload = { method: 'POST', headers: { cookie, origin, 'content-type': 'image/png' }, body: pngFixture() }
  const assetUrl = `${origin}/api/video/assets?template=${slug}`
  assert.equal((await mf.dispatchFetch(assetUrl, { ...upload, headers: { ...upload.headers, origin: 'https://other.example' } })).status, 403)
  const image = await (await mf.dispatchFetch(assetUrl, upload)).json()
  const create = { method: 'POST', headers: { cookie, origin, 'content-type': 'application/json', 'if-match': quote.quoteTag, 'idempotency-key': 'guest-test-once' },
    body: JSON.stringify({ templateSlug: slug, imageAssetId: image.assetId }) }
  const tasks = `${origin}/api/video/generations`
  const accepted = await mf.dispatchFetch(tasks, create)
  assert.equal(accepted.status, 202)
  const { id } = await accepted.json()
  assert.equal((await mf.dispatchFetch(tasks, create)).status, 200)
  assert.equal((await mf.dispatchFetch(`${tasks}/${id}`, { headers: { cookie: await session() } })).status, 404)
  assert.deepEqual(await db.prepare('SELECT quoted_credits, estimated_cost_micros FROM video_generations WHERE id=?').bind(id).first(),
    { quoted_credits: 0, estimated_cost_micros: 210000 })
})

test('local Wrangler web entry forwards a scheduled event to video maintenance on shared D1 and R2', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'reelbam-local-cron-'))
  const mf = new Miniflare(await runtimeOptions(directory, { withApp: true, localWebEntry: true }))
  t.after(async () => { await mf.dispose(); await rm(directory, { recursive: true, force: true }) })
  const binding = await mf.getD1Database('DB', 'web')
  await migrate(binding)
  const db = createDatabase(binding)
  await seed(db)
  const bucket = await mf.getR2Bucket('VIDEO_BUCKET', 'web')
  const { assetId } = await saveImage(db, r2ObjectStore(bucket), 'runtime-user', pngFixture(), 'image/png', new Date(0))
  const web = await mf.getWorker('web')
  assert.equal((await web.scheduled({ cron: '*/1 * * * *' })).outcome, 'ok')
  assert.equal(await bucket.head(`private/inputs/${assetId}`), null)
  assert.equal(await binding.prepare('select status from video_assets where id=?').bind(assetId).first('status'), 'deleted')
})

test('media HEAD preserves the object length through the built Nitro Cloudflare entry', { timeout: 30_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'reelbam-media-head-'))
  const options = await runtimeOptions(directory, { withApp: true })
  const signing = { VIDEO_INPUT_SIGNING_KEY: 'fixture-only-signing-key-32-characters', VIDEO_INPUT_ORIGIN: 'https://web.example' }
  Object.assign(options.workers[1].bindings, signing)
  const mf = new Miniflare(options)
  t.after(async () => { await mf.dispose(); await rm(directory, { recursive: true, force: true }) })
  const binding = await mf.getD1Database('DB', 'web')
  await migrate(binding)
  const db = createDatabase(binding)
  await seed(db)
  const now = new Date(), task = 'gen_media_head', bytes = pngFixture()
  const bucket = await mf.getR2Bucket('VIDEO_BUCKET', 'web')
  const { assetId } = await saveImage(db, r2ObjectStore(bucket), 'runtime-user', bytes, 'image/png', now)
  await insertQueuedGeneration(db, { id: task, userId: 'runtime-user', credits: 1, now })
  await binding.prepare("update video_generations set status='submitting', mode='image-to-video', image_asset_id=? where id=?").bind(assetId, task).run()
  const url = signInput(signing, assetId, task, now)
  const get = await mf.dispatchFetch(url)
  assert.equal(get.status, 200)
  assert.deepEqual(Buffer.from(await get.arrayBuffer()), bytes)
  assert.equal(get.headers.get('content-length'), String(bytes.length))
  const head = await mf.dispatchFetch(url, { method: 'HEAD' })
  assert.equal(head.status, 200)
  assert.equal(head.body, null)
  for (const header of ['content-type', 'content-length', 'cache-control']) assert.equal(head.headers.get(header), get.headers.get(header), header)
  assert.equal((await mf.dispatchFetch(url.replace(/sig=[^&]+/, 'sig=invalid'), { method: 'HEAD' })).status, 404)
  assert.equal((await mf.dispatchFetch(`${signing.VIDEO_INPUT_ORIGIN}/api/video/assets/${assetId}`, { method: 'HEAD' })).status, 401)
})

for (const [device, viewport] of Object.entries({ desktop: { width: 1440, height: 900 }, tablet: { width: 900, height: 1180 }, mobile: { width: 390, height: 844 } })) {
  test(`${device} creation journey with the built Nuxt page, local generation APIs, Queue, Ledger and private R2`, { timeout: 120000 }, async (t) => {
    const { chromium } = createRequire(import.meta.url)(process.env.REELBAM_PLAYWRIGHT || 'playwright')
    const directory = await mkdtemp(join(tmpdir(), 'reelbam-creation-ui-'))
    t.after(() => rm(directory, { recursive: true, force: true }))
    const options = await runtimeOptions(directory, { withApp: true })
    const env = { APP_ENVIRONMENT: 'development', ENABLE_REAL_VIDEO_GENERATION: 'true', GENERATION_TEST_ONLY: 'true',
      GENERATION_TEST_USER_IDS: 'runtime-user,small', GENERATION_MAX_TASK_COST_MICROS: '210000',
      GENERATION_DAILY_BUDGET_MICROS: '1000000', GENERATION_MAX_CONCURRENT_TASKS: '2' }
    const videoWorker = options.workers[1]
    Object.assign(videoWorker.bindings, env, { FAL_KEY: 'fixture-only', VIDEO_INPUT_TRANSPORT: 'base64' })
    let phase = 'IN_QUEUE', rejectImage = false, submissions = 0, creates = 0, uploads = 0
    let release
    const holdMedia = new Promise(resolve => { release = resolve })
    let base, job
    const media = 'https://v3b.fal.media/files/ui-fixture.mp4'
    videoWorker.outboundService = async (req) => {
      if (req.method === 'POST' && new URL(req.url).hostname === 'queue.fal.run') {
        assert.ok((await req.json()).image_url === `data:image/png;base64,${pngFixture().toString('base64')}`)
        submissions++
        if (rejectImage) return Response.json({ detail: 'content_policy' }, { status: 422 })
        job = `ui-fixture-${submissions}`
        base = `https://queue.fal.run/fal-ai/kling-video/requests/${job}`
        return Response.json({ request_id: job, status: phase, status_url: `${base}/status`, response_url: base })
      }
      if (req.url === `${base}/status`) return Response.json({ request_id: job, status: phase })
      if (req.url === base) return Response.json({ video: { url: media, file_size: MOCK_FIXTURE_BYTES.length } })
      if (req.url === media) { await holdMedia; return new Response(MOCK_FIXTURE_BYTES, { headers: { 'content-type': 'video/mp4' } }) }
      throw new Error('Unexpected fixture request')
    }
    const mf = new Miniflare(options)
    t.after(async () => { release(); await mf.dispose() })
    const binding = await mf.getD1Database('DB', 'web'), db = createDatabase(binding)
    await migrate(binding); await seed(db, 26, 'video-test:browser')
    for (const uid of ['small', 'viewer']) await binding.prepare('insert into users(id,clerk_user_id,created_at,updated_at,last_seen_at) values(?,?,unixepoch(),unixepoch(),unixepoch())').bind(uid, `${uid}-clerk`).run()
    const worker = await mf.getWorker('video'), bucket = await mf.getR2Bucket('VIDEO_BUCKET', 'web')
    const web = { ...env, DB: binding, VIDEO_ENGINE: worker, VIDEO_BUCKET: bucket, VIDEO_QUEUE: await mf.getQueueProducer('VIDEO_QUEUE', 'web') }
    const api = await webVideoApi(web)
    async function drive(id, predicate) {
      for (let i = 0; i < 100; i++) {
        const row = await binding.prepare('select status,provider_phase from video_generations where id=?').bind(id).first()
        if (row && predicate(row)) return
        await binding.prepare("update video_outbox set not_before=0,next_retry_at=0 where delivery_status='pending'").run()
        await worker.scheduled({ cron: '*/1 * * * *' })
        await new Promise(resolve => setTimeout(resolve, 80))
      }
      assert.fail('The expected durable task state was not reached')
    }
    const errors = [], ranges = []
    let origin
    async function handle(req, res) {
      const url = new URL(req.url, origin), path = url.pathname
      const owner = /(?:^|; )fixture=(runtime|small|viewer)(?:;|$)/.exec(req.headers.cookie ?? '')?.[1]
      const clerk = owner ? `${owner}-clerk` : null
      if (path === '/api/me') {
        const credits = owner && await getAvailableCredits(db, owner === 'runtime' ? 'runtime-user' : owner, new Date())
        return res.writeHead(owner ? 200 : 401, { 'content-type': 'application/json' }).end(JSON.stringify({ success: !!owner, data: { credits } }))
      }
      if (path.startsWith('/api/video/')) {
        const headers = new Headers(req.headers)
        if (headers.get('origin') === origin) headers.set('origin', 'https://web.example')
        const chunks = []; for await (const chunk of req) chunks.push(chunk)
        const response = await api(req.url, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined }, clerk)
        if (req.method === 'POST' && path.endsWith('/assets')) uploads++
        if (req.method === 'POST' && path.endsWith('/generations')) creates++
        if (req.headers.range && response.status === 206) ranges.push(path)
        res.writeHead(response.status, Object.fromEntries(response.headers))
        if (response.body) Readable.fromWeb(response.body).pipe(res); else res.end()
        return
      }
      const built = await mf.dispatchFetch(new URL(req.url, 'http://web.example'))
      const contentType = built.headers.get('content-type') ?? 'application/octet-stream'
      res.writeHead(built.status, { 'content-type': contentType, 'cache-control': 'no-store' })
      if (contentType.includes('text/html') && clerk) {
        const html = (await built.text()).replace(/(<script[^>]*\bid="__NUXT_DATA__"[^>]*>)([\s\S]*?)(<\/script>)/, (_, start, text, end) => {
          const payload = JSON.parse(text)
          const state = payload.find(obj => obj && Object.hasOwn(obj, '$svideo-session-user'))
          assert.ok(state, 'Expected Nuxt session state')
          state['$svideo-session-user'] = payload.push(clerk) - 1
          return start + JSON.stringify(payload) + end
        })
        return res.end(html)
      }
      res.end(Buffer.from(await built.arrayBuffer()))
    }
    const server = createServer((req, res) => { handle(req, res).catch(error => { errors.push(error.message); res.end() }) })
    server.listen(0, '127.0.0.1'); await once(server, 'listening')
    origin = `http://127.0.0.1:${server.address().port}`
    t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) })
    const browser = await chromium.launch({ channel: 'chrome', headless: true })
    t.after(() => browser.close())
    const context = await browser.newContext({ viewport, isMobile: device !== 'desktop', hasTouch: device !== 'desktop', reducedMotion: 'reduce' })
    const page = await context.newPage(); page.setDefaultTimeout(12000)
    page.on('pageerror', error => errors.push(error.message))
    page.on('response', response => {
      if (response.status() >= 400 && new URL(response.url()).pathname.startsWith('/api/_nuxt_icon/')) errors.push('Creation icon unavailable')
    })
    await page.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => route.abort())
    const session = value => context.addCookies([{ name: 'fixture', value, url: origin, httpOnly: true, sameSite: 'Strict' }])
    const button = name => page.getByRole('button', { name, exact: true })
    const link = name => page.getByRole('link', { name, exact: true })
    const state = name => page.locator(`[data-generator-state="${name}"]`).waitFor()
    const photo = { name: 'studio-portrait.png', mimeType: 'image/png', buffer: pngFixture() }
    const select = async () => {
      await page.waitForFunction(() => document.querySelector('#__nuxt')?.__vue_app__ && !document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$nuxt.isHydrating)
      await page.locator('input[type=file]').setInputFiles(photo)
    }
    const uploaded = () => page.locator('[data-upload-state="ready"]').waitFor()
    async function checkInputPhoto(selector) {
      const dimensions = await page.locator(selector).evaluate(async img => {
        await img.decode()
        return [img.naturalWidth, img.naturalHeight]
      })
      assert.deepEqual(dimensions, [320, 320])
    }
    async function shot(name, target) {
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'No horizontal overflow')
      if (evidence && (device !== 'tablet' || name === 'upload')) {
        await mkdir(evidence, { recursive: true })
        if (target) await target.scrollIntoViewIfNeeded()
        await page.screenshot({ path: join(evidence, `${device}-${name}.png`), animations: 'disabled' })
      }
    }
    await page.goto(origin + templatePath)
    await page.waitForFunction(() => document.querySelector('.cinema-preview img')?.naturalWidth > 0)
    await shot('entry'); await select()
    await page.getByText('Image selected', { exact: true }).waitFor()
    assert.equal(uploads, 0); assert.equal(creates, 0)
    const generate = page.locator('.action-btn--primary')
    await generate.click()
    await button('Close sign in').click()
    await checkInputPhoto('.thumb-frame img')
    assert.equal(new URL(page.url()).pathname, templatePath)
    assert.equal(uploads, 0); assert.equal(creates, 0)
    assert.equal(await binding.prepare('SELECT COUNT(*) AS n FROM billing_orders').first('n'), 0)
    assert.equal(await page.evaluate(() => sessionStorage.getItem('reelbam:login:returnTo')), null)
    await page.locator('.action-btn--secondary').click()
    await page.waitForFunction(async () => {
      const draft = JSON.parse(sessionStorage.getItem('reelbam:photo:guest:christmas-snow-effect'))
      if (!draft) return false
      return new Promise(resolve => {
        const open = indexedDB.open('reelbam-login-photo', 1)
        open.onsuccess = () => { const db = open.result; const req = db.transaction('photos').objectStore('photos').get(draft.key)
          req.onsuccess = () => { db.close(); resolve(!!req.result?.file) } }
      })
    })
    // The external identity step is substituted with a local session cookie. The production draft crosses a full reload.
    assert.equal(await page.evaluate(() => sessionStorage.getItem('reelbam:login:returnTo')), templatePath)
    if (device === 'desktop') {
      await page.reload()
      await button('Close sign in').click()
      await checkInputPhoto('.thumb-frame img')
      await generate.click()
      await button('Close sign in').waitFor()
    }
    await session('runtime')
    await page.goto(`${origin}/login?returnTo=${encodeURIComponent(templatePath)}`)
    await page.waitForURL(url => url.pathname === templatePath)
    await button('Upload image').waitFor(); assert.equal(creates, 0); assert.equal(uploads, 0)
    await page.route('**/api/video/assets?*', route => route.abort(), { times: 1 })
    await button('Upload image').click(); await page.getByText('Upload failed', { exact: true }).waitFor()
    await button('Retry').click(); await uploaded()
    await checkInputPhoto('.thumb-frame img')
    await page.reload(); await uploaded()
    await shot('upload', page.locator('.slot-controls'))
    const submit = page.locator('.action-btn--secondary')
    await submit.click(); await state('queued')
    const id = new URL(page.url()).searchParams.get('creation'); assert.ok(id)
    assert.equal(creates, 1); assert.equal(uploads, 1)
    assert.equal(new URL(await page.locator('link[rel=canonical]').getAttribute('href')).pathname, templatePath)
    assert.doesNotMatch(await page.locator('head').innerHTML(), new RegExp(id))
    phase = 'IN_PROGRESS'; await drive(id, row => row.provider_phase === 'IN_PROGRESS')
    await state('generating'); await page.reload(); await state('generating')
    await page.route(`**/api/video/generations/${id}`, route => route.abort(), { times: 1 }); await page.reload()
    await page.getByText(/Status is temporarily unavailable/).waitFor(); await button('Check existing task').click(); await state('generating')
    phase = 'COMPLETED'; await drive(id, row => row.status === 'storing'); await state('saving')
    assert.equal(await link('Download video').count(), 0)
    await link('View in My Creations').click(); await button('Processing').click()
    await link('View details').click(); await page.locator('.creation.detail h2').waitFor()
    assert.equal(new URL(page.url()).searchParams.get('creation'), id)
    await shot('saving', page.locator('.creation.detail'))
    await page.goto(origin + '/templates'); release()
    await drive(id, row => row.status === 'succeeded')
    await page.goto(origin + '/my-creations'); await button('Completed').click(); await button('Play AI Christmas Snow Effect').waitFor()
    assert.equal(await page.locator('.creation video').count(), 0)
    await button('Play AI Christmas Snow Effect').click(); await page.waitForFunction(() => document.querySelector('.creation video')?.currentTime > 0)
    await link('View details').click()
    const decoded = await page.locator('.creation.detail video').evaluate(async el => {
      await el.play(); el.pause()
      const seeked = new Promise(resolve => el.addEventListener('seeked', resolve, { once: true }))
      el.currentTime = 0.7; await seeked
      return [el.videoWidth, el.videoHeight, el.duration, el.currentTime]
    })
    assert.deepEqual(decoded, [160, 90, 1, 0.7]); assert.ok(ranges.length)
    const downloaded = page.waitForEvent('download'); await link('Download video').click()
    const download = await downloaded
    assert.equal(createHash('sha256').update(await readFile(await download.path())).digest('hex'), MOCK_FIXTURE_SHA256)
    await link('Return to template').click(); await state('completed'); await page.getByText('YOUR REEL', { exact: true }).waitFor()
    await checkInputPhoto('.source-summary img')
    await page.locator('.cinema-preview video').evaluate(el => el.play()); await page.locator('.cinema-preview video').evaluate(el => el.pause())
    await shot('result', page.locator('.result-panel')); await button('Create again').click(); await page.waitForURL(url => !url.searchParams.has('creation'))
    assert.equal(new URL(page.url()).searchParams.has('creation'), false); assert.equal(creates, 1); assert.equal(submissions, 1)
    await select(); await button('Upload image').click(); await uploaded(); rejectImage = true
    await submit.click(); await state('failed'); await page.getByText(/Your credits have been restored/).waitFor()
    assert.match(await page.locator('.status-desc').innerText(), /content safety/i)
    await checkInputPhoto('.locked-input-row img')
    await checkInputPhoto('.cinema-preview img.media-layer')
    await shot('failure', page.locator('.task-status-panel'))
    const rejected = new URL(page.url()).searchParams.get('creation'); assert.notEqual(rejected, id)
    assert.equal(await getAvailableCredits(db, 'runtime-user', new Date()), 13)
    await page.goto(origin + '/my-creations'); await page.locator('.creation').nth(1).waitFor()
    await shot('library', page.locator('.filters')); await button('Failed').click(); await page.getByText('Your credits have been restored.').waitFor()
    assert.equal(await page.locator('.creation').count(), 1)
    await button('Processing').click(); await page.getByText('No creations in progress.').waitFor()
    await page.goto(origin + templatePath + '?creation=' + id); await state('completed')
    assert.equal(creates, 2); assert.equal(submissions, 2)
    if (device === 'desktop') {
      await button('Create again').click(); await page.waitForURL(url => !url.searchParams.has('creation')); await select(); await button('Upload image').click(); await uploaded()
      rejectImage = false; await submit.click()
      await page.waitForURL(url => !!url.searchParams.get('creation'))
      const second = new URL(page.url()).searchParams.get('creation')
      await drive(second, row => row.status === 'succeeded'); await state('completed')
      assert.notEqual(second, id)
      const old = await readGeneration(db, rejected)
      for (let i = 0; i < 20; i++) {
        const historicalId = `gen_history_${i}`
        await db.insert(videoGenerations).values({ ...old, id: historicalId, idempotencyKey: historicalId, createdAt: new Date(old.createdAt.getTime() - 86400000) })
      }
      await page.goto(origin + '/my-creations'); await page.locator('.creation').nth(19).waitFor()
      await page.route('**/api/video/generations?*before=*', route => route.fulfill({ status: 503, body: '{}' }), { times: 1 })
      await button('Load more').click(); await button('Try again').click(); await page.locator('.creation').nth(22).waitFor()
      assert.equal(await page.locator('.creation').count(), 23)
      await button('Completed').click(); await page.locator('.creation').nth(1).waitFor()
      for (const target of [id, second]) {
        const card = page.locator(`[data-task="${target}"]`)
        await card.getByRole('button', { name: 'Play AI Christmas Snow Effect' }).click()
        await card.locator('video').waitFor(); assert.equal(await page.locator('.creation video').count(), 1)
      }
      const output = await binding.prepare('select a.object_key from video_assets a join video_generations g on g.output_asset_id=a.id where g.id=?').bind(id).first()
      await bucket.delete(output.object_key)
      await page.goto(origin + templatePath + '?creation=' + id); await state('needs_review')
      assert.equal(await link('Download video').count(), 0)
      await bucket.put(output.object_key, MOCK_FIXTURE_BYTES, { httpMetadata: { contentType: 'video/mp4' }, sha256: MOCK_FIXTURE_SHA256 })
      await button('Check existing task').click(); await state('completed')
      assert.equal(submissions, 3); assert.equal(creates, 3)
    }
    await session('small'); await page.goto(origin + templatePath); await page.getByText(/Insufficient Credits/).waitFor(); assert.ok(await submit.isDisabled())
    await page.goto(origin + '/my-creations'); await page.getByText('No creations yet').waitFor()
    await session('viewer'); await page.goto(origin + templatePath); await page.getByText('Balance: 0 Credits').waitFor(); assert.ok(await submit.isDisabled())
    await page.goto(`${origin}/my-creations?creation=${id}`); await page.getByText(/unavailable for this account/).waitFor()
    assert.equal(await page.locator('.creation video').count(), 0)
    await session('runtime'); web.GENERATION_ENABLE_FAL = 'false'; await page.goto(origin + templatePath)
    await page.getByText(/video model is currently unavailable/).waitFor(); assert.ok(await submit.isDisabled())
    await context.clearCookies(); await page.goto(origin + '/my-creations'); await button('Sign in to see your videos').waitFor()
    assert.equal(await page.locator('.creation, .nav-credits').count(), 0)
    await session('runtime'); await page.reload()
    await page.locator(`[data-task="${id}"]`).waitFor()
    if (device === 'desktop') {
      await page.locator(`[data-task="${id}"]`).getByRole('button', { name: 'Play AI Christmas Snow Effect' }).click()
      await page.locator('.creation video').waitFor()
      // The fixture drives the same reactive owner that the Clerk observer updates, without navigation.
      await session('viewer')
      await page.evaluate(() => { document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$nuxt.payload.state['$svideo-session-user'] = 'viewer-clerk' })
      await page.getByText('No creations yet').waitFor()
      assert.equal(await page.locator('.creation, .creation video').count(), 0)
      await page.waitForFunction(() => document.querySelector('.nav-credits')?.textContent === '0 Credits')
    }
    assert.deepEqual(errors, [])
    console.info(JSON.stringify({ device, viewport, browser: browser.version(), uploads, creates, fixtureSubmissions: submissions,
      decoded, rangeStatus: 206, downloadSha256: MOCK_FIXTURE_SHA256, remainingTestCredits: await getAvailableCredits(db, 'runtime-user', new Date()), realProviderCalls: 0 }))
  })
}
