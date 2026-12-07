import type { GenerationAccess, GenerationFunding } from '../../shared/creation.ts'
import { trackCreation } from '../utils/creation-analytics.ts'
import { useCreationTask } from './useCreationTask.ts'
import { useVideoCredits } from './useVideoCredits.ts'
import { readDraft, useVideoPhoto, writeDraft } from './useVideoPhoto.ts'

interface PendingVideo { key: string, assetId: string, funding?: GenerationFunding }

async function creditRequestKey(slug: string, assetId: string) {
  const input = new TextEncoder().encode(JSON.stringify(['credits', slug, assetId]))
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', input))
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('')
}

export function useTemplateVideo(slug: string, paymentOrder?: Ref<string>) {
  const { user, guest, credits, refresh: refreshBalance } = useVideoCredits()
  const route = useRoute()
  const router = useRouter()
  const creationId = computed(() => typeof route.query.creation === 'string' ? route.query.creation : null)
  const orderId = computed(() => paymentOrder?.value || (typeof route.query.order === 'string' ? route.query.order : ''))
  const pending = ref<PendingVideo | null>(null)
  const canDiscardPending = ref(false)
  const access = ref<GenerationAccess | null>(null)
  const accessFailed = ref(false)
  const busy = ref(false)
  const error = ref('')
  const inputLocked = computed(() => busy.value || Boolean(pending.value || creationId.value))
  const photo = useVideoPhoto(slug, user, access, inputLocked)
  const tracking = useCreationTask(() => creationId.value)
  const task = computed(() => tracking.task.value?.templateSlug === slug ? tracking.task.value : null)
  const taskError = computed(() => tracking.task.value && !task.value ? 'This creation belongs to another template.' : tracking.taskError.value)
  const storageKey = () => `reelbam:video:${user.value}:${slug}`
  let session = 0
  let quoteRequest = 0
  const restoringPhoto = ref(false)
  let photoRevision = 0
  let quoting = false
  let request: AbortController | undefined

  async function restorePhoto(owner: string | null, previous?: string | null) {
    const revision = ++photoRevision
    restoringPhoto.value = true
    try { await photo.restore(owner, previous, orderId.value) }
    finally { if (revision === photoRevision) restoringPhoto.value = false }
  }
  function savePending(value: PendingVideo) {
    const key = storageKey()
    writeDraft(key, value)
    const saved = readDraft<PendingVideo>(key)
    if (saved?.key !== value.key || saved.assetId !== value.assetId) return false
    pending.value = value
    return true
  }
  function forgetPending() {
    writeDraft(storageKey(), null)
    pending.value = null
    canDiscardPending.value = false
  }
  async function quote() {
    const revision = ++quoteRequest
    const epoch = session
    if (!user.value || !request) return null
    const requested = orderId.value
    quoting = true
    accessFailed.value = false
    try {
      const result = await $fetch('/api/video/access', { query: { template: slug, order: requested || undefined, image: photo.assetId.value || undefined }, retry: 0,
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(12000)]) })
      if (epoch !== session || revision !== quoteRequest || requested !== orderId.value) return null
      const purchase = result.purchase
      if (!guest.value && (purchase === undefined || (purchase && (!Number.isSafeInteger(purchase.availableCount)
        || purchase.availableCount < 0 || (purchase.state === 'available' && purchase.availableCount === 0))))) {
        throw new Error('Incomplete template entitlement state')
      }
      if (access.value?.topUp && !result.topUp) void refreshBalance(true)
      access.value = result
      if (result.purchase?.originalImageId
        && result.purchase.originalImageId === photo.assetId.value && !result.purchase.image && !inputLocked.value) photo.selectImage(null)
      if (result.purchase?.image && !restoringPhoto.value && !inputLocked.value
        && (!orderId.value || orderId.value === result.purchase.orderId)
        && (!photo.selected.value || (orderId.value && result.purchase.imageRequired))) photo.restorePurchasedImage(result.purchase.image)
      if (error.value === 'Could not check generation availability. Please try again.') error.value = ''
      return result
    }
    catch {
      if (epoch === session && revision === quoteRequest && requested === orderId.value) { accessFailed.value = true; access.value = null; error.value = 'Could not check generation availability. Please try again.' }
      return null
    }
    finally { if (revision === quoteRequest) quoting = false }
  }
  function reloadAccess() {
    access.value = null
    return quote()
  }
  async function show(id: string, epoch: number, found: PendingVideo) {
    if (epoch !== session || pending.value?.key !== found.key || (creationId.value && creationId.value !== id)) return
    const query: typeof route.query = { ...route.query, creation: id }
    delete query.order
    delete query.checkout
    await router.replace({ query, hash: route.hash })
    if (epoch !== session || pending.value?.key !== found.key) return
    if (router.currentRoute.value.query.creation !== id) {
      error.value = 'Your task was accepted. Recover the existing request to open it.'
      return
    }
    forgetPending()
    void reloadAccess()
    void refreshBalance(true)
  }
  async function lookup(attempt: PendingVideo, epoch: number) {
    canDiscardPending.value = false
    const found = await $fetch('/api/video/generations/lookup', { headers: { 'idempotency-key': attempt.key },
      signal: AbortSignal.any([request!.signal, AbortSignal.timeout(12000)]), retry: 0 })
    if (found.id) await show(found.id, epoch, attempt)
    else if (found.id === null && epoch === session && pending.value?.key === attempt.key && !creationId.value) canDiscardPending.value = true
    return found.id
  }
  async function recover() {
    if (busy.value || creationId.value || !pending.value || !user.value) return
    const epoch = session
    busy.value = true
    error.value = ''
    try {
      const found = await lookup(pending.value, epoch)
      if (!found && epoch === session) error.value = 'No accepted task was found for this request.'
    }
    catch { if (epoch === session) error.value = 'Could not check this request. Check your connection and recover it again.' }
    finally { if (epoch === session) busy.value = false }
  }
  function canStart(current: GenerationAccess | null, funding?: GenerationFunding) {
    if (!current?.tester || !current.quoteTag) return false
    if (funding?.fundingSource === 'generate_once') return current.purchase?.state === 'available'
      && current.purchase.orderId === funding.entitlementId && (current.enabled || current.reason === 'insufficient_credits')
    return current.enabled && (!!funding || (current.testCredits ?? 0) >= (current.creditCost ?? Infinity))
  }
  async function start(choice?: GenerationFunding, signal?: AbortSignal) {
    const savedFunding = pending.value?.funding
    if (pending.value && choice && (savedFunding?.fundingSource !== choice.fundingSource
      || (choice.fundingSource === 'generate_once' && savedFunding?.fundingSource === 'generate_once' && savedFunding.entitlementId !== choice.entitlementId))) return
    const funding = pending.value ? pending.value.funding : choice
    if (!user.value || busy.value || creationId.value || !canStart(access.value, funding) || (!pending.value && !photo.assetId.value)) return
    const epoch = session
    const displayedCost = access.value?.creditCost
    const displayedQuote = access.value?.quoteTag
    busy.value = true
    error.value = ''
    let submitting = false
    try {
      if (pending.value && await lookup(pending.value, epoch)) return
      if (epoch !== session || creationId.value) return
      const latest = await quote()
      if (signal?.aborted || epoch !== session || !latest || !canStart(latest, funding) || creationId.value) return
      if (!latest.quoteTag || latest.quoteTag !== displayedQuote || latest.creditCost !== displayedCost) { error.value = 'The price changed. Review the updated quote and confirm again.'; return }
      const asset = pending.value?.assetId ?? photo.assetId.value!
      // Two tabs confirming the same uploaded draft with Credits share one business key.
      const key = pending.value?.key ?? (funding?.fundingSource === 'credits'
        ? await creditRequestKey(slug, asset)
        : crypto.randomUUID())
      if (signal?.aborted || epoch !== session || creationId.value) return
      const attempt = pending.value ?? { key, assetId: asset, ...(funding ? { funding } : {}) }
      if (!savePending(attempt)) {
        error.value = 'Enable browser storage to save this request before starting generation.'
        return
      }
      canDiscardPending.value = false
      trackCreation('generation_requested', slug)
      submitting = true
      const created = await $fetch('/api/video/generations', { method: 'POST', retry: 0, signal: AbortSignal.any([request!.signal, AbortSignal.timeout(20000)]),
        headers: { 'idempotency-key': attempt.key, 'if-match': latest.quoteTag }, body: { templateSlug: slug, imageAssetId: attempt.assetId, ...attempt.funding } })
      submitting = false
      if (epoch !== session) return
      await show(created.id, epoch, attempt)
    }
    catch (cause) {
      if (epoch !== session) return
      const result = cause as { statusCode?: number, data?: { statusMessage?: string } }
      const reason = result.data?.statusMessage
      if (submitting && (result.statusCode === 412 || result.statusCode === 428)) {
        await quote()
        if (epoch === session && access.value) error.value = 'Review the updated quote and confirm again.'
      }
      else if (submitting && reason === 'Request key already used') {
        error.value = 'This request key is already in use. Recover the existing request to check it.'
      }
      else if (submitting && [400, 403, 409, 413, 415, 422].includes(result.statusCode ?? 0)) {
        forgetPending()
        if (reason === 'Image unavailable') photo.reset()
        error.value = reason === 'One-time entitlement unavailable' ? 'This entitlement is unavailable for the selected photo or configuration. Check your order and existing tasks.'
          : reason === 'Insufficient credits' ? 'Insufficient Credits for this generation.'
          : reason === 'Test budget or concurrency limit reached' ? 'The test limit has been reached. Check again later.'
            : reason === 'Image unavailable' ? 'This upload is unavailable. Please choose your photo again.'
              : result.statusCode === 403 ? 'Test generation is unavailable for this account or model.' : 'The request could not be accepted. Check the template and image.'
        await Promise.all([quote(), refreshBalance(true)])
      }
      else error.value = 'Could not confirm the submission. Recover the existing request to check its status.'
    }
    finally { if (epoch === session) busy.value = false }
  }
  function discardPending() {
    if (busy.value || creationId.value || !pending.value || !canDiscardPending.value) return
    forgetPending()
    photo.reset()
    error.value = ''
  }
  async function reset() {
    if (busy.value) return
    trackCreation('create_again_clicked', slug, task.value?.id)
    photo.reset()
    error.value = ''
    const query = { ...route.query }
    delete query.order
    delete query.checkout
    delete query.creation
    await router.replace({ query })
    if (user.value) void quote()
  }
  function refreshOnReturn() {
    if (!document.hidden && user.value && !busy.value) { void quote(); void refreshBalance(true) }
  }
  onMounted(() => {
    window.addEventListener('pageshow', refreshOnReturn)
    document.addEventListener('visibilitychange', refreshOnReturn)
    watch(user, (owner, previous) => {
      session++
      request?.abort()
      request = new AbortController()
      access.value = null
      accessFailed.value = false
      busy.value = false
      error.value = ''
      canDiscardPending.value = false
      pending.value = owner ? readDraft<PendingVideo>(storageKey()) : null
      const revision = session
      void restorePhoto(owner, previous).then(() => {
        if (owner && revision === session) void quote()
      })
      if (!owner) return
      if (!creationId.value && pending.value) void recover()
    }, { immediate: true, flush: 'sync' })
    watch(orderId, async (id) => {
      const owner = user.value
      if (!owner) return
      if (id && !photo.selected.value && !inputLocked.value) await restorePhoto(owner)
      if (owner === user.value && id === orderId.value) void quote()
    })
    watch(photo.assetId, () => {
      if (!busy.value && (access.value?.purchase?.availableCount ?? 0) > 1) void quote()
    })
    watch(() => !creationId.value && !paymentOrder?.value && (!!access.value?.topUp || ['pending', 'confirming', 'reserved'].includes(access.value?.purchase?.state ?? '')), (waiting, _, cleanup) => {
      if (!waiting) return
      const timer = setInterval(() => { if (!document.hidden && !busy.value && !quoting) void quote() }, 5000)
      cleanup(() => clearInterval(timer))
    })
    watch(() => task.value?.status, (status) => {
      if (status === 'succeeded' && task.value) trackCreation('generation_result_viewed', slug, task.value.id)
      if (status === 'succeeded' || status === 'failed') void reloadAccess()
    })
  })
  onBeforeUnmount(() => {
    session++
    request?.abort()
    window.removeEventListener('pageshow', refreshOnReturn)
    document.removeEventListener('visibilitychange', refreshOnReturn)
  })
  return { ...photo, reset, access, accessFailed, user, credits, task, taskError, check: tracking.check, creationId, pending,
    inputLocked, restoringPhoto, busy, error, refreshBalance, start, recover, canDiscardPending, discardPending, quote, reloadAccess }
}
