<script setup lang="ts">
import { formatProductPrice } from '~~/shared/billing-catalog'
import {
  formatSinglePrice,
  type GeneratorActionIntent,
  type OnceActionState,
  type GeneratorLifecycleState,
  type GeneratorUserContext,
  type SingleGenerationPriceConfig,
} from './types'

const props = withDefaults(defineProps<{
  onceState?: OnceActionState
  availableCount?: number
  onceDisabled?: boolean
  openingOnce?: boolean
  creditsDisabled?: boolean
  creditsCost: number
  creditsAvailable?: boolean
  singlePrice: SingleGenerationPriceConfig | null
  user?: GeneratorUserContext
  hasReadyImage: boolean
  guestImageSelected?: boolean
  state: GeneratorLifecycleState
  closed?: boolean
  busy?: boolean
}>(), {
  user: undefined,
  onceState: 'purchase',
  availableCount: 0,
  creditsAvailable: true,
  busy: false,
})

const emit = defineEmits<{
  'generate-with-credits': []
  'generate-once': []
  'manage-once': []
  'buy-credits': []
  'sign-in': [intent: GeneratorActionIntent]
}>()

const formattedPrice = computed(() => props.singlePrice ? formatSinglePrice(props.singlePrice) : '')
const singleAvailable = computed(() => !!props.singlePrice && props.singlePrice.available !== false)

const userCredits = computed(() =>
  props.user?.isAuthenticated ? props.user.availableCredits : null,
)

const hasSufficientCredits = computed(() =>
  props.user?.isAuthenticated
  && userCredits.value !== null
  && userCredits.value >= props.creditsCost
  && props.state !== 'insufficient_credits',
)

const secondaryTitle = computed(() =>
  (props.availableCount > 0 || props.closed || !props.user || userCredits.value === null || hasSufficientCredits.value) ? 'Generate with credits' : 'Buy credits',
)

const secondaryBalanceText = computed(() => {
  if (!props.user) return 'Per video'
  if (!props.user.isAuthenticated) {
    return 'Sign in to view balance'
  }
  if (userCredits.value === null) return 'Balance unavailable'
  return `Balance: ${userCredits.value} ${userCredits.value === 1 ? 'Credit' : 'Credits'}`
})

const signInForImage = computed(() => props.user?.isAuthenticated === false && props.guestImageSelected)
const inputLocked = computed(() => props.busy || !props.user || (!signInForImage.value && (props.closed || !props.hasReadyImage)))

const quantity = computed(() => `${props.availableCount} ${props.availableCount === 1 ? 'generation' : 'generations'}`)
const onceText = computed(() => {
  switch (props.onceState) {
    case 'checking': return ['Checking access...', 'Checking your paid generations']
    case 'error': return ['Check availability', 'Retry entitlement lookup']
    case 'resume': return ['Resume checkout', 'Complete your payment']
    case 'confirming': return ['Payment confirming...', 'Awaiting confirmation']
    case 'fulfilling': return ['Payment confirming...', 'Preparing your generation']
    case 'available': return ['Generate now', `Already paid · ${quantity.value}`]
    case 'starting': return ['Starting generation...', 'Using your paid generation']
    case 'generating': return ['Generating...', 'Your video is on its way']
    case 'recovering': return ['Check generation', 'Recover your existing task']
    case 'unavailable': return ['Generation unavailable', 'Your purchase is saved']
    default: return ['Generate once', singleAvailable.value ? formattedPrice.value : 'Unavailable']
  }
})
const needsImage = computed(() => props.onceState === 'purchase' || props.onceState === 'available')
const onceLocked = computed(() => props.onceDisabled || props.busy || !props.user
  || ['checking', 'starting', 'confirming', 'fulfilling', 'unavailable'].includes(props.onceState)
  || (needsImage.value && inputLocked.value) || (props.onceState === 'purchase' && !singleAvailable.value))

function handleSinglePurchase() {
  if (!props.user || onceLocked.value) return
  if (props.onceState !== 'purchase') {
    emit('manage-once')
    return
  }
  if (!props.user.isAuthenticated) {
    emit('sign-in', 'single_purchase')
    return
  }
  emit('generate-once')
}

function handleCreditsAction() {
  if (!props.user || inputLocked.value || props.creditsDisabled || !props.creditsAvailable || (props.availableCount > 0 && !hasSufficientCredits.value)) return
  if (!props.user.isAuthenticated) {
    emit('sign-in', 'buy_credits')
    return
  }
  if (!hasSufficientCredits.value) {
    emit('buy-credits')
    return
  }
  emit('generate-with-credits')
}
</script>

<template>
  <section class="actions-section" :class="{ 'quotes-only': closed || !user }" aria-label="Generation actions">
    <div class="step-row">
      <span class="step-title">
        <span class="step-badge">02</span>
        <span>GENERATE</span>
      </span>
    </div>

    <p v-if="availableCount > 0" class="paid-notice" role="status">
      <UIcon name="i-lucide-circle-check" class="paid-icon" aria-hidden="true" />
      You have {{ availableCount }} paid {{ availableCount === 1 ? 'generation' : 'generations' }} available.
    </p>

    <!-- Inline State Notice (when Sign In Required or Insufficient Credits preview state is active) -->
    <div v-if="state === 'sign_in_required'" class="state-notice" role="status">
      <p>Sign in to continue. Your uploaded image will stay preserved on this page.</p>
      <button type="button" class="notice-cta" @click="emit('sign-in', 'single_purchase')">
        Sign in →
      </button>
    </div>

    <div v-else-if="state === 'insufficient_credits'" class="state-notice" role="status">
      <p>
        Not enough credits ({{ userCredits ?? 0 }}/{{ creditsCost }}). Generate once directly or buy credits.
      </p>
    </div>

    <!-- Fixed Commercial Priority:
         Left / Top = Primary (#F86A24) "Generate once"
         Right / Bottom = Secondary (Dark) "Generate with credits" / "Buy credits" -->
    <div class="dual-buttons">
      <!-- Primary Button: Always Generate once (#F86A24) -->
      <button
        type="button"
        class="action-btn action-btn--primary"
        :aria-busy="openingOnce || onceState === 'starting' || undefined"
        :class="{ 'opening-checkout': openingOnce, 'paid-button': onceState === 'available' }"
        :disabled="onceLocked"
        @click="handleSinglePurchase"
      >
        <span class="btn-top-line">
          <span class="btn-label">{{ onceText[0] }}</span>
        </span>
        <span v-if="onceState === 'purchase' && singleAvailable && singlePrice?.discountPercent && singlePrice.regularAmountMinor" class="btn-helper sale-quote">
          <span>Christmas Sale · {{ singlePrice.discountPercent }}% OFF</span>
          <span class="sale-amounts">
            <del>{{ formatProductPrice({ amount: singlePrice.regularAmountMinor, currency: singlePrice.currency }) }}</del>
            <strong>{{ formattedPrice }}</strong>
          </span>
        </span>
        <span v-else class="btn-helper">{{ onceText[1] }}</span>
        <span v-if="openingOnce" aria-hidden="true" class="absolute inset-0 m-auto size-5 rounded-full border-2 border-current border-r-transparent motion-safe:animate-spin" />
      </button>

      <!-- Secondary Button: Generate with credits (or Buy credits when insufficient) -->
      <button
        type="button"
        class="action-btn action-btn--secondary"
        :disabled="inputLocked || creditsDisabled || !creditsAvailable || (availableCount > 0 && !hasSufficientCredits)"
        @click="handleCreditsAction"
      >
        <span class="btn-top-line">
          <span class="btn-label">{{ secondaryTitle }}</span>
          <span class="btn-amount">{{ creditsAvailable ? `${creditsCost} Credits` : 'Unavailable' }}</span>
        </span>
        <span class="btn-helper">{{ secondaryBalanceText }}</span>
      </button>
    </div>

    <slot name="payment-actions" />
    <p v-if="onceState === 'purchase' || onceState === 'available'" class="supporting-copy" :class="{ 'is-prompt': !hasReadyImage }">
      <template v-if="onceState === 'available'">
        {{ hasReadyImage ? 'Use your paid generation at no additional cost.' : 'Upload a photo to use your paid generation.' }}
      </template>
      <template v-else-if="closed || !user">
        Generation is currently available to authorized testers.
      </template>
      <template v-else-if="!hasReadyImage">
        Upload a valid image in Step 01 to enable video generation.
      </template>
      <template v-else>
        One video. No subscription required.
      </template>
    </p>
  </section>
</template>

<style scoped>
.actions-section {
  container-type: inline-size;
  display: grid;
  gap: 10px;
  padding-top: 4px;
  min-width: 0;
}

.step-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.step-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--paper, #f5f3ed);
  font: 600 11px/1.2 var(--sans, 'Exhibit Sans', sans-serif);
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.step-badge {
  display: inline-grid;
  place-items: center;
  min-width: 22px;
  height: 18px;
  padding-inline: 5px;
  border-radius: 999px;
  border: 1px solid rgb(248 106 36 / 48%);
  color: #ffb693;
  font: 600 10px/1 var(--sans, 'Exhibit Sans', sans-serif);
  letter-spacing: 0.04em;
  font-variant-numeric: tabular-nums;
}

.state-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 12px;
  border-radius: 9px;
  border: 1px solid rgb(248 106 36 / 32%);
  background: rgb(248 106 36 / 8%);
}

.state-notice p {
  margin: 0;
  color: var(--paper, #f5f3ed);
  font: 450 12px/1.4 var(--sans, 'Exhibit Sans', sans-serif);
}

.notice-cta {
  flex: none;
  padding: 4px 10px;
  border-radius: 6px;
  background: var(--brand-accent, #f86a24);
  color: #101110;
  font: 650 11.5px/1.2 var(--sans, 'Exhibit Sans', sans-serif);
  white-space: nowrap;
}

/* Equal-Height Crisp Dual Buttons */
.dual-buttons {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.action-btn {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  min-height: 60px;
  padding: 10px 14px;
  border-radius: 10px;
  text-align: left;
  font-family: var(--sans, 'Exhibit Sans', sans-serif);
  transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease, transform 100ms ease;
}

.btn-top-line {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
}

.btn-label {
  font-size: 14px;
  font-weight: 650;
  line-height: 1.2;
  letter-spacing: -0.01em;
  white-space: nowrap;
}

.btn-amount {
  font-size: 13.5px;
  font-weight: 650;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.btn-helper {
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.25;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* Primary Button: Always Brand Orange #F86A24 (Highest Visual Priority) */
.action-btn--primary {
  position: relative;
  border: 1px solid var(--brand-accent, #f86a24);
  background: var(--brand-accent, #f86a24);
  color: #101110;
}

.action-btn--primary .btn-helper {
  color: rgb(16 17 16 / 76%);
}

.action-btn--primary:hover:not(:disabled) {
  background: #ff7a36;
  border-color: #ff7a36;
}

.action-btn--primary:active:not(:disabled) {
  transform: scale(0.99);
}

/* Disabled Primary still retains muted warm orange priority cue while clearly non-interactive */
.action-btn--primary:disabled {
  border-color: rgb(248 106 36 / 38%);
  background: rgb(248 106 36 / 36%);
  color: rgb(16 17 16 / 82%);
  cursor: not-allowed;
  transform: none;
}

.action-btn--primary:disabled .btn-helper {
  color: rgb(16 17 16 / 68%);
}

.action-btn--primary[aria-busy="true"] {
  background: var(--brand-accent, #f86a24);
  color: #101110;
  cursor: progress;
}

.action-btn--primary.opening-checkout :is(.btn-top-line, .btn-helper) {
  opacity: 0;
}

.sale-quote, .sale-amounts { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 8px; }
.sale-quote del { color: var(--screen); opacity: .78; }
.sale-amounts strong { color: var(--brand-accent); background: var(--screen); padding: 2px 6px; border-radius: 4px; }
.paid-notice { display: flex; align-items: center; gap: 7px; color: var(--subtle); font-size: 13px; }
.paid-icon { color: var(--ui-success); flex: none; }
.action-btn--primary.paid-button:disabled { background: color-mix(in srgb, var(--brand-accent) 86%, var(--surface)); color: var(--screen); }
.action-btn--primary.paid-button:disabled .btn-helper { color: var(--screen); }
.btn-helper { white-space: normal; }

/* Secondary Button: Dark Background, Light Text, Fine Border */
.action-btn--secondary {
  border: 1px solid var(--line, #393a35);
  background: var(--surface, #191a18);
  color: var(--paper, #f5f3ed);
}

.action-btn--secondary .btn-amount {
  color: var(--subtle, #c5c3bb);
  font-weight: 600;
}

.action-btn--secondary .btn-helper {
  color: var(--muted, #a4a59b);
}

.action-btn--secondary:hover:not(:disabled) {
  background: var(--surface-raised, #232421);
  border-color: #54564e;
}

.action-btn--secondary:active:not(:disabled) {
  transform: scale(0.99);
}

.action-btn--secondary:disabled {
  border-color: rgb(57 58 53 / 75%);
  background: #151614;
  color: rgb(245 243 237 / 42%);
  cursor: not-allowed;
  transform: none;
}

.action-btn--secondary:disabled .btn-amount,
.action-btn--secondary:disabled .btn-helper {
  color: rgb(164 165 155 / 45%);
}

.quotes-only .action-btn:disabled,
.quotes-only .action-btn:disabled .btn-amount {
  color: var(--paper);
}

.quotes-only .action-btn:disabled .btn-helper {
  color: var(--subtle);
}

.quotes-only .action-btn--primary:disabled {
  background: var(--brand-accent, #f86a24);
  border-color: var(--brand-accent, #f86a24);
  color: #101110;
}
.quotes-only .action-btn--primary:disabled :is(.btn-amount, .btn-helper) { color: #101110; }

.action-btn:focus-visible {
  outline: 2px solid var(--ember, #ff7653);
  outline-offset: 2px;
}

.supporting-copy {
  margin: 0;
  color: var(--muted, #a4a59b);
  font: 450 12px/1.35 var(--sans, 'Exhibit Sans', sans-serif);
  text-align: center;
}

.supporting-copy.is-prompt {
  color: var(--subtle, #c5c3bb);
}

/* Stack vertically (Primary on top, Secondary below) whenever container < 490px */
@container (max-width: 490px) {
  .dual-buttons {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 560px) {
  .dual-buttons {
    grid-template-columns: 1fr;
  }
}

@media (prefers-reduced-motion: reduce) {
  .action-btn {
    transition: none;
  }
}
</style>
