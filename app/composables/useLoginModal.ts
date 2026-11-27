import { resolveSafeReturnTo } from '~/utils/safe-return-to'

const pendingLoginKey = 'reelbam:login:returnTo'

export function useLoginModal() {
  const router = useRouter()
  const route = router.currentRoute
  const isOpen = useState('login-modal-open', () => false)
  const returnTo = useState('login-modal-return-to', () => '/')
  const currentDestination = computed(() => resolveSafeReturnTo(
    route.value.name === 'login' ? route.value.query.returnTo : route.value.fullPath,
    router,
  ))

  function open() {
    const destination = currentDestination.value
    try {
      sessionStorage.setItem(pendingLoginKey, destination)
    } catch {
      return navigateTo({ path: '/login', query: { returnTo: destination } })
    }
    returnTo.value = destination
    isOpen.value = true
  }

  function close() {
    isOpen.value = false
    try { sessionStorage.removeItem(pendingLoginKey) } catch { return }
  }

  function resume() {
    let saved: string | null
    try { saved = sessionStorage.getItem(pendingLoginKey) } catch { return }
    if (!saved) return

    const destination = resolveSafeReturnTo(saved, router)
    const samePage = router.resolve(destination).path === route.value.path
    if (samePage && (route.value.fullPath === destination || route.value.hash.startsWith('#/'))) {
      returnTo.value = destination
      isOpen.value = true
    } else {
      close()
    }
  }

  return { isOpen, returnTo, currentDestination, open, close, resume }
}
