import type { Router } from 'vue-router'

const localOrigin = 'https://reelbam.invalid'

export function resolveSafeReturnTo(raw: unknown, router: Router): string {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//')
    || raw !== raw.trim() || /[\\\r\n\t]/.test(raw)) return '/'

  const url = new URL(raw, localOrigin)
  if (url.origin !== localOrigin || url.pathname.startsWith('//') || /%(?:2f|5c)/i.test(url.pathname)) return '/'

  const { name } = router.resolve(url.pathname)
  if (!name || name === 'login') return '/'

  return url.pathname + url.search + url.hash
}
