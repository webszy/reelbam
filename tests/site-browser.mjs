import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Miniflare, runtimeOptions } from '../workers/video-worker/test/local-runtime.mjs'
import { pngFixture } from './fixtures/input-image.ts'
import { listPrivateTemplateConfigs } from '../server/templates/private.ts'

const origin = 'http://127.0.0.1:8787'
const simulator = '/preview/single-image-generator'

test('shipped public assets contain public template data and keep private execution on the server', async () => {
  const directory = new URL('../.output/public/', import.meta.url)
  const files = (await readdir(directory, { recursive: true })).filter(path => /\.(?:m?js|map|html|css|json|txt)$/i.test(path))
  assert.ok(files.some(file => file.startsWith('_nuxt/') && file.endsWith('.js')))
  const privateText = listPrivateTemplateConfigs().flatMap(template => [template.prompt, template.privateParams?.negative_prompt])
    .filter(value => typeof value === 'string')
  for (const file of files) {
    const text = await readFile(new URL(file, directory), 'utf8')
    assert.equal(privateText.some(value => text.includes(value.slice(0, 55))), false, `Private prompt in ${file}`)
    assert.ok(!/unitPriceMicros|estimatedCostMicros|fal-kling-25-turbo-standard-i2v|queue\.fal\.run|fal\.media\/files\/|\/api\/video\/input\/img_[\w-]+\?/.test(text), file)
    assert.ok(!/FAL_KEY|VIDEO_INPUT_SIGNING_KEY|NUXT_CLERK_SECRET_KEY|CREEM_(?:API_KEY|WEBHOOK_SECRET)|GENERATION_TEST_USER_IDS|runtime-clerk|fixture-only-signing-key/.test(text), file)
    if (process.env.REELBAM_EXPECT_GENERATOR_PREVIEW !== '1') {
      assert.ok(!text.includes(simulator) && !text.includes('Preview state controls') && !text.includes('Failed (Retry)'), `Simulator in ${file}`)
    }
  }
})

async function builtPage(t, enablePreview) {
  const directory = await mkdtemp(join(tmpdir(), 'reelbam-routes-'))
  let runtime, browser, page
  t.after(async () => {
    try {
      if (page && !page.isClosed()) {
        await page.goto('about:blank')
        await page.unrouteAll({ behavior: 'wait' })
      }
    } finally {
      await browser?.close()
      await runtime?.dispose()
      await rm(directory, { recursive: true, force: true })
    }
  })
  const options = await runtimeOptions(directory, { withApp: true })
  Object.assign(options.workers[0].bindings, { APP_ENVIRONMENT: 'production',
    NUXT_PUBLIC_SITE_URL: 'https://reelbam.example', NUXT_PUBLIC_GENERATOR_PREVIEW: String(enablePreview) })
  runtime = new Miniflare(options)
  const { chromium } = createRequire(import.meta.url)(process.env.REELBAM_PLAYWRIGHT || 'playwright')
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  page = await browser.newPage({ reducedMotion: 'reduce' })
  const writes = [], errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url())
    if (url.origin !== origin) return route.abort()
    if (request.method() === 'POST') { writes.push(url.pathname); return route.fulfill({ status: 403, body: '' }) }
    const result = await runtime.dispatchFetch(url, { method: request.method() })
    const headers = Object.fromEntries(result.headers)
    delete headers['content-length']
    delete headers['content-encoding']
    return route.fulfill({ status: result.status, headers, body: Buffer.from(await result.arrayBuffer()) })
  })
  return { page, writes, errors }
}

test('a signed-in Clerk callback returns to the exact destination even if its router navigation is repeated', async t => {
  const { page } = await builtPage(t, false)
  for (const destination of ['/', '/pricing?pack=small&tag=a%2Fb#credits']) {
    const login = new URL('/login', origin)
    login.searchParams.set('returnTo', destination)
    await page.goto(login.href)
    await page.waitForFunction(() => document.querySelector('#__nuxt')?.__vue_app__?.config.globalProperties.$nuxt.isHydrating === false)
    const waiting = new URL(page.url())
    assert.equal(waiting.pathname, '/login')
    assert.equal(waiting.searchParams.get('returnTo'), destination)
    await page.evaluate(() => {
      const { $router, $nuxt } = document.querySelector('#__nuxt').__vue_app__.config.globalProperties
      // Model Clerk settling its callback while the app is already navigating away.
      const stop = $router.beforeResolve((to, from) => {
        if (from.name === 'login' && to.name !== 'login') {
          stop()
          void $router.replace(from.fullPath)
        }
      })
      $nuxt.payload.state['$svideo-session-user'] = 'signed-in-fixture'
    })
    await page.waitForURL(url => url.href === origin + destination, { timeout: 12000 })
    await page.locator('.auth-page').waitFor({ state: 'detached', timeout: 12000 })
  }
})

test('new and historical single-generation checkout returns show the order on its template without submitting a task', async t => {
  const { page, writes } = await builtPage(t, false)
  const slug = 'christmas-snow-effect', order = 'order-once-fixture'
  const path = `/templates/${slug}?order=${order}`
  await page.route('**/api/video/access?**', route => route.fulfill({ json: {
    tester: true, enabled: true, uploadAllowed: true, purchase: { orderId: order, state: 'available', paymentStatus: 'paid', availableCount: 1 },
  } }))
  await page.route(`**/api/billing/orders/${order}`, route => route.fulfill({ json: {
    success: true, data: { orderId: order, status: 'paid', fulfillment: 'fulfilled', generationState: 'available',
      generation: { quantity: 1, durationSeconds: 5, taskId: null, compatible: true }, productType: 'single_generation', templateSlug: slug },
  } }))
  for (const landing of [path, `/pricing?order=${order}`]) {
    await page.goto(origin + landing)
    await page.waitForFunction(() => document.querySelector('#__nuxt')?.__vue_app__?.config.globalProperties.$nuxt.isHydrating === false)
    await page.evaluate(() => { document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$nuxt.payload.state['$svideo-session-user'] = 'buyer-fixture' })
    await page.waitForURL(origin + '/templates/' + slug)
    const dialog = page.getByRole('dialog', { name: 'Payment successful!' })
    await dialog.getByRole('button', { name: 'Upload Photo' }).waitFor()
    assert.equal(await dialog.locator('img').getAttribute('src'), `/assets/templates/${slug}/poster.jpg`)
    await dialog.getByText('1 video generation · 5 seconds').waitFor()
  }
  await page.keyboard.press('Escape')
  await page.waitForURL(origin + '/templates/' + slug)
  await page.reload()
  await page.waitForFunction(() => document.querySelector('#__nuxt')?.__vue_app__?.config.globalProperties.$nuxt.isHydrating === false)
  await page.evaluate(() => { document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$nuxt.payload.state['$svideo-session-user'] = 'buyer-fixture' })
  assert.equal(await page.getByRole('dialog').count(), 0)
  assert.deepEqual(writes, [])
})

test('credit return waits for ledger evidence in one dialog and continues without creating a task', async t => {
  const { page, writes } = await builtPage(t, false)
  const order = 'credit-order', slug = 'christmas-snow-effect'
  const confirmed = Promise.withResolvers()
  let reads = 0
  await page.route(`**/api/billing/orders/${order}`, async route => {
    const data = { orderId: order, templateSlug: slug, productType: 'credit_pack', status: 'paid', fulfillment: 'fulfilled' }
    if (++reads > 1) {
      await confirmed.promise
      data.credits = { purchased: 50, available: 57 }
    }
    await route.fulfill({ json: { success: true, data } })
  })
  await page.goto(origin + `/templates/${slug}?order=${order}`)
  await page.waitForFunction(() => document.querySelector('#__nuxt')?.__vue_app__?.config.globalProperties.$nuxt.isHydrating === false)
  await page.evaluate(() => { document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$nuxt.payload.state['$svideo-session-user'] = 'credit-buyer' })
  const dialog = page.getByRole('dialog')
  try {
    await dialog.getByRole('button', { name: 'Confirming payment...' }).waitFor()
    assert.ok(await dialog.getByRole('button', { name: 'Confirming payment...' }).isDisabled())
    await dialog.evaluate(el => { el.dataset.initialDialog = 'yes' })
  } finally { confirmed.resolve() }
  await dialog.getByText('+50 Credits', { exact: true }).waitFor()
  await dialog.getByText('57 Credits', { exact: true }).waitFor()
  assert.equal(await dialog.getAttribute('data-initial-dialog'), 'yes')
  await dialog.getByRole('button', { name: 'Continue Creating' }).click()
  await page.waitForURL(origin + '/templates/' + slug)
  assert.deepEqual(writes, [])
})

test('a signed-in buyer with a selected photo can open checkout while generation is off', async t => {
  const { page, writes } = await builtPage(t, false)
  const slug = 'christmas-snow-effect'
  const order = '12345678-1234-4123-8123-123456789abc'
  const checkoutUrl = 'https://checkout.stripe.com/c/pay/cs_test_fixture'
  const intents = []
  const releaseCheckout = Promise.withResolvers()
  let paid = false, sessionOpen = false
  await page.route('**/api/billing/credit-packs', route => route.fulfill({ json: { purchasable: [], templates: [slug] } }))
  await page.route('**/api/video/access?**', route => route.fulfill({ json: {
    checkoutOnly: true, tester: false, enabled: false, uploadAllowed: false,
    purchase: paid ? { orderId: order, state: 'available', paymentStatus: 'paid', availableCount: 1, failedAttempts: 0 }
      : sessionOpen ? { orderId: order, state: 'pending', paymentStatus: 'pending', availableCount: 0, resumeKey: 'verified-key' } : null,
  } }))
  await page.route('**/api/billing/checkout', async route => {
    intents.push(route.request().postDataJSON())
    if (intents.length === 1) {
      await releaseCheckout.promise
      return route.fulfill({ status: 503, json: { success: false, code: 'SERVICE_UNAVAILABLE' } })
    }
    sessionOpen = true
    return route.fulfill({ json: { success: true, data: { orderId: order, checkoutUrl } } })
  })
  await page.route(`**/api/billing/orders/${order}`, route => route.fulfill({ json: { success: true,
    data: { orderId: order, status: 'paid', fulfillment: 'fulfilled', productType: 'single_generation', templateSlug: slug,
      generationState: 'available', generation: { quantity: 1, durationSeconds: 5, taskId: null, compatible: true } } } }))
  await page.goto(origin)
  await page.waitForFunction(() => document.querySelector('#__nuxt')?.__vue_app__?.config.globalProperties.$nuxt.isHydrating === false)
  await page.evaluate(async slug => {
    const { $nuxt, $router } = document.querySelector('#__nuxt').__vue_app__.config.globalProperties
    Object.assign($nuxt.$config.public, { stripePaymentEnabled: true, clerkConfigured: true })
    Object.assign($nuxt.payload.state, { '$svideo-session-user': 'buyer', '$svideo-session-ready': true })
    window.open = () => null
    await $router.push('/templates/' + slug)
  }, slug)
  await page.locator('input[type=file]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: pngFixture() })
  const buy = page.getByRole('button', { name: /Generate once/i })
  try {
    await Promise.all([page.waitForRequest('**/api/billing/checkout', { timeout: 10000 }), buy.click({ timeout: 10000 })])
    assert.equal(await buy.isDisabled(), true)
    assert.equal(await buy.getAttribute('aria-busy'), 'true')
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 850 })
      const [button, ring] = await buy.evaluate(el => [el, el.querySelector('[aria-hidden=true]')].map(node => node.getBoundingClientRect().toJSON()))
      assert.ok(ring?.width > 0 && ring.width === ring.height)
      assert.ok(Math.abs(button.x + button.width / 2 - ring.x - ring.width / 2) < 1)
      assert.ok(Math.abs(button.y + button.height / 2 - ring.y - ring.height / 2) < 1)
    }
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    assert.equal(await buy.locator('[aria-hidden=true]').evaluate(el => getComputedStyle(el).animationName), 'spin')
    assert.equal(await page.getByText('Preparing checkout…', { exact: true }).isVisible(), false)
    await buy.evaluate(button => button.click())
    assert.equal(intents.length, 1)
  } finally {
    releaseCheckout.resolve()
  }
  await page.getByText('Checkout could not be opened. Please try again.', { exact: true }).waitFor()
  assert.equal(await buy.getAttribute('aria-busy'), null)
  await buy.click()
  const link = page.getByRole('link', { name: /Continue to Stripe Checkout/ })
  await link.waitFor()
  const checkOrder = page.getByRole('button', { name: 'Check existing order' })
  await checkOrder.waitFor()
  await page.getByRole('link', { name: 'Learn more', exact: true }).click()
  await page.locator('#faq-uploaded-photos[open]').waitFor()
  assert.ok(await checkOrder.isEnabled())
  assert.ok(await page.getByRole('button', { name: /Resume checkout/i }).isEnabled())
  assert.ok(await page.getByText('photo.png', { exact: true }).isVisible())
  assert.equal(await link.getAttribute('href'), checkoutUrl)
  assert.deepEqual(intents, [{ templateSlug: slug }, { templateSlug: slug }])
  paid = true
  await Promise.all([page.waitForRequest('**/api/billing/orders/' + order), checkOrder.click()])
  await page.getByRole('dialog', { name: 'Payment successful!' }).getByRole('button', { name: 'Maybe later' }).click()
  await page.getByText('You have 1 paid generation available.').waitFor()
  assert.equal(await page.getByRole('button', { name: /Generate now.*Already paid · 1 generation/i }).isDisabled(), true)
  assert.deepEqual(writes, [])
})

test('ordinary visits show paid quantity, require a photo and book only the selected entitlement', async t => {
  const { page, writes } = await builtPage(t, false)
  const slug = 'christmas-snow-effect', posts = []
  const purchase = { state: 'available', orderId: 'paid-fixture', paymentStatus: 'paid', availableCount: 2, imageRequired: false }
  await page.route('**/api/video/access?**', route => route.fulfill({ json: {
    tester: true, enabled: true, uploadAllowed: true, creditCost: 13, availableCredits: 50, quoteTag: '"fixture"', purchase,
  } }))
  await page.route('**/api/me', route => route.fulfill({ json: { success: true, data: { credits: 50 } } }))
  await page.route('**/api/video/assets?**', route => route.fulfill({ json: { assetId: 'img_fixture' } }))
  await page.route('**/api/video/generations', route => {
    posts.push(route.request().postDataJSON())
    return route.fulfill({ json: { id: 'gen_fixture' } })
  })
  await page.route('**/api/video/generations/gen_fixture', route => route.fulfill({ json: { id: 'gen_fixture', templateSlug: slug, status: 'queued' } }))
  await page.goto(origin)
  await page.waitForFunction(() => document.querySelector('#__nuxt')?.__vue_app__?.config.globalProperties.$nuxt.isHydrating === false)
  await page.evaluate(async slug => {
    const { $nuxt, $router } = document.querySelector('#__nuxt').__vue_app__.config.globalProperties
    Object.assign($nuxt.payload.state, { '$svideo-session-user': 'buyer', '$svideo-session-ready': true })
    localStorage.setItem(`reelbam:payment-return:buyer:${slug}:old-order`, String(Date.now()))
    await $router.push('/templates/' + slug)
  }, slug)
  await page.getByText('You have 2 paid generations available.').waitFor()
  const primary = page.getByRole('button', { name: /Generate now.*Already paid · 2 generations/ })
  assert.equal(await primary.isDisabled(), true)
  await page.getByText('Upload a photo to use your paid generation.').waitFor()
  assert.equal(await page.getByRole('dialog').count(), 0)
  assert.equal(await page.getByText('Check existing order').count(), 0)
  await page.locator('input[type=file]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: pngFixture() })
  await page.getByText('Use your paid generation at no additional cost.').waitFor()
  assert.equal(await page.getByRole('button', { name: /Generate with credits.*13 Credits.*Balance: 50 Credits/ }).isEnabled(), true)
  await primary.click()
  await page.waitForURL(url => url.searchParams.get('creation') === 'gen_fixture')
  assert.deepEqual(posts, [{ templateSlug: slug, imageAssetId: 'img_fixture', fundingSource: 'generate_once', entitlementId: purchase.orderId }])
  assert.deepEqual(writes, [])
})

test('template FAQ anchors preserve the photo and query, open on repeat visits and respect motion preferences', async t => {
  const { page, writes, errors } = await builtPage(t, false)
  const hash = '#faq-uploaded-photos'
  for (const [slug, width, motion] of [
    ['christmas-snow-effect', 1280, 'no-preference'],
    ['cinematic-portrait', 390, 'reduce'],
  ]) {
    await page.setViewportSize({ width, height: 844 })
    await page.emulateMedia({ reducedMotion: motion })
    const url = origin + '/templates/' + slug + '?source=faq'
    const deepLink = motion === 'reduce'
    const response = await page.goto(deepLink ? url + hash : url)
    assert.equal(response.status(), 200)
    const ssrLinks = await page.evaluate(html => {
      const doc = new DOMParser().parseFromString(html, 'text/html')
      return Array.from(doc.querySelectorAll('.faq-answer a'), a => [a.textContent, a.getAttribute('href')])
    }, await response.text())
    assert.deepEqual(ssrLinks, [['Privacy Policy', '/privacy'], ['Terms of Service', '/terms'],
      ['Payment & Refund Policy', '/refund-policy'], ['Payment & Refund Policy', '/refund-policy']])
    const summary = page.locator(hash + ' summary')
    if (deepLink) {
      await page.locator(hash + '[open]').waitFor()
      await summary.click()
    }
    await page.waitForFunction(() => document.querySelector('#__nuxt')?.__vue_app__?.config.globalProperties.$nuxt.isHydrating === false)
    await page.locator('input[type=file]').setInputFiles({ name: 'kept.png', mimeType: 'image/png', buffer: pngFixture() })
    const photo = page.getByRole('img', { name: 'Selected input: kept.png' })
    const src = await photo.getAttribute('src')
    const learn = page.getByRole('link', { name: 'Learn more', exact: true })
    assert.equal(new URL(await learn.getAttribute('href'), url).href, url + hash)
    assert.equal(await page.locator('#create a[href="/privacy"], #create a[href="/refund-policy"]').count(), 0)
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.privacy-icon')).maskImage !== 'none')
    const layout = await learn.evaluate(a => {
      const notice = a.closest('p')
      const text = document.createRange()
      text.selectNodeContents(a.previousSibling)
      return {
        copy: notice.innerText.replace(/\s+/g, ' ').trim(),
        lineOffset: a.getBoundingClientRect().top - text.getClientRects()[0].top,
        width: notice.clientWidth,
        overflow: document.documentElement.scrollWidth - innerWidth,
      }
    })
    assert.equal(layout.copy, 'Photos are processed privately to generate your video. Learn more')
    assert.ok(Math.abs(layout.lineOffset) < 2, JSON.stringify({ viewport: width, ...layout }))
    assert.ok(layout.overflow <= 0)
    await learn.focus()
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.activeElement?.matches('#faq-uploaded-photos[open] summary'))
    await page.waitForFunction(() => {
      const { top, bottom } = document.activeElement.getBoundingClientRect()
      return top >= 0 && bottom <= innerHeight
    })
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior), motion === 'reduce' ? 'auto' : 'smooth')
    assert.equal(await photo.getAttribute('src'), src)
    assert.equal(page.url(), url + hash)
  }
  assert.deepEqual(writes, [])
  assert.deepEqual(errors, [])
})

test('product routes, homepage slots, concept bookmarks, purchase actions and SEO in Chrome', { timeout: 120000 }, async t => {
  const { page, writes, errors } = await builtPage(t, false)
  async function visit(path, status = 200) {
    const response = await page.goto(origin + path)
    assert.equal(response.status(), status, path)
    return response
  }
  const canonical = () => page.locator('link[rel=canonical]').getAttribute('href')
  const noindex = () => page.locator('meta[name=robots]').getAttribute('content')
  await visit('/')
  assert.match(await page.title(), /ReelBam/)
  assert.equal(await canonical(), 'https://reelbam.example/')
  await page.waitForFunction(() => document.querySelector('#__nuxt')?.__vue_app__ && !document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$nuxt.isHydrating)
  assert.equal(await page.locator('.wall-tile').count(), 16)
  const links = []
  for (let i = 0; i < 16; i++) {
    links.push(await page.locator('#selected-film').getAttribute('href'))
    await page.getByRole('button', { name: 'Next template' }).click()
  }
  assert.equal(new Set(links).size, 16)
  assert.equal(await page.locator('#selected-film').getAttribute('href'), links[0])
  assert.equal(links[0], '/templates/christmas-snow-effect')
  for (const href of links.slice(1)) {
    assert.match(href, /^\/demo_templates\?template=/)
    await visit(href)
    assert.match(await noindex(), /noindex/)
    assert.match(await page.locator('.concept-art').innerText(), /Coming soon/)
    assert.equal(await page.locator('.test-action').count(), 0)
  }
  await page.waitForFunction(() => document.querySelector('#__nuxt')?.__vue_app__ && !document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$nuxt.isHydrating)
  await page.locator('input[type=file]').setInputFiles({ name: 'concept.png', mimeType: 'image/png', buffer: pngFixture() })
  await page.getByText('Image selected', { exact: true }).waitFor()
  const replace = page.getByRole('button', { name: 'Replace', exact: true })
  const remove = page.getByRole('button', { name: 'Remove', exact: true })
  const tooltip = page.locator('[data-slot="content"] [data-slot="text"]')
  for (const action of [replace, remove]) {
    assert.equal(await action.innerText(), '')
    const icon = action.locator('.iconify')
    await page.waitForFunction(el => getComputedStyle(el).maskImage !== 'none', await icon.elementHandle())
    await action.hover()
    await tooltip.filter({ hasText: await action.getAttribute('aria-label') }).waitFor()
  }
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), replace.click()])
  await chooser.setFiles({ name: 'replacement.png', mimeType: 'image/png', buffer: pngFixture() })
  await page.getByText('replacement.png', { exact: true }).waitFor()
  await replace.focus()
  await page.keyboard.press('Tab')
  await tooltip.filter({ hasText: /^Remove$/ }).waitFor()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Click to upload or drag and drop an image' }).waitFor()
  await visit('/demo_templates')
  await visit('/demo_templates?template=unknown-concept', 404)
  await visit('/templates')
  assert.equal(await canonical(), 'https://reelbam.example/templates')
  await page.locator('a[href="/templates/christmas-snow-effect"]').first().click()
  await page.waitForURL('**/templates/christmas-snow-effect')
  for (const slug of ['christmas-snow-effect', 'cinematic-portrait']) {
    const response = await visit(`/templates/${slug}`)
    if (slug === 'christmas-snow-effect') {
      assert.equal(await canonical(), `https://reelbam.app/templates/${slug}`)
      const html = await response.text()
      const metadata = await page.evaluate(source => {
        const doc = new DOMParser().parseFromString(source, 'text/html')
        const meta = key => doc.querySelector(`meta[name="${key}"],meta[property="${key}"]`)?.content
        return { title: doc.title, h1: doc.querySelector('h1')?.textContent, description: meta('description'),
          og: meta('og:title'), twitter: meta('twitter:title'), ogImage: meta('og:image'), twitterImage: meta('twitter:image') }
      }, html)
      assert.equal(metadata.title, 'AI Christmas Snow Effect Video Generator | ReelBam')
      assert.equal(metadata.h1, 'AI Christmas Snow Effect')
      assert.equal(metadata.description, "Turn your photos into magical Christmas videos with AI. Add falling snow, warm holiday lights, and cinematic motion with ReelBam's Christmas Snow Effect.")
      assert.equal(metadata.og, metadata.title)
      assert.equal(metadata.twitter, metadata.title)
      assert.equal(metadata.ogImage, 'https://reelbam.app/assets/templates/christmas-snow-effect/poster.jpg')
      assert.equal(metadata.twitterImage, metadata.ogImage)
      for (const config of listPrivateTemplateConfigs()) assert.ok(!html.includes(config.prompt.slice(0, 55)))
      assert.equal(await page.locator('h1').textContent(), 'AI Christmas Snow Effect')
      assert.equal(await page.locator('meta[name=robots][content*=noindex]').count(), 0)
      assert.equal(await page.locator('.cinema-preview video').count(), 0)
      assert.match(await page.locator('.cinema-preview').innerText(), /sample video coming soon/i)
    } else {
      assert.equal(await canonical(), `https://reelbam.example/templates/${slug}`)
      assert.match(await noindex(), /noindex, nofollow/)
    }
    assert.equal(await page.locator('meta[property="og:url"]').getAttribute('content'), await canonical())
    const primary = page.locator('.action-btn--primary'), credits = page.locator('.action-btn--secondary')
    assert.match(await primary.innerText(), /Generate once/i)
    assert.equal(await primary.isDisabled(), true)
    assert.match(await primary.evaluate(e => getComputedStyle(e).backgroundColor), /248, 106, 36/)
    assert.equal(await credits.isVisible(), true)
    assert.match(await credits.innerText(), /credits/i)
    assert.equal(await page.locator('.preview-controls').count(), 0)
  }
  await visit('/templates/night-walk', 404)
  await visit('/sitemap.xml')
  assert.ok((await page.locator('loc').allTextContents()).includes('https://reelbam.app/templates/christmas-snow-effect'))
  assert.doesNotMatch(await page.content(), /night-walk|cinematic-portrait/)
  await visit('/templates/unknown-template', 404)
  await visit('/pricing')
  assert.equal(await canonical(), 'https://reelbam.example/pricing')
  await visit('/pricing?order=fixture')
  assert.match(await noindex(), /noindex/)
  for (const path of ['/login', '/my-creations', '/terms', '/privacy', '/refund-policy']) {
    await visit(path)
    assert.equal(await page.locator('h1').isVisible(), true, path)
    assert.match(await noindex(), /noindex/)
    assert.equal(await page.locator(`a[href="${simulator}"]`).count(), 0)
  }
  await visit(simulator, 404)
  assert.deepEqual(writes, [])
  assert.deepEqual(errors, [])
})

test('runtime preview flag only exposes the simulator in a Preview build', { timeout: 45000 }, async t => {
  const { page, writes, errors } = await builtPage(t, true)
  const response = await page.goto(origin + simulator)
  if (process.env.REELBAM_EXPECT_GENERATOR_PREVIEW === '1') {
    assert.equal(response.status(), 200)
    assert.match(response.headers()['x-robots-tag'], /noindex/)
    assert.match(await page.locator('meta[name=robots]').getAttribute('content'), /noindex/)
    const controls = page.getByRole('complementary', { name: 'Preview state controls' })
    if (!await controls.getByRole('button', { name: 'Completed', exact: true }).isVisible()) await controls.locator('.controls-toggle').click()
    await controls.getByRole('button', { name: 'Completed', exact: true }).click()
    await page.locator('[data-generator-state=completed]').waitFor()
  } else {
    assert.equal(response.status(), 404)
    assert.equal(await page.locator('.preview-controls').count(), 0)
  }
  assert.deepEqual(writes, [])
  assert.deepEqual(errors, [])
})
