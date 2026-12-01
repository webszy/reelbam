import assert from 'node:assert/strict'
import test from 'node:test'
import { computed, effectScope, reactive, ref, shallowRef, watch } from 'vue'
import { createRouter, createMemoryHistory } from 'vue-router'
import { useTemplateVideo } from '../app/composables/useTemplateVideo.ts'
import { useCreationTask } from '../app/composables/useCreationTask.ts'
import { returnMessage } from '../shared/creation.ts'

const flush = () => new Promise(setImmediate)
const allow = { enabled: true, uploadAllowed: true, tester: true, creditCost: 13, quoteTag: '"quote-13"', testCredits: 26, reason: null }
function photo(name) { return { name, file: new File([name], name, { type: 'image/png' }), mimeType: 'image/png', sizeBytes: name.length } }
function page(request, { storage = new Map(), owner = 'tester', query = {}, additional } = {}) {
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
    useRouter: () => ({ replace: async ({ query }) => { route.query = query } }),
    onMounted: fn => mounts.push(fn), onBeforeUnmount: fn => unmounts.push(fn),
    sessionStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) },
  })
  const form = scope.run(() => useTemplateVideo('night-walk'))
  const extra = scope.run(() => additional?.(route))
  scope.run(() => mounts.forEach(mount => mount()))
  return { form, route, doc, win, extra, close() { unmounts.forEach(unmount => unmount()); scope.stop() } }
}

const result = (id, status = 'succeeded') => ({ id, status, templateSlug: 'night-walk', restoredCredits: null })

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

test('refund language follows the spendable return recorded by the ledger', () => {
  const task = { status: 'failed', chargedCredits: 13, restoredCredits: null }
  assert.match(returnMessage(task), /not been confirmed/)
  assert.match(returnMessage({ ...task, restoredCredits: 0 }), /0 spendable/)
  assert.match(returnMessage({ ...task, restoredCredits: 7 }), /7 spendable/)
  assert.equal(returnMessage({ ...task, restoredCredits: 13 }), 'Your credits have been restored.')
})

test('login completion returns home visitors to templates and preserves a template task or pricing destination', async () => {
  const { useLoginModal } = await import('../app/composables/useLoginModal.ts')
  for (const [entry, expected] of [['/', '/templates'], ['/templates/portrait?creation=gen_history', '/templates/portrait?creation=gen_history'], ['/pricing', '/pricing']]) {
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
    assert.equal(router.currentRoute.value.fullPath, expected)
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
