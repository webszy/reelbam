import type { GenerationAccess } from '../../shared/creation.ts'
import { trackCreation } from '../utils/creation-analytics.ts'
import { useCreationTask } from './useCreationTask.ts'
import { useVideoCredits } from './useVideoCredits.ts'
import { readDraft, useVideoPhoto, writeDraft } from './useVideoPhoto.ts'

interface PendingVideo { key: string, assetId: string }

export function useTemplateVideo(slug: string) {
  const { user, credits, refresh: refreshBalance } = useVideoCredits()
  const route = useRoute()
  const router = useRouter()
  const creationId = computed(() => typeof route.query.creation === 'string' ? route.query.creation : null)
  const pending = ref<PendingVideo | null>(null)
  const canDiscardPending = ref(false)
  const access = ref<GenerationAccess | null>(null)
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
  let request: AbortController | undefined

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
    try {
      const result = await $fetch('/api/video/access', { query: { template: slug }, retry: 0,
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(12000)]) })
      if (epoch !== session || revision !== quoteRequest) return null
      access.value = result
      if (error.value === 'Could not check test availability. Please check again.') error.value = ''
      return result
    }
    catch {
      if (epoch === session && revision === quoteRequest) { access.value = null; error.value = 'Could not check test availability. Please check again.' }
      return null
    }
  }
  async function show(id: string, epoch: number, found: PendingVideo) {
    if (epoch !== session || pending.value?.key !== found.key || (creationId.value && creationId.value !== id)) return
    await router.replace({ query: { ...route.query, creation: id } })
    if (epoch !== session || pending.value?.key !== found.key) return
    if (router.currentRoute.value.query.creation !== id) {
      error.value = 'Your task was accepted. Recover the existing request to open it.'
      return
    }
    forgetPending()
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
  async function start() {
    if (!user.value || busy.value || creationId.value || !access.value?.enabled || (!pending.value && !photo.assetId.value)) return
    const epoch = session
    const displayedCost = access.value.creditCost
    const displayedQuote = access.value.quoteTag
    busy.value = true
    error.value = ''
    let submitting = false
    try {
      if (pending.value && await lookup(pending.value, epoch)) return
      if (epoch !== session || creationId.value) return
      const latest = await quote()
      if (epoch !== session || !latest?.enabled || creationId.value) return
      if (!latest.quoteTag || latest.quoteTag !== displayedQuote || latest.creditCost !== displayedCost) { error.value = 'The price changed. Review the updated quote and confirm again.'; return }
      const attempt = pending.value ?? { key: crypto.randomUUID(), assetId: photo.assetId.value! }
      if (!savePending(attempt)) {
        error.value = 'Enable browser storage to save this request before starting generation.'
        return
      }
      canDiscardPending.value = false
      trackCreation('generation_requested', slug)
      submitting = true
      const created = await $fetch('/api/video/generations', { method: 'POST', retry: 0, signal: AbortSignal.any([request!.signal, AbortSignal.timeout(20000)]),
        headers: { 'idempotency-key': attempt.key, 'if-match': latest.quoteTag }, body: { templateSlug: slug, imageAssetId: attempt.assetId } })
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
        error.value = reason === 'Insufficient test credits' ? 'Insufficient test Credits for this generation.'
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
    delete query.creation
    await router.replace({ query })
    if (user.value) void quote()
  }
  onMounted(() => {
    watch(user, (owner, previous) => {
      session++
      request?.abort()
      request = new AbortController()
      access.value = null
      busy.value = false
      error.value = ''
      canDiscardPending.value = false
      pending.value = owner ? readDraft<PendingVideo>(storageKey()) : null
      void photo.restore(owner, previous)
      if (!owner) return
      void quote()
      if (!creationId.value && pending.value) void recover()
    }, { immediate: true, flush: 'sync' })
    watch(() => task.value?.status, (status) => {
      if (status === 'succeeded' && task.value) trackCreation('generation_result_viewed', slug, task.value.id)
      if (status === 'succeeded' || status === 'failed') void quote()
    })
  })
  onBeforeUnmount(() => { session++; request?.abort() })
  return { ...photo, reset, access, user, credits, task, taskError, check: tracking.check, creationId, pending,
    inputLocked, busy, error, start, recover, canDiscardPending, discardPending, quote }
}
