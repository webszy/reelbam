import type { Router } from 'vue-router'

const localOrigin = 'https://reelbam.invalid'

function parseSafeReturnTo(raw: unknown, router: Router): string | null {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//')
    || raw !== raw.trim() || /[\\\r\n\t]/.test(raw)) return null

  const url = new URL(raw, localOrigin)
  if (url.origin !== localOrigin || url.pathname.startsWith('//') || /%(?:2f|5c)/i.test(url.pathname)) return null

  const { name } = router.resolve(url.pathname)
  if (!name || name === 'login') return null

  return url.pathname + url.search + url.hash
}

export function resolveSafeReturnTo(raw: unknown, router: Router): string {
  return parseSafeReturnTo(raw, router) ?? '/'
}

export function loginCompletionUrl(origin: string, destination: string): URL {
  // Clerk uses the outer hash for its own routes. Carry the entire app URL inside one query value.
  const login = new URL('/login', origin)
  login.searchParams.set('returnTo', destination)
  return login
}

export function resolvePendingLoginDestination(saved: unknown, router: Router): string | null {
  const route = router.currentRoute.value
  const destination = parseSafeReturnTo(saved, router)
  if (route.name === 'login') return parseSafeReturnTo(route.query.returnTo, router) ?? destination ?? '/'
  if (!destination) return null

  if (route.path !== router.resolve(destination).path) return null
  if (route.fullPath === destination) return destination
  // Clerk may return to the bare page, or temporarily replace its fragment with a verification route.
  if (route.hash.startsWith('#/') || route.fullPath === route.path) return destination
  if (!route.hash && route.fullPath === destination.split('#')[0]) return destination
  return null
}
