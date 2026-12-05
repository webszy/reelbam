import { isNavigationFailure, NavigationFailureType } from 'vue-router'
import { resolvePendingLoginDestination, resolveSafeReturnTo } from '~/utils/safe-return-to'

const pendingLoginKey = 'reelbam:login:returnTo'

export function useLoginModal() {
  const router = useRouter()
  const route = router.currentRoute
  const isOpen = useState('login-modal-open', () => false)
  const pending = useState<string | null>('login-modal-return-to', () => null)
  const isLoginPage = computed(() => route.value.name === 'login')
  const destination = computed(() => resolvePendingLoginDestination(pending.value, router))
  const currentDestination = computed(() => destination.value ?? resolveSafeReturnTo(route.value.fullPath, router))

  function remember(target: string) {
    pending.value = target
    try {
      sessionStorage.setItem(pendingLoginKey, target)
      return true
    } catch {
      return false
    }
  }

  function open() {
    if (isLoginPage.value || isOpen.value) return
    const { pathname, search, hash } = window.location
    const target = destination.value ?? resolveSafeReturnTo(pathname + search + hash, router)
    if (!remember(target)) return router.push({ name: 'login', query: { returnTo: target } })
    isOpen.value = true
  }

  function clear() {
    isOpen.value = false
    pending.value = null
    try { sessionStorage.removeItem(pendingLoginKey) } catch { /* Storage may be disabled. */ }
  }

  async function finish(target: string | null) {
    const loginRoute = isLoginPage.value ? route.value : null
    clear()
    if (!target) return
    const { path, query, hash, href } = router.resolve(target)
    const { pathname, search, hash: browserHash } = window.location
    if (route.value.fullPath === target && pathname + search + browserHash === href) return

    // Force navigation when Clerk changed the browser hash without notifying Vue Router.
    const location = { path, query, hash, force: true }
    if (router.resolve(location).href !== href) {
      // Preserve the exact URL if Vue Router would re-encode or reorder its parameters.
      window.location.replace(href)
      return
    }
    const failure = await router.replace(location)
    // Clerk can navigate to the current /login again while this return is in flight.
    if (route.value === loginRoute && isNavigationFailure(failure, NavigationFailureType.cancelled)) {
      window.location.replace(href)
    }
  }

  function close() {
    if (isOpen.value && !isLoginPage.value) return finish(destination.value)
  }

  function restore() {
    try { pending.value = sessionStorage.getItem(pendingLoginKey) } catch { /* Use the login URL's returnTo. */ }
  }

  function syncSession(loaded: boolean, signedIn: boolean) {
    const target = destination.value
    if (!target) {
      if (pending.value !== null) clear()
      return
    }
    if (loaded && signedIn) return finish(target)

    if (isLoginPage.value) {
      isOpen.value = false
      if (pending.value !== target) remember(target)
    } else if (loaded) {
      isOpen.value = true
    }
  }

  return { isOpen, isLoginPage, destination, currentDestination, open, close, restore, syncSession }
}
