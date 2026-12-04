import { creationPageSize, matchesCreationFilter, shouldPollCreation, type Creation, type CreationFilter } from '../../shared/creation.ts'

type Read = 'first' | 'more' | 'poll'

export function useCreationHistory(owner: Ref<string | null>, filter: Ref<CreationFilter>, detailId: Ref<string | null>, settled: () => void) {
  const items = shallowRef<Creation[]>([])
  const next = ref<string | null>(null)
  const loaded = ref(false)
  const hasHistory = ref(false)
  const expired = ref(false)
  const loading = ref(false)
  const failed = ref<Read | null>(null)
  let request: AbortController | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let afterId = ''
  let failures = 0

  function pendingBatch() {
    const ids = items.value.filter(item => shouldPollCreation(item.status)).map(item => item.id).sort()
    const start = Math.max(0, ids.findIndex(id => id > afterId))
    return ids.slice(start, start + creationPageSize)
  }
  function schedule() {
    clearTimeout(timer)
    if (document.hidden || !owner.value || failed.value === 'more' || !pendingBatch().length) return
    timer = setTimeout(() => { void read('poll') }, Math.min(60000, 6000 * 2 ** failures))
  }
  async function read(kind: Read = 'first') {
    if (!owner.value || detailId.value || (kind === 'more' && !next.value) || (kind === 'poll' && (document.hidden || request))) return
    const ids = kind === 'poll' ? pendingBatch() : []
    if (kind === 'poll' && !ids.length) return
    request?.abort()
    clearTimeout(timer)
    const controller = new AbortController()
    request = controller
    loading.value = kind !== 'poll'
    failed.value = null
    try {
      const query = kind === 'poll' ? { ids: ids.join(',') } : { filter: filter.value, before: kind === 'more' ? next.value : undefined }
      const page = await $fetch('/api/video/generations', { query, retry: 0,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) })
      if (controller.signal.aborted) return
      failures = 0
      expired.value = false
      if (kind === 'poll') {
        afterId = ids[ids.length - 1]!
        const updates = new Map(page.items.map(item => [item.id, item]))
        items.value = items.value.flatMap(item => {
          if (!ids.includes(item.id)) return [item]
          const result = updates.get(item.id)
          return result && matchesCreationFilter(result.status, filter.value) ? [result] : []
        })
        if (page.items.some(item => item.status === 'succeeded' || item.status === 'failed')) settled()
        if (!items.value.length && next.value) await read('more')
        else if (!items.value.length && filter.value === 'all') hasHistory.value = false
      } else {
        const merged = new Map((kind === 'more' ? items.value : []).map(item => [item.id, item]))
        for (const item of page.items) merged.set(item.id, item)
        items.value = [...merged.values()]
        next.value = page.next
        hasHistory.value = page.hasHistory
        loaded.value = true
      }
    } catch (cause) {
      if (controller.signal.aborted) return
      if ([401, 403].includes((cause as { statusCode?: number }).statusCode ?? 0)) {
        expireSession()
      } else {
        failed.value = kind
        failures = Math.min(4, failures + 1)
      }
    } finally {
      if (request === controller) { request = undefined; loading.value = false; schedule() }
    }
  }
  function cancel() {
    clearTimeout(timer)
    request?.abort()
    request = undefined
  }
  function expireSession() {
    cancel()
    items.value = []
    next.value = failed.value = null
    hasHistory.value = loaded.value = loading.value = false
    expired.value = true
  }
  function visibility() {
    clearTimeout(timer)
    if (!document.hidden && failed.value !== 'more') void read('poll')
  }
  onMounted(() => {
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('online', visibility)
    watch([owner, filter, detailId], () => {
      cancel()
      items.value = []
      next.value = failed.value = null
      afterId = ''
      failures = 0
      expired.value = loaded.value = hasHistory.value = loading.value = false
      if (owner.value && !detailId.value) void read()
    }, { immediate: true, flush: 'sync' })
  })
  onBeforeUnmount(() => {
    cancel()
    document.removeEventListener('visibilitychange', visibility)
    window.removeEventListener('online', visibility)
  })
  return { items, next, loaded, hasHistory, loading, expired, failed, read, expireSession }
}
