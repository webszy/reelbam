interface BalanceRequest { user: string, controller: AbortController, result: Promise<void> }
let current: BalanceRequest | undefined

export function useVideoCredits(watchSession = true) {
  const session = useState<string | null>('video-session-user', () => null)
  const guest = useState<string | null>('local-video-owner', () => null)
  const user = guest.value ? guest : session
  const snapshot = useState<{ owner: string, credits: number } | null>('video-credit-balance', () => null)
  const credits = computed(() => snapshot.value?.owner === user.value ? snapshot.value?.credits ?? null : null)

  function refresh(force = false): Promise<void> {
    const owner = user.value
    if (!owner || guest.value) return Promise.resolve()
    if (!force && current?.user === owner) return current.result
    current?.controller.abort()
    const controller = new AbortController()
    const result = $fetch('/api/me', { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]), retry: 0 }).then((me) => {
      if (!controller.signal.aborted && owner === user.value) snapshot.value = me.success ? { owner, credits: me.data.credits } : null
    }).catch(() => { if (!controller.signal.aborted && owner === user.value) snapshot.value = null })
      .finally(() => { if (current?.controller === controller) current = undefined })
    current = { user: owner, controller, result }
    return result
  }

  if (watchSession) onMounted(() => watch(user, (owner) => {
    if (current && current.user !== owner) { current.controller.abort(); current = undefined }
    if (snapshot.value?.owner !== owner) snapshot.value = null
    if (owner) void refresh()
  }, { immediate: true, flush: 'sync' }))
  return { user, credits, refresh, guest }
}
