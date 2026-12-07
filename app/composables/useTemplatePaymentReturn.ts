import { usePaymentConfirmation } from './usePaymentConfirmation'

export function useTemplatePaymentReturn(slug: string, owner: Ref<string | null>) {
  const route = useRoute()
  const router = useRouter()
  const callback = computed(() => typeof route.query.order === 'string' ? route.query.order : '')
  const active = ref('')
  const cancelled = ref(false)
  const { result, details, recheck } = usePaymentConfirmation(owner, active, slug)
  const storage = () => `reelbam:payment-return:${owner.value}:${slug}`
  function read(key: string) {
    try { return localStorage.getItem(key) || '' } catch { return '' }
  }
  function save(key: string, value: string) {
    try {
      if (value) localStorage.setItem(key, value)
      else localStorage.removeItem(key)
      return true
    } catch { return false }
  }
  const orderKey = (id: string) => `${storage()}:${id}`
  const waiting = (id: string) => Number(read(orderKey(id))) > 0
  function forget(id: string, settled = false) {
    if (!id || !owner.value) return
    save(orderKey(id), settled ? 'seen' : '')
  }
  function settle(id: string) { forget(id, true) }
  function clean(id: string) {
    if (callback.value !== id) return
    const query = { ...route.query }
    delete query.order
    delete query.checkout
    return router.replace({ path: route.path, query, hash: route.hash })
  }
  function open(id: string) {
    if (!owner.value || !id) return
    cancelled.value = false
    save(orderKey(id), String(Date.now()))
    active.value = id
  }
  function close() {
    const id = active.value
    if (!id) return
    const stillConfirming = result.value === 'confirming' || result.value === 'delayed'
    if (!stillConfirming) {
      if (details.value?.status === 'paid') settle(id)
      else forget(id)
    }
    active.value = ''
    // With storage disabled the return URL is the only durable handle.
    if (!stillConfirming || waiting(id)) return clean(id)
  }
  // Keep the same dialog and scoped order while replacing the verified callback URL.
  watch(details, (data) => {
    if (!data || active.value !== data.orderId || callback.value !== data.orderId || !waiting(data.orderId)) return
    void clean(data.orderId)
  })
  onMounted(() => watch([owner, callback, () => route.query.checkout, () => route.query.creation],
    ([user, id, checkout, creation], previous) => {
      const changedOwner = user !== previous?.[0]
      if (changedOwner) {
        active.value = ''
        cancelled.value = false
      }
      if (checkout === 'cancel') {
        active.value = ''
        cancelled.value = true
        void clean(id)
        return
      }
      if (!user || creation) {
        if (creation && active.value && details.value?.orderId === active.value && details.value?.status === 'paid') settle(active.value)
        active.value = ''
        if (creation && id) void clean(id)
        return
      }
      if (id && read(orderKey(id)) === 'seen') {
        active.value = ''
        void clean(id)
      } else if (id) open(id)
      else if (previous?.[1] && previous[1] !== details.value?.orderId) active.value = ''
    }, { immediate: true, flush: 'sync' }))
  return { active, callback, cancelled, result, details, open, close, recheck, settle }
}
