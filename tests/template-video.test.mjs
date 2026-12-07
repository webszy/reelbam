import assert from 'node:assert/strict'
import test from 'node:test'
import { computed, effectScope, reactive, ref, shallowRef, watch } from 'vue'
import { createRouter, createMemoryHistory } from 'vue-router'
import { useTemplateVideo } from '../app/composables/useTemplateVideo.ts'
import { useBillingCheckout } from '../app/composables/useBillingCheckout.ts'
import { useCreationHistory } from '../app/composables/useCreationHistory.ts'
import { useCreationTask } from '../app/composables/useCreationTask.ts'
import { returnMessage } from '../shared/creation.ts'
import { openLedgerDatabase } from '../packages/data/test/ledger-harness.ts'
import { saveImage } from '../packages/data/src/video/images.ts'
import { getAvailableCredits } from '../packages/data/src/credits/spendable.ts'
import { seed } from '../workers/video-worker/test/local-runtime.mjs'
import { webVideoApi } from '../workers/video-worker/test/web-video-api.mjs'
import { pngFixture } from './fixtures/input-image.ts'
import { reconcileLoginPhotos } from '../app/utils/video-draft.ts'

test('only the returning template can claim a guest photo and a different account clears its handle', () => {
  const prefix = 'reelbam:photo:'
  const guestKey = `${prefix}guest:christmas-snow-effect`
  const draft = JSON.stringify({ key: 'photo', expires: Date.now() + 60_000 })
  const entries = new Map([[guestKey, draft], [`${prefix}guest:cinematic-portrait`, draft],
    [`${prefix}user_A:christmas-snow-effect`, '{}'], ['reelbam:video:user_A:christmas-snow-effect', '{}']])
  const previous = globalThis.sessionStorage
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, writable: true, value: {
    get length() { return entries.size },
    key: index => [...entries.keys()][index],
    getItem: key => entries.get(key), setItem: (key, value) => entries.set(key, value), removeItem: key => entries.delete(key),
  } })
  try {
    reconcileLoginPhotos('user_A', '/templates/christmas-snow-effect')
    assert.equal(JSON.parse(entries.get(guestKey)).owner, 'user_A')
    assert.equal(entries.has(`${prefix}guest:cinematic-portrait`), false)
    reconcileLoginPhotos('user_B', '/templates/christmas-snow-effect')
    assert.deepEqual([...entries.keys()], ['reelbam:video:user_A:christmas-snow-effect'])
    entries.set(guestKey, draft)
    reconcileLoginPhotos('user_B', null)
    assert.equal(entries.has(guestKey), false)
  } finally { globalThis.sessionStorage = previous }
})

const flush = () => new Promise(setImmediate)
const allow = { purchase: null, enabled: true, uploadAllowed: true, tester: true, creditCost: 13, quoteTag: '"quote-13"', testCredits: 26, reason: null }
function photo(name) { return { name, file: new File([name], name, { type: 'image/png' }), mimeType: 'image/png', sizeBytes: name.length } }
function page(request, { storage = new Map(), owner = 'tester', query = {}, additional, replace = (route, query) => { route.query = query } } = {}) {
  const scope = effectScope()
  const route = reactive({ query })
  const states = new Map()
  const mounts = [], unmounts = []
  const doc = new EventTarget(), win = new EventTarget()
  doc.visibilityState = 'visible'
  Object.assign(globalThis, { ref, shallowRef, computed, watch, document: doc, window: win,
    $fetch: async (path, options) => path === '/api/me' ? { success: true, data: { credits: 26 } } : request(path, options),
    useState: (k, init) => { if (!states.has(k)) states.set(k, ref(k === 'video-session-user' ? owner : init())); return states.get(k) },
    useLoginModal: () => ({ isOpen: ref(false), open() {} }), useRoute: () => route,
    useRouter: () => ({ currentRoute: ref(route), replace: async ({ query }) => replace(route, query) }),
    onMounted: fn => mounts.push(fn), onBeforeUnmount: fn => unmounts.push(fn),
    sessionStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) },
  })
  const form = scope.run(() => useTemplateVideo('christmas-snow-effect'))
  const extra = scope.run(() => additional?.(route))
  scope.run(() => mounts.forEach(mount => mount()))
  return { form, route, doc, win, extra, close() { unmounts.forEach(unmount => unmount()); scope.stop() } }
}

const result = (id, status = 'succeeded') => ({ id, status, templateSlug: 'christmas-snow-effect', restoredCredits: null })

test('upload precedes explicit creation; unconfirmed create survives refresh with the same asset and key', async (t) => {
  const storage = new Map(), creates = []
  let uploads = 0
  const request = async (path, options) => {
    switch (path) {
      case '/api/video/access': return allow
      case '/api/video/assets': uploads++; return { assetId: 'img_a' }
      case '/api/video/assets/img_a': assert.equal(options.method, 'HEAD'); return
      case '/api/video/generations/lookup': return { id: null }
      case '/api/video/generations':
        creates.push({ key: options.headers['idempotency-key'], body: options.body })
        if (creates.length === 1) throw new Error('lost response')
        return { id: 'gen_a' }
      case '/api/video/generations/gen_a': return result('gen_a')
      default: assert.fail(path)
    }
  }
  const a = photo('a.png'), b = photo('b.png')
  const first = page(request, { storage })
  await flush()
  first.form.selectImage(a)
  await first.form.start()
  assert.equal(creates.length, 0)
  await first.form.upload()
  const savedPhoto = first.form.selected.value
  assert.equal(savedPhoto.previewUrl, '/api/video/assets/img_a')
  assert.equal(savedPhoto.name, a.name)
  await Promise.all([first.form.start(), first.form.start()])
  first.form.selectImage(b)
  first.form.selectImage(null)
  assert.equal(first.form.selected.value, savedPhoto)
  first.close()
  const next = page(request, { storage })
  t.after(next.close)
  await flush()
  assert.equal(next.form.inputLocked.value, true)
  next.form.selectImage(b)
  assert.equal(next.form.selected.value.name, a.name)
  assert.equal(creates.length, 1)
  await next.form.start()
  await flush()
  assert.deepEqual(creates[0], creates[1])
  assert.equal(uploads, 1)
  assert.equal(next.form.task.value.id, 'gen_a')
  await next.form.reset()
  assert.equal(next.form.creationId.value, null)
  assert.equal(creates.length, 2)
})

test('a failed first status read after a confirmed creation never starts another task', async (t) => {
  let submits = 0
  const { form, close } = page(async path => {
    if (path === '/api/video/access') return allow
    if (path === '/api/video/assets') return { assetId: 'img_a' }
    if (path === '/api/video/generations') { submits++; return { id: 'gen_a' } }
    throw new Error('status temporarily unavailable')
  })
  t.after(close)
  await flush()
  form.selectImage(photo('a.png'))
  await form.upload(); await form.start(); await flush()
  assert.equal(form.task.value, null)
  assert.equal(form.creationId.value, 'gen_a')
  await form.start()
  assert.equal(submits, 1)
})

test('an interrupted navigation keeps the accepted task recoverable by its original key', async (t) => {
  let navigate = false, posts = 0, key
  const { form, close } = page(async (path, options) => {
    if (path === '/api/video/access') return allow
    if (path === '/api/video/assets') return { assetId: 'img_a' }
    if (path === '/api/video/generations') { posts++; key = options.headers['idempotency-key']; return { id: 'gen_a' } }
    if (path === '/api/video/generations/lookup') { assert.equal(options.headers['idempotency-key'], key); return { id: 'gen_a' } }
    return result('gen_a')
  }, { replace(route, query) { if (navigate) route.query = query } })
  t.after(close)
  await flush()
  form.selectImage(photo('a.png'))
  await form.upload()
  await form.start()
  assert.equal(form.pending.value?.key, key)
  navigate = true
  await form.start()
  assert.equal(form.creationId.value, 'gen_a')
  assert.equal(form.pending.value, null)
  assert.equal(posts, 1)
})

test('generation requires a recoverable key before the first debit, even across a reload', async (t) => {
  const ledger = openLedgerDatabase(':memory:')
  t.after(() => ledger.close())
  const db = ledger.database, owner = 'runtime-user'
  await seed(db, 26, 'video-test:browser-storage')
  const { assetId } = await saveImage(db, { async put() {}, async delete() {} }, owner, pngFixture(), 'image/png', new Date())
  const api = await webVideoApi({ DB: db.$client, VIDEO_BUCKET: {}, VIDEO_QUEUE: { async send() {} },
    VIDEO_ENGINE: { async fetch() { return new Response(null, { status: 204 }) } }, APP_ENVIRONMENT: 'test',
    ENABLE_REAL_VIDEO_GENERATION: 'true', GENERATION_TEST_ONLY: 'true', GENERATION_TEST_USER_IDS: owner,
    GENERATION_DAILY_BUDGET_MICROS: '1000000', GENERATION_MAX_CONCURRENT_TASKS: '2', GENERATION_MAX_TASK_COST_MICROS: '210000' })
  let storageFailure = 'quota'
  const storage = new class extends Map {
    set(key, value) {
      if (key.startsWith('reelbam:video:')) {
        if (storageFailure === 'quota') throw new Error('QuotaExceededError')
        if (storageFailure === 'discard') return this
      }
      return super.set(key, value)
    }
  }()
  let posts = 0
  const request = async (path, options) => {
    if (path === '/api/video/access') return (await api(`${path}?template=christmas-snow-effect`)).json()
    if (path === '/api/video/assets') return { assetId }
    if (path === `/api/video/assets/${assetId}`) return
    if (path === '/api/video/generations') {
      posts++
      const response = await api(path, { method: 'POST', headers: { ...options.headers, 'content-type': 'application/json' },
        body: JSON.stringify(options.body) })
      assert.equal(response.status, 202)
      throw new Error('lost reply after debit')
    }
    return (await api(path, { headers: options.headers })).json()
  }
  const first = page(request, { storage })
  await t.waitFor(() => assert.equal(first.form.access.value?.enabled, true), { interval: 5 })
  first.form.selectImage(photo('a.png'))
  await first.form.upload()
  await first.form.start()
  assert.match(first.form.error.value, /browser storage/i)
  assert.equal(first.form.inputLocked.value, false)
  first.close()

  const next = page(request, { storage })
  await t.waitFor(() => assert.equal(next.form.access.value?.enabled, true), { interval: 5 })
  storageFailure = 'discard'
  await next.form.start()
  assert.equal(posts, 0)
  assert.equal(await getAvailableCredits(db, owner, new Date()), 26)
  storageFailure = null
  await next.form.start()
  assert.ok(next.form.pending.value)
  next.close()

  const restored = page(request, { storage })
  t.after(restored.close)
  await t.waitFor(() => assert.ok(restored.form.creationId.value), { interval: 5 })
  await restored.form.start()
  const tasks = ledger.sqlite.prepare('select id from video_generations').all()
  assert.equal(tasks.length, 1)
  assert.equal(restored.form.creationId.value, tasks[0].id)
  assert.equal(posts, 1)
  assert.equal(ledger.sqlite.prepare("select count(*) n from video_credit_operations where operation_type='consume'").get().n, 1)
  assert.equal(await getAvailableCredits(db, owner, new Date()), 13)
})

test('a confirmed empty lookup allows another photo when admission closes, while a failed lookup preserves the request', async (t) => {
  let lookupFails = true, access = allow, submits = 0
  const storage = new Map()
  const { form, close } = page(async path => {
    if (path === '/api/video/access') return access
    if (path === '/api/video/assets') return { assetId: 'img_a' }
    if (path === '/api/video/generations') { submits++; throw new Error('request did not arrive') }
    assert.equal(path, '/api/video/generations/lookup')
    if (lookupFails) throw Object.assign(new Error('lookup unavailable'), { statusCode: 403 })
    return { id: null }
  }, { storage })
  t.after(close)
  await flush()
  form.selectImage(photo('a.png'))
  await form.upload()
  await form.start()
  const pending = form.pending.value
  await form.start()
  form.discardPending()
  assert.equal(form.pending.value, pending)
  assert.equal(form.canDiscardPending.value, false)
  lookupFails = false
  storage.delete('reelbam:video:tester:christmas-snow-effect')
  const write = sessionStorage.setItem
  sessionStorage.setItem = () => { throw new Error('Storage is read-only') }
  await form.start()
  assert.match(form.error.value, /browser storage/i)
  assert.equal(form.pending.value.key, pending.key)
  assert.equal(submits, 1)
  sessionStorage.setItem = write
  access = { ...allow, enabled: false, reason: 'insufficient_credits' }
  await form.start()
  assert.equal(form.access.value.enabled, false)
  assert.equal(form.canDiscardPending.value, true)
  form.discardPending()
  assert.equal(form.inputLocked.value, false)
  assert.equal(form.pending.value, null)
  assert.equal(storage.has('reelbam:video:tester:christmas-snow-effect'), false)
  form.selectImage(photo('b.png'))
  assert.equal(form.selected.value.name, 'b.png')
  assert.equal(submits, 1)
})

test('a replaced upload, failed upload and switched session cannot publish stale assets', async (t) => {
  const requests = []
  const { form, close } = page(async (path, options) => {
    if (path === '/api/video/access') return allow
    return new Promise((resolve, reject) => requests.push({ resolve, reject, signal: options.signal }))
  })
  t.after(close); await flush()
  form.selectImage(photo('a.png')); const a = form.upload()
  form.selectImage(photo('b.png')); const b = form.upload()
  assert.equal(requests[0].signal.aborted, true)
  requests[1].reject(new Error('offline')); await b
  assert.equal(form.uploadState.value, 'upload_failed')
  const retry = form.upload(); requests[2].resolve({ assetId: 'img_b' }); await retry
  requests[0].resolve({ assetId: 'img_a' }); await a
  assert.equal(form.assetId.value, 'img_b')
  form.selectImage(photo('c.png')); const c = form.upload()
  form.user.value = 'other'; requests[3].resolve({ assetId: 'img_c' }); await c
  assert.equal(form.assetId.value, null); assert.equal(form.selected.value, null)
})

test('guest selection survives modal sign-in without uploading; changed quote and insufficient balance require new confirmation', async (t) => {
  let access = allow, submits = 0, uploads = 0
  const { form, close } = page(async path => {
    if (path === '/api/video/access') return access
    if (path === '/api/video/assets') { uploads++; return { assetId: 'img_a' } }
    if (path === '/api/video/generations') { submits++; return { id: 'gen_a' } }
    return result('gen_a')
  }, { owner: null })
  t.after(close); await flush()
  const file = photo('guest.png'); form.selectImage(file); await form.upload(); await form.start()
  form.user.value = 'tester'; await flush()
  assert.equal(form.selected.value, file); assert.equal(uploads, 0); assert.equal(submits, 0)
  await form.upload(); access = { ...allow, creditCost: 18 }; await form.start()
  assert.match(form.error.value, /price changed/)
  access = { ...access, enabled: false, reason: 'insufficient_credits' }; await form.start()
  assert.equal(submits, 0); assert.equal(form.access.value.enabled, false)
})

test('task polling is shared, backs off, pauses while hidden, refreshes on visibility and stops at a terminal state', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let calls = 0, status = 'saving', fail = true
  const { form, close, route, doc, extra } = page(async path => {
    if (path === '/api/video/access') return allow
    calls++
    if (fail) throw new Error('offline')
    return result(path.split('/').pop(), status)
  }, { query: { creation: 'gen_a' }, additional: r => useCreationTask(() => r.query.creation) })
  t.after(close); await flush(); assert.equal(calls, 1)
  t.mock.timers.tick(4000); await flush(); assert.equal(calls, 1)
  fail = false; t.mock.timers.tick(4000); await flush(); assert.equal(form.task.value.status, 'saving'); assert.equal(calls, 2)
  doc.visibilityState = 'hidden'; doc.dispatchEvent(new Event('visibilitychange'))
  t.mock.timers.tick(60000); await flush(); assert.equal(calls, 2)
  status = 'succeeded'; doc.visibilityState = 'visible'; doc.dispatchEvent(new Event('visibilitychange')); await flush()
  assert.equal(extra.task.value.status, 'succeeded'); t.mock.timers.tick(60000); await flush(); assert.equal(calls, 3)
  route.query.creation = 'gen_b'; await flush(); assert.equal(form.task.value.id, 'gen_b')
  form.user.value = null; assert.equal(form.task.value, null); assert.equal(extra.task.value, null)
})

test('library refresh batches loaded pending tasks, stops at settlement and discards a previous owner response', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const pending = Array.from({ length: 22 }, (_, i) => result(`gen_${String(i).padStart(2, '0')}`, 'processing'))
  const batches = []
  let settlements = 0, delayed, ownerB = false, deny = false
  const { extra: history, form, close, doc } = page(async (path, options) => {
    if (path === '/api/video/access') return allow
    assert.equal(path, '/api/video/generations')
    assert.equal(options.method, undefined)
    if (deny) throw Object.assign(new Error('Session expired'), { statusCode: 401 })
    if (ownerB) return { items: [], next: null, hasHistory: false }
    if (options.query.ids) {
      const ids = options.query.ids.split(',')
      batches.push(ids)
      return { items: ids.map(id => result(id, 'failed')), next: null, hasHistory: true }
    }
    if (delayed) return delayed.promise
    return options.query.before ? { items: pending.slice(20), next: null, hasHistory: true }
      : { items: pending.slice(0, 20), next: 'cursor', hasHistory: true }
  }, { additional: () => useCreationHistory(useState('video-session-user'), ref('all'), ref(null), () => { settlements++ }) })
  t.after(close)
  await flush(); await history.read('more')
  assert.equal(history.items.value.length, 22)
  doc.hidden = true; doc.dispatchEvent(new Event('visibilitychange'))
  t.mock.timers.tick(60000); await flush(); assert.equal(batches.length, 0)
  doc.hidden = false; doc.dispatchEvent(new Event('visibilitychange')); await flush()
  t.mock.timers.tick(6000); await flush()
  assert.deepEqual(batches.map(ids => ids.length), [20, 2])
  assert.equal(new Set(batches.flat()).size, 22)
  assert.equal(settlements, 2)
  t.mock.timers.tick(60000); await flush(); assert.equal(batches.length, 2)
  delayed = Promise.withResolvers()
  const old = history.read()
  ownerB = true; form.user.value = 'other'; await flush()
  delayed.resolve({ items: pending, next: 'stale', hasHistory: true }); await old
  assert.deepEqual(history.items.value, []); assert.equal(history.next.value, null)
  deny = true; await history.read(); assert.equal(history.expired.value, true)
  assert.deepEqual(history.items.value, []); assert.equal(history.loaded.value, false)
})

test('refund language follows the spendable return recorded by the ledger', () => {
  const task = { status: 'failed', chargedCredits: 13, restoredCredits: null }
  const once = { ...task, fundingSource: 'generate_once', chargedCredits: 0 }
  assert.equal(returnMessage(once), null)
  assert.match(returnMessage({ ...once, restoredCredits: 0 }), /reservation for this attempt was released/)
  assert.equal(returnMessage({ ...once, status: 'needs_review', restoredCredits: 0 }), null)
  assert.match(returnMessage(task), /not been confirmed/)
  assert.match(returnMessage({ ...task, restoredCredits: 0 }), /0 spendable/)
  assert.match(returnMessage({ ...task, restoredCredits: 7 }), /7 spendable/)
  assert.equal(returnMessage({ ...task, restoredCredits: 13 }), 'Your credits have been restored.')
})

test('login completion preserves the original home, template task or pricing destination', async () => {
  const { useLoginModal } = await import('../app/composables/useLoginModal.ts')
  for (const entry of ['/', '/?source=gallery#featured', '/templates/portrait?creation=gen_history', '/pricing']) {
    const router = createRouter({ history: createMemoryHistory(), routes: [
      ['/', 'home'], ['/templates', 'templates'], ['/templates/:slug', 'template'], ['/pricing', 'pricing'], ['/login', 'login'],
    ].map(([path, name]) => ({ path, name, component: {} })) })
    await router.push(entry)
    const url = new URL(entry, 'https://app.example')
    Object.assign(globalThis, { window: { location: url }, computed, useRouter: () => router, useState: (_key, init) => ref(init()),
      sessionStorage: { setItem() {}, removeItem() {} } })
    const modal = useLoginModal(); modal.open()
    assert.equal(modal.currentDestination.value, entry)
    await modal.syncSession(true, true)
    assert.equal(router.currentRoute.value.fullPath, entry)
  }
})

test('a lost acceptance response is recovered by lookup even after test access closes', async (t) => {
  let creates = 0, enabled = true
  const { form, close } = page(async path => {
    if (path === '/api/video/access') return { ...allow, enabled }
    if (path === '/api/video/assets') return { assetId: 'img_a' }
    if (path === '/api/video/generations') { creates++; throw new Error('response lost after commit') }
    if (path === '/api/video/generations/lookup') return { id: 'gen_accepted' }
    return result('gen_accepted')
  })
  t.after(close); await flush()
  form.selectImage(photo('a.png')); await form.upload(); await form.start()
  enabled = false; await form.quote(); await form.recover(); await flush()
  assert.equal(creates, 1); assert.equal(form.task.value.id, 'gen_accepted')
})

test('a late status read cannot overwrite the selected historical task', async (t) => {
  let resolveOld
  const { form, route, close } = page(async path => {
    if (path === '/api/video/access') return allow
    if (path.endsWith('/gen_old')) return new Promise(resolve => { resolveOld = resolve })
    return result('gen_new')
  }, { query: { creation: 'gen_old' } })
  t.after(close); await flush(); route.query.creation = 'gen_new'; await flush()
  resolveOld(result('gen_old', 'saving')); await flush(); assert.equal(form.task.value.id, 'gen_new')
})

test('the GA4 creation event carries only allowlisted metadata and omits the task query from page_location', async () => {
  const { trackCreation } = await import('../app/utils/creation-analytics.ts')
  const events = []
  globalThis.window = { location: new URL('https://app.example/templates/portrait?creation=private-query'), gtag: (...args) => events.push(args) }
  trackCreation('video_download_clicked', 'portrait', 'gen_own')
  assert.deepEqual(events, [['event', 'video_download_clicked', { template_slug: 'portrait', task_id: 'gen_own', error_category: undefined,
    test_mode: true, environment: 'app.example', page_location: 'https://app.example/templates/portrait' }]])
})

for (const statusCode of [412, 428]) test(`HTTP ${statusCode} refreshes the quote and waits for explicit confirmation on the original key and asset`, async t => {
  const keys = [], uploads = [], tags = []
  let current = allow
  const { form, close } = page(async (path, options) => {
    if (path === '/api/video/access') return current
    if (path === '/api/video/assets') { uploads.push(path); return { assetId: 'img_a' } }
    if (path.endsWith('/lookup')) return { id: null }
    if (path === '/api/video/generations') {
      keys.push(options.headers['idempotency-key']); tags.push(options.headers['if-match'])
      assert.equal(options.body.imageAssetId, 'img_a')
      if (keys.length === 1) { current = { ...allow, creditCost: 14, quoteTag: '"updated"' }; throw Object.assign(new Error(), { statusCode }) }
      return { id: 'gen_a' }
    }
    return result('gen_a')
  })
  t.after(close); await flush(); form.selectImage(photo('keep.png')); await form.upload(); await form.start(); await flush()
  assert.equal(keys.length, 1); assert.equal(form.assetId.value, 'img_a'); assert.equal(form.pending.value.key, keys[0])
  assert.match(form.error.value, /confirm again/i); assert.equal(form.access.value.creditCost, 14)
  await form.start(); assert.deepEqual(keys, [keys[0], keys[0]]); assert.deepEqual(tags, [allow.quoteTag, current.quoteTag]); assert.equal(uploads.length, 1)
})


test('Checkout waits for a purchase click, reuses its key after cancellation, and ignores a response after account change', async () => {
  const requests = [], navigations = []
  const storage = new Map()
  const request = (path, options) => {
    if (path === '/api/video/access') return allow
    assert.equal(path, '/api/billing/checkout')
    return new Promise(resolve => requests.push({ options, resolve }))
  }
  const p = page(request, { storage, owner: null, additional: useBillingCheckout })
  const original = globalThis.navigateTo
  const opened = []
  const tab = { opener: p.win, location: { replace(url) { assert.equal(tab.opener, null); opened.push(url) } } }
  p.win.open = (url, target) => { assert.equal(url, ''); assert.equal(target, '_blank'); return tab }
  globalThis.navigateTo = url => navigations.push(url)
  try {
    const intent = { templateSlug: 'christmas-snow-effect' }
    await p.extra.openCheckout(intent)
    p.form.user.value = 'buyer'
    await flush()
    assert.equal(requests.length, 0)
    const first = p.extra.openCheckout(intent)
    await p.extra.openCheckout(intent)
    await flush()
    assert.equal(requests.length, 1)
    const result = { success: true, data: { orderId: 'order', checkoutUrl: 'https://checkout.stripe.com/c/pay/fixture' } }
    requests[0].resolve(result)
    await first
    assert.deepEqual(opened, [result.data.checkoutUrl])
    assert.deepEqual(navigations, [])
    p.win.open = () => null
    const originalKey = requests[0].options.headers['Idempotency-Key']
    const blocked = p.extra.openCheckout(intent, undefined, originalKey)
    await flush()
    requests[1].resolve(result)
    await blocked
    assert.equal(p.extra.continuationUrl.value, result.data.checkoutUrl)
    const finished = p.extra.openCheckout(intent)
    await flush()
    requests[2].resolve({ success: true, data: { orderId: 'order', checkoutUrl: '/pricing?order=order' } })
    await finished
    assert.deepEqual(navigations, ['/pricing?order=order'])
    const resumed = p.extra.openCheckout(intent)
    await flush()
    assert.equal(requests[1].options.headers['Idempotency-Key'], requests[0].options.headers['Idempotency-Key'])
    p.form.user.value = 'other'
    requests[3].resolve(result)
    await resumed
    assert.deepEqual(opened, [result.data.checkoutUrl])
    assert.equal(p.extra.continuationUrl.value, undefined)
    assert.equal(p.extra.message.value, '')
  } finally { p.close(); globalThis.navigateTo = original }
})

test('a recovered paid photo at zero Credits only starts after an explicit entitlement confirmation', async t => {
  const posts = []
  const purchase = { orderId: 'paid-order', state: 'available', availableCount: 1, paymentStatus: 'paid', taskStatus: null, taskId: null, imageRequired: true, originalImageId: 'img_paid',
    image: { id: 'img_paid', mimeType: 'image/png', sizeBytes: 1024 }, resumeKey: null }
  const { form, close } = page(async (path, options) => {
    if (path === '/api/video/access') return { ...allow, enabled: false, reason: 'insufficient_credits', availableCredits: 0, purchase }
    if (path === '/api/video/generations') { posts.push(options.body); return { id: 'gen_paid' } }
    if (path === '/api/video/generations/gen_paid') return result('gen_paid')
    assert.fail(path)
  })
  t.after(close); await flush()
  assert.equal(form.assetId.value, 'img_paid'); assert.equal(posts.length, 0)
  await form.start({ fundingSource: 'credits' }); assert.equal(posts.length, 0)
  await form.start({ fundingSource: 'generate_once', entitlementId: purchase.orderId })
  assert.deepEqual(posts, [{ templateSlug: 'christmas-snow-effect', imageAssetId: 'img_paid', fundingSource: 'generate_once', entitlementId: 'paid-order' }])
})

test('entitlement read failure or a missing purchase field requires retry and switching owner discards the old response', async t => {
  let response = allow
  const { form, close } = page(async path => {
    assert.equal(path, '/api/video/access')
    if (response instanceof Error) throw response
    return response
  })
  t.after(close); await flush()
  for (const failure of [new Error('offline'), { ...allow, purchase: undefined }]) {
    response = failure
    await form.quote()
    assert.equal(form.accessFailed.value, true)
    assert.equal(form.access.value, null)
  }
  const previous = Promise.withResolvers()
  response = previous.promise
  const stale = form.quote()
  form.user.value = 'other'
  response = allow
  await flush()
  previous.resolve({ ...allow, purchase: { state: 'available', availableCount: 2, orderId: 'old-owner' } })
  await stale
  assert.equal(form.accessFailed.value, false)
  assert.equal(form.access.value.purchase, null)
})

for (const recorded of ['credits', 'generate_once']) {
  test(`explicit funding cannot replay an unresolved ${recorded} request using the other button`, async t => {
    const purchase = { orderId: 'paid-order', paymentStatus: 'paid', state: 'available', availableCount: 1, imageRequired: false }
    const once = { fundingSource: 'generate_once', entitlementId: purchase.orderId }
    const credits = { fundingSource: 'credits' }
    const posts = []
    const { form, close } = page(async (path, options) => {
      if (path === '/api/video/access') return { ...allow, purchase }
      if (path === '/api/video/assets') return { assetId: 'img_own' }
      if (path.endsWith('/lookup')) return { id: null }
      if (path === '/api/video/generations') { posts.push(options.body); throw new Error('lost reply') }
      assert.fail(path)
    })
    t.after(close); await flush()
    form.selectImage(photo('own.png')); await form.upload()
    await form.start(recorded === 'credits' ? credits : once)
    await form.start(recorded === 'credits' ? once : credits)
    assert.equal(posts.length, 1)
    assert.equal(posts[0].fundingSource, recorded)
  })
}
