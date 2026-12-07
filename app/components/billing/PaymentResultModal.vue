<script setup lang="ts">
import type { PaymentResult } from '~/composables/usePaymentConfirmation'
import type { BillingOrderStatusData } from '~~/server/types/api'
import type { SingleImageTemplateConfig } from '~~/shared/single-image-template'

const props = defineProps<{
  open: boolean
  state: PaymentResult
  order: BillingOrderStatusData | null
  template: SingleImageTemplateConfig
  onceAction: string
  busy: boolean
  message: string
}>()
const emit = defineEmits<{ close: [], primary: [] }>()
const copy = {
  confirming: ['Confirming your payment...', "We're securely verifying your payment. This usually takes just a moment.", 'Confirming payment...'],
  once: ['Payment successful!', "You're all set. Let's bring your photo to life.", 'Generate Now'],
  credits: ['Credits added!', 'Your credits are ready. Keep creating.', 'Continue Creating'],
  delayed: ['Payment confirmation is taking longer than expected', 'Your payment may still be processing. You can check its status again without making another payment.', 'Check Payment Status'],
  reserved: ['Generation already started', 'Your purchase is assigned to an existing generation.', 'View generation'],
  consumed: ['Generation complete', 'Your one-time entitlement was used for this creation.', 'View creation'],
  saved: ['Your generation is saved', 'Your purchase is confirmed. Generation is currently unavailable for this configuration.', 'Close'],
  expired: ['Checkout expired', 'This checkout session has expired. You can return to the template to start again.', 'Close'],
  failed: ['Payment failed', 'Your payment could not be completed. You can return to the template to try again.', 'Close'],
  refunded: ['Payment refunded', 'This order has been refunded.', 'Close'],
  partially_refunded: ['Payment partially refunded', 'A partial refund has been recorded for this order.', 'Close'],
  unavailable: ['Order unavailable', 'This order is unavailable for this account or template.', 'Close'],
  legacy: ['Payment confirmed', 'You can view this order in your billing history.', 'Close'],
} as const
const content = computed(() => copy[props.state])
const primary = computed(() => props.state === 'once' ? props.onceAction : content.value[2])
const secondary = computed(() => props.state === 'delayed' ? 'Close' : primary.value !== 'Close' && props.state !== 'confirming' ? 'Maybe later' : '')
const templateName = computed(() => [props.template.name, props.template.nameAccent].filter(Boolean).join(' '))
const icon = computed(() => {
  if (props.state === 'credits') return 'i-lucide-coins'
  if (['once', 'consumed', 'reserved', 'saved', 'legacy'].includes(props.state)) return 'i-lucide-check'
  return props.state === 'delayed' ? 'i-lucide-clock' : 'i-lucide-info'
})
</script>

<template>
  <UModal
    :open="open" :title="content[0]" :description="content[1]" scrollable
    :ui="{ overlay: 'bg-(--overlay)', content: 'max-w-[420px] rounded-2xl bg-(--surface) text-(--paper) ring-(--line)' }"
    @update:open="value => { if (!value) emit('close') }">
    <template #content>
      <section class="payment-result">
        <button type="button" class="dismiss" aria-label="Close payment result" @click="emit('close')">
          <UIcon name="i-lucide-x" aria-hidden="true" />
        </button>
        <div class="icon-area" aria-hidden="true">
          <span v-if="state === 'confirming'" class="spinner" />
          <span v-else class="result-icon" :class="{ success: state === 'once' }"><UIcon :name="icon" /></span>
        </div>
        <div class="copy" aria-live="polite" aria-atomic="true">
          <h2>{{ content[0] }}</h2>
          <p>{{ content[1] }}</p>
        </div>
        <div class="summary-area">
          <div v-if="order?.generation && ['once', 'reserved', 'consumed', 'saved'].includes(state)" class="summary">
            <img :src="template.previewPosterUrl" :srcset="template.previewPosterSrcset" sizes="50px" alt="" width="50" height="60">
            <div><strong>{{ templateName }}</strong>
              <p>{{ order.generation.quantity }} video {{ order.generation.quantity === 1 ? 'generation' : 'generations' }}<template v-if="order.generation.durationSeconds"> · {{ order.generation.durationSeconds }} seconds</template></p>
              <p>Payment status: Paid</p>
            </div>
          </div>
          <div v-else-if="state === 'credits' && order?.credits" class="summary credit-summary">
            <span>Credits purchased <strong>+{{ order.credits.purchased }} Credits</strong></span>
            <span>Available balance <strong>{{ order.credits.available }} Credits</strong></span>
          </div>
        </div>
        <p v-if="message" role="status" class="action-message">{{ message }}</p>
        <button type="button" class="primary" :disabled="state === 'confirming' || busy" @click="emit('primary')">{{ primary }}</button>
        <div class="secondary-area">
          <button v-if="secondary" type="button" @click="emit('close')">{{ secondary }}</button>
        </div>
        <small><UIcon name="i-lucide-lock-keyhole" aria-hidden="true" /> Secure payment powered by Stripe</small>
      </section>
    </template>
  </UModal>
</template>

<style scoped>
.payment-result { position: relative; display: grid; gap: 10px; padding: 30px clamp(18px, 5vw, 30px) 20px; font-family: var(--sans); text-align: center; }
.dismiss { position: absolute; top: 4px; right: 4px; display: grid; width: 44px; height: 44px; place-items: center; color: var(--muted); }
.icon-area, .result-icon { display: grid; place-items: center; }
.icon-area { height: 58px; color: var(--brand-accent); }
.spinner, .result-icon { width: 52px; height: 52px; border-radius: 50%; }
.spinner { border: 3px solid var(--line); border-top-color: var(--brand-accent); animation: payment-spin .85s linear infinite; }
.result-icon { background: var(--surface-raised); font-size: 28px; }
.result-icon.success { background: var(--ui-success); color: var(--screen); }
.copy { min-height: 76px; align-content: center; }
.copy h2 { font: 550 1.5rem/1.16 var(--sans); text-wrap: balance; }
.copy p, .action-message { margin: 6px 0 0; color: var(--subtle); font-size: .9rem; line-height: 1.45; }
.summary-area { min-height: 84px; display: grid; align-content: center; }
.summary { display: flex; gap: 12px; align-items: center; padding: 10px 14px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface-raised); text-align: left; overflow-wrap: anywhere; }
.summary img { flex: none; border-radius: 6px; object-fit: cover; height: 60px; }
.summary strong { display: block; font-size: .94rem; color: var(--paper); }
.summary p, .credit-summary { color: var(--subtle); font-size: .8rem; }
.credit-summary { display: grid; gap: 8px; min-height: 80px; }
.credit-summary span { display: flex; align-items: baseline; flex-wrap: wrap; justify-content: space-between; gap: 4px; }
.primary { min-height: 46px; width: 100%; border-radius: 10px; background: var(--brand-accent); color: var(--on-primary); font-weight: 650; }
.primary:disabled { opacity: .65; }
.secondary-area { min-height: 38px; color: var(--subtle); font-size: .88rem; }
.secondary-area button { min-height: 38px; padding-inline: 14px; }
.payment-result small { display: flex; align-items: center; justify-content: center; gap: 6px; color: var(--muted); font-size: .75rem; }
@keyframes payment-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
</style>
