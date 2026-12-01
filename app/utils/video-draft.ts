/** Only a guest who opens sign-in needs a temporary copy across an OAuth navigation. */
export const draftLifetime = 15 * 60_000
interface LoginPhoto { key: string, expires: number, file: File, width?: number, height?: number }

async function withPhotos<T>(operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('reelbam-login-photo', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('photos', { keyPath: 'key' }).createIndex('expires', 'expires')
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('photos', 'readwrite')
      const store = tx.objectStore('photos')
      const expired = store.index('expires').openCursor(IDBKeyRange.upperBound(Date.now()))
      expired.onsuccess = () => { const row = expired.result; if (row) { row.delete(); row.continue() } }
      const request = operation(store)
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = tx.onerror = () => reject(tx.error)
    })
  }
  finally { db.close() }
}

export function saveLoginPhoto(draft: LoginPhoto) { return withPhotos(store => store.put(draft)) }
export function readLoginPhoto(key: string): Promise<LoginPhoto | undefined> { return withPhotos(store => store.get(key)) }
export function forgetLoginPhoto(key: string) { return withPhotos(store => store.delete(key)).catch(() => {}) }
export function sweepLoginPhotos() { return withPhotos(store => store.count()).catch(() => {}) }

export function forgetOwnerPhotos(owner: string) {
  try {
    const prefix = `reelbam:photo:${owner}:`
    for (let index = sessionStorage.length - 1; index >= 0; index--) {
      const key = sessionStorage.key(index)
      if (key?.startsWith(prefix)) sessionStorage.removeItem(key)
    }
  } catch { /* Browser storage may be disabled. */ }
}
