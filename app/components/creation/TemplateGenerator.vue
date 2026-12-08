<script setup lang="ts">
import PaymentResultModal from '~/components/billing/PaymentResultModal.vue'
import SingleImageGenerator from '~/components/generator/single-image/SingleImageGenerator.vue'
import type { GeneratorLifecycleState, OnceActionState, SingleImageTemplateConfig } from '~/components/generator/single-image/types'

import { mapPublicStatusToLifecycle } from '~/components/generator/single-image/types'
import { returnMessage, type GenerationAccess, type GenerationFunding } from '~~/shared/creation'
import { trackCreation } from '~/utils/creation-analytics'

const props = defineProps<{ generator: SingleImageTemplateConfig }>()
const guest = useState<string | null>('local-video-owner', () => null)
const configured = useRuntimeConfig().public.clerkConfigured
const sessionReady = useState('video-session-ready', () => false)
const checkingSession = computed(() => configured && !sessionReady.value)
const sessionOwner = useState<string | null>('video-session-user', () => null)
const payment = useTemplatePaymentReturn(props.generator.slug, computed(() => guest.value ? null : sessionOwner.value))
const { active: paymentOrder, cancelled, callback: returnOrder, result: paymentResult, details } = payment
const generatorRef = ref<InstanceType<typeof SingleImageGenerator> | null>(null)
const { selected, selectImage, assetId, upload, uploadState, uploadError, notice, login, task, taskError, creationId,
  pending, inputLocked, restoringPhoto, accessFailed, saveForCheckout, restorePurchasedImage, access, user, credits, busy, error, start, check, quote, reloadAccess, refreshBalance, recover, canDiscardPending, discardPending, reset } = useTemplateVideo(props.generator.slug, paymentOrder)
const route = useRoute()
const router = useRouter()
const sales = useRuntimeConfig().public.stripePaymentEnabled && configured
const { data: catalog } = useFetch('/api/billing/credit-packs', { immediate: sales, lazy: true })
const canPurchase = computed(() => sales && !!catalog.value?.templates.includes(props.generator.slug))
const { pending: paying, message: checkoutMessage, continuation, openCheckout } = useBillingCheckout()
const openingOnce = ref(false)
const purchase = computed(() => access.value?.purchase)
const continuationUrl = computed(() => {
  const link = continuation.value
  if (link && ((purchase.value?.resumeKey && purchase.value.orderId === link.orderId)
    || (access.value?.topUp?.resumeKey && access.value.topUp.id === link.orderId))) return link.checkoutUrl
  return null
})
const hasOrder = computed(() => !!purchase.value)
const sufficient = computed(() => credits.value !== null && credits.value >= (access.value?.creditCost ?? props.generator.creditsCost))
const canUseOnce = computed(() => purchase.value?.state === 'available' && !!access.value?.uploadAllowed
  && (access.value.enabled || access.value.reason === 'insufficient_credits')
  && (!purchase.value.imageRequired || purchase.value.image?.id === assetId.value))
const canUseCredits = computed(() => !!access.value?.enabled && sufficient.value)
const canBuyCredits = computed(() => sales && !!catalog.value?.purchasable.length)
const signedInControls = computed(() => !!user.value && !guest.value)
function canStartCheckout(current: GenerationAccess | null) {
  return current && (current.checkoutOnly || current.enabled || current.reason === 'insufficient_credits')
}
const starting = shallowRef<GenerationFunding | null>(null)
watch(user, () => { starting.value = null }, { flush: 'sync' })
const onceState = computed<OnceActionState>(() => {
  if (starting.value?.fundingSource === 'generate_once') return 'starting'
  if (pending.value || (creationId.value && !task.value)) return 'recovering'
  const currentTask = task.value?.status
  if (currentTask && !['failed', 'succeeded'].includes(currentTask)) {
    return currentTask === 'queued' || currentTask === 'processing' ? 'generating' : 'recovering'
  }
  if (checkingSession.value) return 'checking'
  if (signedInControls.value && access.value?.purchase === undefined) return accessFailed.value ? 'error' : 'checking'
  const order = purchase.value
  if (!order || order.state === 'consumed') return 'purchase'
  if (order.state === 'reserved') return order.taskStatus === 'queued' || order.taskStatus === 'processing' ? 'generating' : 'recovering'
  if (order.state === 'confirming') return order.paymentStatus === 'paid' ? 'fulfilling' : 'confirming'
  if (order.state === 'pending') return order.resumeKey && sales ? 'resume' : 'confirming'
  return order.state
})
const finishedTask = computed(() => task.value?.status === 'succeeded' || task.value?.status === 'failed')
async function leaveFinishedTask() {
  if (!creationId.value) return true
  if (!finishedTask.value) return false
  const query = { ...route.query }
  delete query.creation
  await router.replace({ query, hash: route.hash })
  return !creationId.value
}
const inspectingTask = computed(() => onceState.value === 'generating' || onceState.value === 'recovering')
const onceDisabled = computed(() => {
  if (starting.value || busy.value || paying.value) return true
  if (inspectingTask.value || onceState.value === 'error' || onceState.value === 'resume') return false
  if ((creationId.value && !finishedTask.value) || pending.value) return true
  if (onceState.value === 'available') return !canUseOnce.value || restoringPhoto.value
  return signedInControls.value && (!canPurchase.value || !canStartCheckout(access.value))
})
const creditsDisabled = computed(() => !!starting.value || (inputLocked.value && !finishedTask.value) || signedInControls.value && (!access.value || credits.value === null ||
  (sufficient.value ? !canUseCredits.value : (!canBuyCredits.value || !!access.value?.topUp))))

// Both paid buttons enter here. Keep the selected funding and displayed quote through upload and booking.
async function generate(funding: GenerationFunding, signal?: AbortSignal) {
  const owner = user.value
  const saved = pending.value
  if (busy.value || paying.value || starting.value || (creationId.value && !finishedTask.value) || !owner || signal?.aborted) return
  if (saved && (funding.fundingSource !== 'generate_once' || saved.funding?.fundingSource !== 'generate_once'
    || saved.funding.entitlementId !== funding.entitlementId)) return
  if (funding.fundingSource === 'generate_once' && (!canUseOnce.value || purchase.value?.orderId !== funding.entitlementId)) return
  starting.value = funding
  const confirmedTag = access.value?.quoteTag
  try {
    if (!await leaveFinishedTask() || signal?.aborted || starting.value !== funding || owner !== user.value) return
    const id = saved?.assetId ?? assetId.value ?? await upload()
    if (signal?.aborted || starting.value !== funding || owner !== user.value || !id || (!saved && id !== assetId.value)) return
    if (confirmedTag !== access.value?.quoteTag) { error.value = 'The quote changed. Review it and confirm again.'; return }
    await start(funding, signal)
  } finally {
    if (starting.value === funding) starting.value = null
  }
}
async function manageOnce() {
  if (onceDisabled.value) return
  if (onceState.value === 'error') { await quote(); return }
  if (onceState.value === 'resume') { await resumeCheckout(); return }
  if (inspectingTask.value) {
    if (creationId.value && !finishedTask.value) await check()
    else if (pending.value) await recover()
    else if (purchase.value?.taskId) await navigateTo({ path: route.path, query: { ...route.query, creation: purchase.value.taskId } })
    return
  }
  if (onceState.value === 'available' && purchase.value) await generate({ fundingSource: 'generate_once', entitlementId: purchase.value.orderId })
}
async function generateOnce() {
  if (onceDisabled.value || openingOnce.value || paying.value) return
  const order = purchase.value
  if (onceState.value !== 'purchase' || order || !canPurchase.value) return
  const owner = user.value
  openingOnce.value = true
  try {
    if (!await leaveFinishedTask() || owner !== user.value) return
    const latest = await quote()
    if (!latest || !canStartCheckout(latest) || latest.purchase || !owner || user.value !== owner || pending.value || !selected.value) return
    await openCheckout({ templateSlug: props.generator.slug, ...(assetId.value ? { imageAssetId: assetId.value } : {}) }, saveForCheckout)
    if (owner === user.value) await quote()
  } finally {
    openingOnce.value = false
  }
}
async function buyCredits() {
  const owner = user.value
  try { await saveForCheckout() } catch { checkoutMessage.value = 'Your photo could not be saved. Upload it or select it again before checkout.'; return }
  if (owner && owner === user.value) await navigateTo({ path: '/pricing', query: { template: props.generator.slug } })
}
async function resumeCheckout() {
  const order = purchase.value
  const owner = user.value
  if (!owner || order?.state !== 'pending' || !order.resumeKey) return
  await openCheckout({ templateSlug: props.generator.slug,
    ...(order.originalImageId ? { imageAssetId: order.originalImageId } : {}) }, undefined, order.resumeKey)
  if (owner === user.value) await quote()
}
const modalMessage = ref('')
const acting = ref(false)
let action: AbortController | undefined
watch([paymentOrder, user], () => {
  action?.abort()
  acting.value = false
  modalMessage.value = ''
}, { flush: 'sync' })
onBeforeUnmount(() => { starting.value = null; action?.abort() })
watch(paymentResult, (value) => {
  if (['once', 'saved', 'reserved', 'consumed', 'credits', 'failed', 'expired', 'refunded', 'partially_refunded'].includes(value)) void reloadAccess()
  if (value === 'credits') void refreshBalance(true)
})
const matchingPurchase = computed(() => purchase.value?.orderId === paymentOrder.value ? purchase.value : null)
const modalState = computed(() => {
  const state = matchingPurchase.value?.state
  if (paymentResult.value === 'once' && (state === 'reserved' || state === 'consumed')) return state
  return paymentResult.value
})
const onceAction = computed(() => {
  if (!access.value) return accessFailed.value ? 'Check availability' : 'Checking availability...'
  if (purchase.value?.state === 'reserved' && purchase.value.orderId !== paymentOrder.value) return 'View existing generation'
  if (matchingPurchase.value?.state === 'available' && access.value && (!access.value.uploadAllowed || !access.value.tester || access.value.checkoutOnly)) return 'Generation unavailable'
  if (restoringPhoto.value) return 'Restoring photo...'
  if (acting.value) return 'Checking your generation...'
  if (pending.value && (pending.value.funding?.fundingSource !== 'generate_once' || pending.value.funding.entitlementId !== paymentOrder.value)) return 'Recover existing request'
  if (!pending.value && (!selected.value || uploadState.value === 'invalid_file')) return 'Upload Photo'
  if (!canUseOnce.value || !matchingPurchase.value) return 'Check availability'
  return 'Generate Now'
})

async function onPaymentAction() {
  const id = paymentOrder.value
  if (!id || acting.value) return
  const state = modalState.value
  if (state === 'confirming') return
  if (state === 'delayed') { payment.recheck(); return }
  if (state === 'credits') { void refreshBalance(true); await payment.close(); return }
  if (state === 'reserved' || state === 'consumed') {
    const taskId = matchingPurchase.value?.taskId || details.value?.generation?.taskId
    payment.settle(id)
    await navigateTo({ path: '/my-creations', query: taskId ? { creation: taskId } : {} })
    return
  }
  if (state !== 'once') { await payment.close(); return }
  const intent = onceAction.value
  if (intent === 'Upload Photo') {
    void payment.close()
    await nextTick()
    generatorRef.value?.focusUpload()
    generatorRef.value?.openFileDialog()
    return
  }
  const controller = new AbortController()
  action = controller
  acting.value = true
  modalMessage.value = ''
  try {
    if (intent === 'Recover existing request') {
      await recover()
    } else if (intent === 'View existing generation' && purchase.value?.taskId) {
      await navigateTo({ path: '/my-creations', query: { creation: purchase.value.taskId } })
      return
    } else if (intent === 'Check availability') {
      await quote()
      if (!controller.signal.aborted) payment.recheck()
      return
    } else if (intent === 'Generate Now') {
      await generate({ fundingSource: 'generate_once', entitlementId: id }, controller.signal)
    }
    if (!controller.signal.aborted && !creationId.value) {
      modalMessage.value = error.value || uploadError.value || 'Your generation could not be confirmed. Check the existing request before trying again.'
    }
  } finally {
    if (action === controller) acting.value = false
  }
}
const modalBusy = computed(() => acting.value || (modalState.value === 'once' && (
  onceAction.value === 'Generation unavailable' || onceAction.value === 'Checking availability...'
  || restoringPhoto.value || busy.value || uploadState.value === 'uploading'
)))
const generationDisclosure = 'Starting generation sends your photo to fal.ai to make your video.'
const paymentMessage = computed(() => {
  if (modalMessage.value || modalState.value !== 'once') return modalMessage.value
  if (onceAction.value === 'Generate Now') return generationDisclosure
  return onceAction.value === 'Generation unavailable' ? 'Your paid generation is saved for this template.' : ''
})

async function useCheckoutPhoto() {
  const order = purchase.value
  if (order?.image && await leaveFinishedTask() && order.orderId === purchase.value?.orderId) restorePurchasedImage(order.image)
}
const state = computed<GeneratorLifecycleState | undefined>(() => {
  if (task.value) return mapPublicStatusToLifecycle(task.value.status)
  if (creationId.value) return 'recovering'
  return busy.value ? 'preparing' : undefined
})
const result = computed(() => task.value?.videoUrl ? {
  videoUrl: task.value.videoUrl, generationId: task.value.id, durationSeconds: task.value.durationSeconds,
  resolution: task.value.width && task.value.height ? `${task.value.width} × ${task.value.height}` : undefined,
} : null)
const sourceImage = computed(() => !creationId.value || (assetId.value && task.value?.inputAssetId === assetId.value) ? selected.value : null)
const restored = computed(() => task.value && returnMessage(task.value))
const accessMessage = computed(() => {
  if (access.value?.reason === 'insufficient_credits' && purchase.value?.state !== 'available') return `Insufficient Credits. Available: ${access.value.availableCredits ?? access.value.testCredits}.`
  if (access.value?.reason === 'test_limit') return 'The test generation limit has been reached. Check again later.'
  if (access.value?.reason === 'model_unavailable') return 'The video model is currently unavailable.'
  return null
})
onMounted(() => trackCreation('template_viewed', props.generator.slug))
</script>

<template>
  <SingleImageGenerator
    ref="generatorRef"
    :template="generator" :selected-image="sourceImage" :state="state" :result="result"
    :creations-href="task ? `/my-creations?creation=${encodeURIComponent(task.id)}` : '/my-creations'"
    :user="checkingSession ? undefined : { isAuthenticated: !!user, availableCredits: credits }" :purchases-closed="!canPurchase && !hasOrder && !access?.tester && !canBuyCredits" :checkout-enabled="canPurchase || hasOrder || !!access?.tester || canBuyCredits"
    :once-state="onceState" :available-count="purchase?.availableCount ?? 0" :once-disabled="onceDisabled" :credits-disabled="creditsDisabled" :quoted-credits="access?.creditCost" :checkout-busy="paying" :opening-once="openingOnce" :hide-purchase-actions="!!guest"
    :input-locked="inputLocked || paying || openingOnce || !!starting" :selection-scope="user" :upload-state="uploadState" :upload-error="uploadError"
    :failure-detail="task?.status === 'failed' ? { message: [task.message, restored].filter(Boolean).join(' '), canRetry: false } : null"
    :progress-detail="{ description: task?.message || (checkingSession ? 'Checking your session…' : creationId && !user ? 'Sign in to view your creation.' : state === 'preparing' ? 'Checking your request.' : 'You can leave this page and return to this task in My Creations.') }"
    @sign-in-required="login" @generate-once="generateOnce" @manage-once="manageOnce" @generate-with-credits="generate({ fundingSource: 'credits' })" @buy-credits="buyCredits"
    @image-selected="selectImage($event.image)" @image-removed="selectImage(null)" @retry-upload="upload" @create-again="reset"
    @download-result="trackCreation('video_download_clicked', generator.slug, task?.id)"
  >
    <template #upload-action>
      <button v-if="access?.uploadAllowed && uploadState === 'selected'" type="button" class="test-action" :disabled="inputLocked || !!starting" @click="upload">Upload image</button>
      <p v-if="notice" role="status">{{ notice }}</p>
    </template>
    <template #payment-actions>
      <div class="payment-actions">
        <button v-if="configured && returnOrder && !user && !checkingSession && !cancelled" type="button" class="inline-action" @click="login">Sign in to view your order</button>
        <a v-if="continuationUrl && !openingOnce" :href="continuationUrl" target="_blank" rel="noopener noreferrer" class="inline-action">Continue to Stripe Checkout ↗</a>
        <p v-if="checkoutMessage && !openingOnce && !paying && (onceState === 'purchase' || onceState === 'resume' || access?.topUp)" role="status">{{ checkoutMessage }}</p>
        <p v-if="cancelled && onceState === 'resume'" role="status">You left checkout. You can resume your purchase here.</p>
        <button v-if="purchase && ['resume', 'confirming', 'fulfilling'].includes(onceState)" type="button" class="order-lookup" @click="payment.open(purchase.orderId)">Check existing order</button>
        <button v-if="onceState === 'available' && purchase?.image && purchase.image.id !== assetId" type="button" class="inline-action" @click="useCheckoutPhoto">Use checkout photo</button>
        <span v-if="onceState === 'available' && (!access?.uploadAllowed || access.checkoutOnly)" role="status">Your paid generation is saved. Generation is currently unavailable.</span>
        <button v-if="(purchase?.availableCount ?? 0) > 0 && credits !== null && !sufficient && canBuyCredits && !access?.topUp" type="button" class="inline-action" :disabled="paying || !!starting" @click="buyCredits">Buy credits</button>
        <template v-if="access?.topUp">
          <button type="button" class="inline-action" @click="payment.open(access.topUp.id)">Check Credits order</button>
          <button v-if="access.topUp.resumeKey" type="button" class="inline-action" :disabled="paying" @click="openCheckout({ productKey: access.topUp.productKey, returnTemplateSlug: generator.slug }, undefined, access.topUp.resumeKey)">Resume top-up</button>
        </template>
      </div>
    </template>
    <template #test-action>
      <template v-if="access?.tester">
        <p v-if="sourceImage && (access.enabled || canUseOnce)" class="generation-disclosure">{{ generationDisclosure }}</p>
        <button v-if="guest || pending" type="button" class="test-action" :disabled="busy || (!pending && (!access.enabled || !assetId))" @click="start()">
          {{ pending ? 'Confirm same request' : 'Generate in development' }}<template v-if="!pending || pending.funding?.fundingSource !== 'generate_once'"> · {{ access.creditCost }} Credits</template>
        </button>
        <p v-if="guest">This test uses your fal balance.</p>
        <p v-if="accessMessage" role="status">{{ accessMessage }} <button type="button" class="inline-action" @click="quote">Check availability</button></p>
      </template>
      <p v-else-if="guest && access" role="status">Local video generation is switched off.</p>
      <button v-if="pending" type="button" class="test-action" :disabled="busy" @click="recover">Recover existing request</button>
      <button v-if="canDiscardPending" type="button" class="inline-action" :disabled="busy" @click="discardPending">Choose another photo</button>
    </template>
  </SingleImageGenerator>
  <PaymentResultModal
    :open="!!paymentOrder" :state="modalState" :order="details" :template="generator"
    :once-action="onceAction" :busy="modalBusy"
    :message="paymentMessage" @close="payment.close" @primary="onPaymentAction" />
  <p v-if="error || taskError" role="alert">{{ error || taskError }}</p>
  <nav v-if="creationId || (guest && !access && error)" class="task-links" aria-label="Creation actions">
    <button v-if="!user && !checkingSession" type="button" @click="login">Sign in to view this creation</button>
    <button v-else-if="creationId && (taskError || state === 'recovering' || state === 'needs_review' || state === 'saving')" type="button" @click="check">Check existing task</button>
    <button v-if="guest && !access && error" type="button" @click="quote">Check availability</button>
    <NuxtLink v-if="creationId && state !== 'completed'" to="/my-creations">View in My Creations</NuxtLink>
    <button v-if="creationId && taskError" type="button" @click="reset">Back to upload</button>
  </nav>
</template>

<style scoped>
.payment-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; font-size: .85rem; color: var(--subtle); }
.payment-actions:empty { display: none; }
.generation-disclosure { color: var(--muted); font: 450 12px/1.5 var(--sans); }
.order-lookup { color: var(--muted); font: 500 13px/1.5 var(--sans); text-decoration: underline; text-underline-offset: .16em; }
.order-lookup:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
.task-links { display: flex; gap: 18px; justify-content: flex-end; margin-top: 12px; }
.task-links button, .task-links a, .inline-action { color: var(--brand-accent); text-decoration: underline; }
.test-action { justify-self: start; color: var(--paper); border: 1px solid var(--line); border-radius: 8px; padding: 9px 14px; }
.test-action:disabled { opacity: .55; }
</style>
