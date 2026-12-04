<script setup lang="ts">
import SingleImageGenerator from '~/components/generator/single-image/SingleImageGenerator.vue'
import type { GeneratorLifecycleState, SingleImageTemplateConfig } from '~/components/generator/single-image/types'

import { mapPublicStatusToLifecycle } from '~/components/generator/single-image/types'
import { returnMessage, type GenerationFunding } from '~~/shared/creation'
import { trackCreation } from '~/utils/creation-analytics'

const props = defineProps<{ generator: SingleImageTemplateConfig }>()
const guest = useState<string | null>('local-video-owner', () => null)
const configured = useRuntimeConfig().public.clerkConfigured
const sessionReady = useState('video-session-ready', () => false)
const checkingSession = computed(() => configured && !sessionReady.value)
const { selected, selectImage, assetId, upload, uploadState, uploadError, notice, login, task, taskError, creationId,
  pending, inputLocked, saveForCheckout, restorePurchasedImage, access, user, credits, busy, error, start, check, quote, recover, canDiscardPending, discardPending, reset } = useTemplateVideo(props.generator.slug)
const route = useRoute()
const sales = useRuntimeConfig().public.stripePaymentEnabled && configured
const { data: catalog } = await useFetch('/api/billing/credit-packs', { immediate: sales })
const canPurchase = computed(() => sales && !!catalog.value?.templates.includes(props.generator.slug))
const { pending: paying, message: checkoutMessage, openCheckout } = useBillingCheckout()
const purchase = computed(() => access.value?.purchase)
const hasOrder = computed(() => !!purchase.value)
const sufficient = computed(() => credits.value !== null && credits.value >= (access.value?.creditCost ?? props.generator.creditsCost))
const canUseOnce = computed(() => purchase.value?.state === 'available' && !!access.value?.uploadAllowed
  && (access.value.enabled || access.value.reason === 'insufficient_credits')
  && (!purchase.value.imageRequired || purchase.value.image?.id === assetId.value))
const canUseCredits = computed(() => !!access.value?.enabled && sufficient.value)
const canBuyCredits = computed(() => sales && !!catalog.value?.purchasable.length)
const signedInControls = computed(() => !!user.value && !guest.value)
const onceDisabled = computed(() => signedInControls.value && (!access.value || !!pending.value ||
  (hasOrder.value ? !canUseOnce.value : !canPurchase.value)))
const creditsDisabled = computed(() => signedInControls.value && (!access.value || credits.value === null || !!pending.value ||
  (sufficient.value ? !canUseCredits.value : (!canBuyCredits.value || !!access.value?.topUp))))

async function generate(funding: GenerationFunding) {
  const owner = user.value
  if (busy.value || paying.value || pending.value || !owner) return
  const confirmedTag = access.value?.quoteTag
  const id = assetId.value ?? await upload()
  if (!id || id !== assetId.value || owner !== user.value) return
  if (confirmedTag !== access.value?.quoteTag) { error.value = 'The quote changed. Review it and confirm again.'; return }
  await start(funding)
}
async function generateOnce() {
  if (onceDisabled.value) return
  const order = purchase.value
  if (order?.state === 'available') return generate({ fundingSource: 'generate_once', entitlementId: order.orderId })
  if (order || !canPurchase.value) return
  const owner = user.value
  const latest = await quote()
  if (!latest || latest.purchase || !owner || user.value !== owner || pending.value || !selected.value) return
  await openCheckout({ templateSlug: props.generator.slug, ...(assetId.value ? { imageAssetId: assetId.value } : {}) }, saveForCheckout)
}
async function buyCredits() {
  const owner = user.value
  try { await saveForCheckout() } catch { checkoutMessage.value = 'Your photo could not be saved. Upload it or select it again before checkout.'; return }
  if (owner && owner === user.value) await navigateTo({ path: '/pricing', query: { template: props.generator.slug } })
}
function resumeCheckout() {
  const order = purchase.value
  if (order?.state === 'pending' && order.resumeKey) void openCheckout({ templateSlug: props.generator.slug,
    ...(order.originalImageId ? { imageAssetId: order.originalImageId } : {}) }, undefined, order.resumeKey)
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
  if (access.value?.reason === 'insufficient_credits') return `Insufficient Credits. Available: ${access.value.availableCredits ?? access.value.testCredits}.`
  if (access.value?.reason === 'test_limit') return 'The test generation limit has been reached. Check again later.'
  if (access.value?.reason === 'model_unavailable') return 'The video model is currently unavailable.'
  return null
})
onMounted(() => trackCreation('template_viewed', props.generator.slug))
</script>

<template>
  <SingleImageGenerator
    :template="generator" :selected-image="sourceImage" :state="state" :result="result"
    :creations-href="task ? `/my-creations?creation=${encodeURIComponent(task.id)}` : '/my-creations'"
    :user="checkingSession ? undefined : { isAuthenticated: !!user, availableCredits: credits }" :purchases-closed="!canPurchase && !hasOrder && !access?.tester && !canBuyCredits" :checkout-enabled="canPurchase || hasOrder || !!access?.tester || canBuyCredits"
    :once-state="purchase?.state" :once-disabled="onceDisabled" :credits-disabled="creditsDisabled" :quoted-credits="access?.creditCost" :checkout-busy="paying" :hide-purchase-actions="!!guest"
    :input-locked="inputLocked || paying" :selection-scope="user" :upload-state="uploadState" :upload-error="uploadError"
    :failure-detail="task?.status === 'failed' ? { message: [task.message, restored].filter(Boolean).join(' '), canRetry: false } : null"
    :progress-detail="{ description: task?.message || (checkingSession ? 'Checking your session…' : creationId && !user ? 'Sign in to view your creation.' : state === 'preparing' ? 'Checking your request.' : 'You can leave this page and return to this task in My Creations.') }"
    @sign-in-required="login" @generate-once="generateOnce" @generate-with-credits="generate({ fundingSource: 'credits' })" @buy-credits="buyCredits"
    @image-selected="selectImage($event.image)" @image-removed="selectImage(null)" @retry-upload="upload" @create-again="reset"
    @download-result="trackCreation('video_download_clicked', generator.slug, task?.id)"
  >
    <template #upload-action>
      <button v-if="access?.uploadAllowed && uploadState === 'selected'" type="button" class="test-action" :disabled="inputLocked" @click="upload">Upload image</button>
      <p v-if="checkoutMessage" role="status">{{ checkoutMessage }}</p>
      <p v-else-if="route.query.checkout === 'cancel'" role="status">You left checkout. You can resume your purchase here.</p>
      <p v-if="access?.topUp" role="status">Your Credits payment is being confirmed.
        <NuxtLink :to="{ path: '/pricing', query: { order: access.topUp.id } }">Check top-up</NuxtLink>
        <button v-if="access.topUp.resumeKey" type="button" class="inline-action" :disabled="paying" @click="openCheckout({ productKey: access.topUp.productKey, returnTemplateSlug: generator.slug }, undefined, access.topUp.resumeKey)">Resume top-up</button>
      </p>
      <p v-if="purchase?.state === 'available'" role="status">Your one-time generation is paid. {{ !access?.uploadAllowed ? 'Generation is currently unavailable.' : !selected ? 'Select a photo to continue.' : 'Confirm when your photo is ready.' }}
        <button v-if="purchase.image && purchase.image.id !== assetId" type="button" class="inline-action" @click="restorePurchasedImage(purchase.image)">Use checkout photo</button>
      </p>
      <p v-if="purchase?.state === 'pending' || purchase?.state === 'confirming'" role="status">Payment confirming.
        <NuxtLink :to="{ path: '/pricing', query: { order: purchase.orderId } }">Check existing order</NuxtLink>
        <button v-if="purchase.resumeKey" type="button" class="inline-action" :disabled="paying" @click="resumeCheckout">Resume checkout</button>
      </p>
      <NuxtLink v-if="purchase?.taskId" :to="{ query: { ...route.query, creation: purchase.taskId } }">Open existing generation</NuxtLink>
      <p v-if="notice" role="status">{{ notice }}</p>
    </template>
    <template #test-action>
      <template v-if="access?.tester">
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
  <p v-if="error || taskError" role="alert">{{ error || taskError }}</p>
  <nav v-if="creationId || (user && !access && error)" class="task-links" aria-label="Creation actions">
    <button v-if="!user && !checkingSession" type="button" @click="login">Sign in to view this creation</button>
    <button v-else-if="creationId && (taskError || state === 'recovering' || state === 'needs_review' || state === 'saving')" type="button" @click="check">Check existing task</button>
    <button v-if="user && !access && error" type="button" @click="quote">Check availability</button>
    <NuxtLink v-if="creationId && state !== 'completed'" to="/my-creations">View in My Creations</NuxtLink>
    <button v-if="creationId && taskError" type="button" @click="reset">Back to upload</button>
  </nav>
</template>

<style scoped>
.task-links { display: flex; gap: 18px; justify-content: flex-end; margin-top: 12px; }
.task-links button, .task-links a, .inline-action { color: var(--brand-accent); text-decoration: underline; }
.test-action { justify-self: start; color: var(--paper); border: 1px solid var(--line); border-radius: 8px; padding: 9px 14px; }
.test-action:disabled { opacity: .55; }
</style>
