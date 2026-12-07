/** Only a guest who opens sign-in needs a temporary copy across an OAuth navigation. */
export const draftLifetime = 15 * 60_000
export interface LoginPhoto { key: string, expires: number, file: File, width?: number, height?: number }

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

type CheckoutAsset = { id: string, name: string, sizeBytes: number, mimeType: string, width?: number, height?: number }
type CheckoutPhoto = { key: string, expires: number } & ({ photo: LoginPhoto } | { asset: CheckoutAsset })
const returnPhotoKey = (owner: string, slug: string, order: string) => `return:${owner}:${slug}:${order}`

// A noopener Checkout tab has its own sessionStorage. Keep its order-specific
// photo in the same expiring IndexedDB store as the original checkout draft.
export async function rememberCheckoutPhoto(owner: string, slug: string, order: string) {
  const saved = JSON.parse(sessionStorage.getItem(`reelbam:photo:${owner}:${slug}`) ?? 'null')
  if (!saved) return
  const key = returnPhotoKey(owner, slug, order)
  let record: CheckoutPhoto
  if (typeof saved.photoKey === 'string' && saved.photoKey.startsWith(`checkout:${owner}:${slug}:`)) {
    const photo = await readLoginPhoto(saved.photoKey)
    if (!photo || photo.expires <= Date.now()) return
    record = { key, expires: photo.expires, photo }
  } else if (typeof saved.id === 'string' && /^img_[\w-]{1,100}$/.test(saved.id)) {
    record = { key, expires: Date.now() + draftLifetime, asset: saved }
  } else return
  // A resumed checkout keeps its first photo.
  await withPhotos(store => store.add(record))
}
export function readCheckoutPhoto(owner: string, slug: string, order: string): Promise<CheckoutPhoto | undefined> {
  return withPhotos(store => store.get(returnPhotoKey(owner, slug, order)))
}

export function saveLoginPhoto(draft: LoginPhoto) { return withPhotos(store => store.put(draft)) }
export function readLoginPhoto(key: string): Promise<LoginPhoto | undefined> { return withPhotos(store => store.get(key)) }
export function takeLoginPhoto(key: string): Promise<LoginPhoto | undefined> {
  return withPhotos(store => {
    const request = store.get(key)
    request.onsuccess = () => store.delete(key)
    return request
  })
}
export function forgetLoginPhoto(key: string) { return withPhotos(store => store.delete(key)).catch(() => {}) }
export function sweepLoginPhotos() { return withPhotos(store => store.count()).catch(() => {}) }

export function reconcileLoginPhotos(owner: string | null, returnPath: string | null) {
  try {
    const prefix = 'reelbam:photo:guest:'
    for (let index = sessionStorage.length - 1; index >= 0; index--) {
      const key = sessionStorage.key(index)
      if (key?.startsWith('reelbam:checkout:') || key?.startsWith('reelbam:order:')) {
        if (key.split(':')[2] !== owner) sessionStorage.removeItem(key)
        continue
      }
      if (!key?.startsWith('reelbam:photo:')) continue
      if (!key.startsWith(prefix)) {
        if (!key.startsWith(`reelbam:photo:${owner}:`)) {
          const draft = JSON.parse(sessionStorage.getItem(key) ?? 'null')
          if (draft?.photoKey) void forgetLoginPhoto(draft.photoKey)
          sessionStorage.removeItem(key)
        }
        continue
      }
      const draft = JSON.parse(sessionStorage.getItem(key) ?? 'null')
      const matches = returnPath === `/templates/${key.slice(prefix.length)}`
      if (draft?.expires > Date.now() && (draft.owner ? draft.owner === owner : matches)) {
        if (owner && !draft.owner) sessionStorage.setItem(key, JSON.stringify({ ...draft, owner }))
      } else {
        sessionStorage.removeItem(key)
        if (draft?.key) void forgetLoginPhoto(draft.key)
      }
    }
  } catch { /* Browser storage may be disabled. */ }
}
