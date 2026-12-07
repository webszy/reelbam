export const checkoutUpdates = 'reelbam:checkout:finished'

export function clearCheckoutIntent(owner: string, order: string) {
  try {
    const link = `reelbam:order:${owner}:${order}`
    const intent = JSON.parse(sessionStorage.getItem(link) ?? 'null')
    if (!intent?.storage?.startsWith(`reelbam:checkout:${owner}:`)) return
    if (sessionStorage.getItem(intent.storage) === intent.key) sessionStorage.removeItem(intent.storage)
    sessionStorage.removeItem(link)
  } catch { /* The verified order remains readable with browser storage disabled. */ }
}
