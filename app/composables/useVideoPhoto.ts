import type { GenerationAccess, TemplatePurchase } from '../../shared/creation.ts'
import type { ImageUploadState, SelectedInputImage } from '../components/generator/single-image/types.ts'
import { draftLifetime, readCheckoutPhoto, forgetLoginPhoto, readLoginPhoto, takeLoginPhoto, saveLoginPhoto, sweepLoginPhotos, type LoginPhoto } from '../utils/video-draft.ts'
import { trackCreation } from '../utils/creation-analytics.ts'

export function readDraft<T>(key: string): T | null {
  try { return JSON.parse(sessionStorage.getItem(key) ?? 'null') } catch { return null }
}
export function writeDraft(key: string, value: unknown) {
  try {
    if (value === null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, JSON.stringify(value))
    return true
  } catch { return false }
}

export function useVideoPhoto(slug: string, user: Ref<string | null>, access: Ref<GenerationAccess | null>, locked: Ref<boolean>) {
  const selected = shallowRef<SelectedInputImage | null>(null)
  const assetId = ref<string | null>(null)
  const uploadState = ref<ImageUploadState | null>(null)
  const uploadError = ref('')
  const notice = ref('')
  const login = useLoginModal()
  const guestKey = `reelbam:photo:guest:${slug}`
  const assetKey = (owner: string) => `reelbam:photo:${owner}:${slug}`
  let version = 0
  let controller: AbortController | undefined
  let restoredUrl: string | undefined
  let expiry: ReturnType<typeof setTimeout> | undefined

  function clearLocal() {
    version++
    controller?.abort()
    if (restoredUrl) URL.revokeObjectURL(restoredUrl)
    restoredUrl = undefined
    assetId.value = null
    selected.value = null
    uploadState.value = null
    uploadError.value = notice.value = ''
  }
  function forgetGuest() {
    const draft = readDraft<{ key: string }>(guestKey)
    if (draft?.key) void forgetLoginPhoto(draft.key)
    writeDraft(guestKey, null)
    clearTimeout(expiry)
  }
  function forgetOwnerPhoto(owner: string) {
    const draft = readDraft<{ photoKey?: string }>(assetKey(owner))
    if (draft?.photoKey?.startsWith(`checkout:${owner}:${slug}:`)) void forgetLoginPhoto(draft.photoKey)
    writeDraft(assetKey(owner), null)
  }
  function reset() {
    clearLocal()
    forgetGuest()
    if (user.value) forgetOwnerPhoto(user.value)
  }
  function selectImage(image: SelectedInputImage | null) {
    if (locked.value) return
    reset()
    if (!image?.file || image.isSample) return
    selected.value = image
    uploadState.value = 'selected'
  }
  async function saveForLogin() {
    const image = selected.value
    if (user.value || !image?.file) return
    forgetGuest()
    const key = crypto.randomUUID()
    const expires = Date.now() + draftLifetime
    if (!writeDraft(guestKey, { key, expires })) {
      notice.value = 'If sign-in opens a new page, please select your photo again.'
      return
    }
    try {
      await saveLoginPhoto({ key, expires, file: image.file, width: image.width, height: image.height })
      if (readDraft<{ key: string }>(guestKey)?.key !== key) { await forgetLoginPhoto(key); return }
      clearTimeout(expiry)
      expiry = setTimeout(() => { void forgetLoginPhoto(key) }, Math.max(0, expires - Date.now()))
    }
    catch { notice.value = 'If sign-in opens a new page, please select your photo again.' }
  }
  async function restore(owner: string | null, previous?: string | null, order?: string) {
    const local = !previous && selected.value?.file ? selected.value : null
    const retainedUrl = local ? restoredUrl : undefined
    if (local) restoredUrl = undefined
    clearLocal()
    if (previous && previous !== owner) { forgetOwnerPhoto(previous); forgetGuest() }
    const revision = version
    const draft = readDraft<{ key: string, expires: number, owner?: string }>(guestKey)
    if (!owner) {
      if (draft && !draft.owner && draft.expires > Date.now() && (login.isOpen.value || login.destination?.value)) {
        const photo = await readLoginPhoto(draft.key).catch(() => null)
        if (photo && version === revision) selectRestored(photo)
      }
      return
    }
    if (local) {
      restoredUrl = retainedUrl
      selected.value = local
      uploadState.value = 'selected'
      forgetGuest()
      return
    }
    const returned = order ? await readCheckoutPhoto(owner, slug, order).catch(() => undefined) : undefined
    if (version !== revision) return
    const live = returned && returned.expires > Date.now() ? returned : null
    if (live && 'photo' in live) {
      selectRestored(live.photo)
      // The opener can independently discard its own checkout draft.
      writeDraft(assetKey(owner), { returnOrder: order })
      return
    }
    if (draft && !live) {
      writeDraft(guestKey, null)
      const photo = draft.expires > Date.now() && (!draft.owner || draft.owner === owner)
        ? await takeLoginPhoto(draft.key).catch(() => null) : null
      if (version !== revision) return
      if (!photo) void forgetLoginPhoto(draft.key)
      if (photo?.file && photo.expires > Date.now()) {
        selectRestored(photo)
        return
      }
      notice.value = 'Please select your photo again to continue.'
    }
    const saved: (Omit<SelectedInputImage, 'file' | 'previewUrl'> & { photoKey?: string, returnOrder?: string }) | null =
      live && 'asset' in live ? live.asset : readDraft(assetKey(owner))
    if (!order && saved?.returnOrder) {
      const draft = await readCheckoutPhoto(owner, slug, saved.returnOrder).catch(() => null)
      if (version !== revision) return
      if (draft && 'photo' in draft && draft.expires > Date.now()) selectRestored(draft.photo)
      else notice.value = 'Your photo draft expired. Please select a photo to continue.'
      return
    }
    if (saved?.photoKey?.startsWith(`checkout:${owner}:${slug}:`)) {
      const photo = await readLoginPhoto(saved.photoKey).catch(() => null)
      if (version !== revision) return
      if (photo && photo.expires > Date.now()) selectRestored(photo)
      else { forgetOwnerPhoto(owner); notice.value = 'Your photo draft expired. Please select a photo to continue.' }
      return
    }
    if (!saved || !/^img_[\w-]{1,100}$/.test(saved.id)) return
    const url = `/api/video/assets/${encodeURIComponent(saved.id)}`
    controller = new AbortController()
    try {
      await $fetch(url, { method: 'HEAD', retry: 0, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]) })
      if (version !== revision) return
      writeDraft(assetKey(owner), saved)
      selected.value = { ...saved, previewUrl: url }
      assetId.value = saved.id
      uploadState.value = 'ready'
    }
    catch {
      if (version === revision) notice.value = 'Your saved upload is unavailable. Please select your photo again.'
    }
  }
  async function saveForCheckout() {
    const image = selected.value
    const owner = user.value
    if (!image?.file || !owner) return
    const key = `checkout:${owner}:${slug}:${crypto.randomUUID()}`
    await saveLoginPhoto({ key, expires: Date.now() + draftLifetime, file: image.file, width: image.width, height: image.height })
    if (user.value !== owner || image !== selected.value) { await forgetLoginPhoto(key); throw new Error('Selection changed') }
    if (!writeDraft(assetKey(owner), { photoKey: key })) { await forgetLoginPhoto(key); throw new Error('Photo draft storage unavailable') }
  }
  function restorePurchasedImage(image: NonNullable<TemplatePurchase['image']>) {
    if (!user.value || locked.value || assetId.value === image.id) return
    clearLocal()
    const saved = { ...image, name: 'Checkout photo' }
    assetId.value = image.id
    selected.value = { ...saved, previewUrl: `/api/video/assets/${encodeURIComponent(image.id)}` }
    uploadState.value = 'ready'
    forgetOwnerPhoto(user.value)
    writeDraft(assetKey(user.value), saved)
  }
  function selectRestored(photo: LoginPhoto) {
    restoredUrl = URL.createObjectURL(photo.file)
    selected.value = { id: photo.key, file: photo.file, name: photo.file.name, mimeType: photo.file.type,
      sizeBytes: photo.file.size, width: photo.width, height: photo.height, previewUrl: restoredUrl }
    uploadState.value = 'selected'
  }
  async function upload() {
    const image = selected.value
    const owner = user.value
    if (!owner || locked.value || !access.value?.uploadAllowed || !image?.file || image.isSample || uploadState.value === 'uploading') return
    const revision = ++version
    controller?.abort()
    controller = new AbortController()
    uploadState.value = 'uploading'
    uploadError.value = notice.value = ''
    trackCreation('image_upload_started', slug)
    try {
      const saved = await $fetch('/api/video/assets', { method: 'POST', query: { template: slug },
        headers: { 'content-type': image.file.type }, body: image.file, retry: 0, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]) })
      if (version !== revision || owner !== user.value) return
      const { name, sizeBytes, mimeType, width, height } = image
      const savedPhoto = { id: saved.assetId, name, sizeBytes, mimeType, width, height }
      assetId.value = saved.assetId
      selected.value = { ...savedPhoto, previewUrl: `/api/video/assets/${encodeURIComponent(saved.assetId)}` }
      forgetOwnerPhoto(owner)
      writeDraft(assetKey(owner), savedPhoto)
      if (restoredUrl) URL.revokeObjectURL(restoredUrl)
      restoredUrl = undefined
      uploadState.value = 'ready'
      trackCreation('image_upload_succeeded', slug)
      return saved.assetId
    }
    catch (cause) {
      if (version !== revision || owner !== user.value) return
      const response = cause as { statusCode?: number, data?: { data?: { category?: string }, statusMessage?: string } }
      const status = response.statusCode
      const invalid = [400, 413, 415, 422].includes(status ?? 0)
      uploadState.value = invalid ? 'invalid_file' : 'upload_failed'
      uploadError.value = invalid ? 'This image does not meet the template’s dimensions, size or format requirements. Choose another file.'
        : status === 403 ? 'Uploads are unavailable for this account or template.' : 'Upload failed. Check your connection and retry the upload.'
      if (((status === 422 && response.data?.data?.category === 'invalid_dimensions')
        || (status === 413 && response.data?.data?.category === 'image_too_large')) && response.data?.statusMessage) {
        uploadError.value = response.data.statusMessage
      }
      trackCreation('image_upload_failed', slug, undefined, invalid ? 'invalid_input' : 'upload_failed')
    }
  }
  onMounted(() => {
    void sweepLoginPhotos()
    watch(login.isOpen, (open) => {
      if (open && !readDraft(guestKey)) void saveForLogin()
      if (!open && !user.value) forgetGuest()
    })
  })
  async function openLogin() {
    const revision = version
    await saveForLogin()
    if (version === revision && !user.value) login.open()
  }
  onBeforeUnmount(() => { clearLocal(); clearTimeout(expiry) })
  return { selected, selectImage, assetId, uploadState, uploadError, notice, upload, restore, reset, saveForCheckout, restorePurchasedImage, login: openLogin }
}
