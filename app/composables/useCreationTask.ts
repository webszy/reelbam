import { matchesCreationFilter, type Creation } from '../../shared/creation.ts'
import { useVideoCredits } from './useVideoCredits.ts'

interface Monitor {
  task: Ref<Creation | null>
  error: Ref<string>
  refresh: () => Promise<void>
  release: () => void
  subscribers: number
}
// Created only after mount. A detail view and a card share one request and timer for the same owner and task.
const monitors = new Map<string, Monitor>()

function subscribe(owner: string, id: string, initial: Creation | null, settled: () => void): Monitor {
  const key = `${owner}/${id}`
  const existing = monitors.get(key)
  if (existing) { existing.subscribers++; return existing }
  const task = shallowRef(initial)
  const error = ref('')
  let timer: ReturnType<typeof setTimeout> | undefined
  let request: AbortController | undefined
  let failures = 0
  let stopped = false
  let denied = false
  const active = () => !denied && (!task.value || matchesCreationFilter(task.value.status, 'in-progress'))
  const visible = () => document.visibilityState !== 'hidden'
  function schedule() {
    clearTimeout(timer)
    if (!stopped && visible() && active()) {
      const interval = task.value?.status === 'needs_review' ? 30000 : 4000
      timer = setTimeout(refresh, Math.min(60000, interval * 2 ** Math.min(failures, 4)))
    }
  }
  async function refresh() {
    if (stopped || request || !visible()) return
    clearTimeout(timer)
    const controller = new AbortController()
    request = controller
    try {
      const result = await $fetch<Creation>(`/api/video/generations/${encodeURIComponent(id)}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]), retry: 0 })
      if (stopped || controller.signal.aborted || result.id !== id) return
      const previous = task.value
      task.value = result
      error.value = ''
      failures = 0
      denied = false
      if ((!previous || previous.status !== result.status || previous.restoredCredits !== result.restoredCredits)
        && !matchesCreationFilter(result.status, 'in-progress')) settled()
    }
    catch (cause) {
      if (stopped || controller.signal.aborted) return
      denied = [401, 403, 404].includes((cause as { statusCode?: number }).statusCode ?? 0)
      if (denied) task.value = null
      error.value = denied ? 'This creation is unavailable for this account.' : 'Status is temporarily unavailable. We’ll check again.'
      failures++
    }
    finally { if (request === controller) { request = undefined; schedule() } }
  }
  function visibility() { clearTimeout(timer); if (visible() && active()) void refresh() }
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('online', visibility)
  const monitor: Monitor = { task, error, refresh, subscribers: 1, release() {
    if (--monitor.subscribers) return
    stopped = true
    clearTimeout(timer)
    request?.abort()
    document.removeEventListener('visibilitychange', visibility)
    window.removeEventListener('online', visibility)
    monitors.delete(key)
  } }
  monitors.set(key, monitor)
  if (!initial) void refresh()
  else schedule()
  return monitor
}

export function useCreationTask(id: () => string | null, initial?: () => Creation | null) {
  const { user, refresh: refreshBalance } = useVideoCredits(false)
  const monitor = shallowRef<Monitor | null>(null)
  onMounted(() => watch([user, id], ([owner, taskId], _, cleanup) => {
    monitor.value = null
    if (!owner || !taskId) return
    const seed = initial?.()
    const current = subscribe(owner, taskId, seed?.id === taskId ? seed : null, () => { void refreshBalance(true) })
    monitor.value = current
    cleanup(() => { current.release(); monitor.value = null })
  }, { immediate: true, flush: 'sync' }))
  return { task: computed(() => monitor.value?.task.value ?? null), taskError: computed(() => monitor.value?.error.value ?? ''),
    check: () => monitor.value?.refresh() }
}
