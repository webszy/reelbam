<script setup lang="ts">
import { formatProductPrice, listCreditPacks } from '~~/shared/billing-catalog'

const config = useRuntimeConfig()
const checkoutEnabled = config.public.clerkConfigured && config.public.stripePaymentEnabled
const { data: availability } = await useFetch('/api/billing/credit-packs', { immediate: checkoutEnabled })
const purchasable = computed(() => new Set(checkoutEnabled ? availability.value?.purchasable : []))
const purchasesUnavailable = computed(() => purchasable.value.size === 0)

/** Per-credit price from the live contract, shown to three decimals. */
function unitPrice(amount: number, quantity: number, currency: string) {
  const exact = amount / 100 / quantity
  const shown = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  }).format(exact)
  const rounded = Math.abs(Math.round(exact * 1000) - exact * 1000) > 1e-9
  return rounded ? `≈ ${shown}` : shown
}

const packs = listCreditPacks().map((pack, index) => {
  return {
    ...pack,
    index: String(index + 1).padStart(2, '0'),
    price: formatProductPrice(pack),
    regularPrice: formatProductPrice({ amount: pack.regularAmount, currency: pack.currency }),
    unitPrice: unitPrice(pack.amount, pack.credits, pack.currency),
    benefits: [
      'Credits added to your ReelBam account',
      'Credits restored for technical failures',
      `Valid for ${pack.validityDays} days`,
      'No automatic renewal',
    ],
  }
})

function describePack(pack: typeof packs[number]) {
  const details = `${pack.priceCode}-name ${pack.priceCode}-price pricing-beta-access`
  if (purchasesUnavailable.value) return `${details} pricing-availability`
  return purchasable.value.has(pack.productKey) ? details : `${details} ${pack.priceCode}-unavailable`
}
</script>

<template>
  <section class="credit-packs" aria-labelledby="credit-packs-title">
    <div class="packs-heading">
      <h2 id="credit-packs-title">Credit packs</h2>
      <span class="packs-rule" aria-hidden="true" />
      <p v-if="purchasesUnavailable" id="pricing-availability" class="packs-status">Purchases unavailable</p>
    </div>
    <p id="pricing-beta-access" class="packs-lede">Video generation is currently limited to approved testers. Credits expire {{ packs[0]?.validityDays }} days after payment, including during the beta. <NuxtLink class="underline" to="/refund-policy">Payment &amp; Refund Policy</NuxtLink></p>

    <div class="pack-grid">
      <article
        v-for="pack in packs"
        :key="pack.priceCode"
        class="credit-pack"
        :aria-labelledby="`${pack.priceCode}-name`"
      >
        <div class="pack-rim" aria-hidden="true" />
        <div class="pack-art" aria-hidden="true">
          <div class="contact-strip"><span /><span /></div>
        </div>

        <header class="pack-head">
          <h3 :id="`${pack.priceCode}-name`" class="pack-title">
            <span class="pack-index" aria-hidden="true">{{ pack.index }}</span>
            {{ pack.name }}
            <span class="sr-only">, {{ pack.credits }} credits</span>
          </h3>
          <p class="pack-tagline">{{ pack.tagline }}</p>
        </header>

        <p class="pack-amount">
          <span class="pack-quantity">{{ pack.credits }}</span>
          <span class="pack-unit">credits</span>
        </p>

        <div :id="`${pack.priceCode}-price`" class="pack-pricing">
          <p class="pack-price" :class="{ 'on-sale': pack.onSale }">
            <span v-if="pack.onSale">Christmas Sale · {{ pack.discountPercent }}% OFF</span>
            <del v-if="pack.onSale">{{ pack.regularPrice }}</del>
            <strong>{{ pack.price }}</strong>
            <span>One-time purchase</span>
          </p>
          <p class="pack-per-credit">
            <strong>{{ pack.unitPrice }}</strong>
            <span>per credit</span>
          </p>
        </div>

        <div class="pack-action">
          <BillingCheckoutButton
            :product-key="pack.productKey"
            :available="purchasable.has(pack.productKey)"
            :described-by="describePack(pack)"
          />
          <p v-if="!purchasesUnavailable && !purchasable.has(pack.productKey)" :id="`${pack.priceCode}-unavailable`" class="packs-status">Purchases unavailable</p>
        </div>

        <div class="pack-benefits">
          <p class="benefits-label">Every pack includes</p>
          <ul>
            <li v-for="benefit in pack.benefits" :key="benefit">
              <span class="benefit-check" aria-hidden="true">
                <UIcon name="i-lucide-check" />
              </span>
              {{ benefit }}
            </li>
          </ul>
        </div>
      </article>
    </div>
  </section>
</template>

<style scoped>
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.packs-heading { display: flex; align-items: center; gap: 15px; margin-bottom: 16px; }
.packs-heading h2 { flex: none; margin: 0; color: #d8d5d4; font: 550 11px/1.4 var(--pricing-sans); letter-spacing: .16em; text-transform: uppercase; }
.packs-rule { flex: 1; height: 1px; background: #ffffff24; }
.packs-heading p { flex: none; color: #aca8ac; font-size: 12px; line-height: 1.4; }
.packs-lede { margin: 0 0 16px; color: #d8d5d4; font: 400 14px/1.5 var(--pricing-sans); }

.pack-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-template-rows: repeat(5, auto);
  gap: 0 clamp(12px, 1.45vw, 21px);
}
.credit-pack {
  --accent: #ffae81;
  --spectrum: #fc7048;
  --highlight: #fff0c9;
  --field: #201613;
  --still: url('/exhibition/coastal-haze-still.webp');
  --frame-position: 53%;
  --phase: 306deg;
  --lap: 12s;
  --pack-radius: 16px;
  --pack-pad: clamp(20px, 2.1vw, 30px);
  position: relative;
  isolation: isolate;
  display: grid;
  grid-row: span 5;
  grid-template-rows: subgrid;
  row-gap: 0;
  min-width: 0;
  padding: var(--pack-pad);
  border-radius: var(--pack-radius);
  background: radial-gradient(ellipse at 92% -8%, color-mix(in srgb, var(--spectrum) 16%, transparent), transparent 65%),
    linear-gradient(170deg, var(--field), #131315 58%, #111113);
  box-shadow: 0 10px 25px #0002;
}
.credit-pack:nth-child(3n + 2) {
  --accent: #cfafff;
  --spectrum: #aa72f1;
  --highlight: #f5daff;
  --field: #1c1723;
  --still: url('/exhibition/desk-ritual-still.webp');
  --frame-position: 48%;
  --phase: 40deg;
  --lap: 14s;
}
.credit-pack:nth-child(3n) {
  --accent: #9ddcfb;
  --spectrum: #68b8e7;
  --highlight: #d4fbff;
  --field: #131c22;
  --still: url('/exhibition/product-orbit-still.webp');
  --frame-position: 54%;
  --phase: 198deg;
  --lap: 13s;
}
.pack-rim, .pack-art { position: absolute; z-index: -1; inset: 0; overflow: hidden; border-radius: inherit; pointer-events: none; }
.pack-rim {
  container-type: size;
  padding: 1px;
  background: color-mix(in srgb, var(--accent) 32%, #27252b);
  mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  mask-composite: exclude;
}
.pack-rim::before {
  content: '';
  position: absolute;
  left: 50%;
  top: 50%;
  width: 145cqmax;
  aspect-ratio: 1;
  translate: -50% -50%;
  background: conic-gradient(from var(--phase),
    transparent 2%, var(--spectrum) 13%, var(--highlight) 19%, var(--accent) 22%, transparent 33% 52%,
    var(--spectrum) 69%, var(--accent) 74%, transparent 88%);
}
.pack-art { inset: 1px; border-radius: calc(var(--pack-radius) - 1px); }
.pack-art::before {
  content: '';
  position: absolute;
  inset: 0;
  opacity: .35;
  background: radial-gradient(ellipse at 91% 17%, color-mix(in srgb, var(--accent) 22%, transparent), transparent 55%);
}
.contact-strip {
  position: absolute;
  top: 22px;
  right: -26px;
  display: flex;
  gap: 3px;
  width: 134px;
  height: 57px;
  padding: 7px 0;
  overflow: hidden;
  transform: rotate(-10deg);
  background: color-mix(in srgb, var(--accent) 40%, #1c151b);
  box-shadow: 0 4px 12px #0005;
  opacity: .86;
}
.contact-strip::before, .contact-strip::after {
  content: '';
  position: absolute;
  inset-inline: 0;
  height: 3px;
  background: repeating-linear-gradient(90deg, transparent 0 4px, #100f12 4px 9px, transparent 9px 12px);
}
.contact-strip::before { top: 2px; }
.contact-strip::after { bottom: 2px; }
.contact-strip span {
  flex: 0 0 72px;
  background: linear-gradient(125deg, transparent, color-mix(in srgb, var(--spectrum) 28%, transparent)),
    var(--still) center var(--frame-position) / cover;
}
.contact-strip span + span { background-position: center, center calc(var(--frame-position) + 6%); }

/* Row 1 — identity */
.pack-head { max-width: calc(100% - 96px); padding-bottom: clamp(22px, 2.2vw, 30px); }
.pack-title {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0;
  color: var(--accent);
  font: 600 12px/1.3 var(--pricing-sans);
  letter-spacing: .2em;
  text-transform: uppercase;
}
.pack-index {
  display: inline-grid;
  place-items: center;
  min-width: 26px;
  height: 20px;
  padding-inline: 5px;
  border: 1px solid color-mix(in srgb, var(--accent) 38%, transparent);
  border-radius: 999px;
  color: color-mix(in srgb, var(--accent) 80%, #fff);
  font: 500 10px/1 var(--pricing-sans);
  letter-spacing: .04em;
  font-variant-numeric: tabular-nums;
}
.pack-tagline {
  margin-top: 10px;
  color: #e4dfdc;
  font: italic 400 clamp(19px, 1.6vw, 23px)/1.2 var(--pricing-serif);
  letter-spacing: -.01em;
  text-wrap: balance;
}

/* Row 2 — credits */
.pack-amount { display: flex; align-items: baseline; gap: 10px; margin: 0; }
.pack-quantity {
  color: var(--pricing-paper);
  font: 420 clamp(56px, 5.4vw, 80px)/.9 var(--pricing-sans);
  letter-spacing: -.07em;
  font-variant-numeric: tabular-nums;
  /* Extend the gradient over the last digit while keeping the unit in place. */
  padding-inline-end: .07em;
  margin-inline-end: -.07em;
  background: linear-gradient(180deg, #fff 30%, color-mix(in srgb, var(--accent) 55%, #fff));
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
}
.pack-unit { color: var(--accent); font: 500 15px/1.2 var(--pricing-sans); letter-spacing: .01em; }

/* Row 3 — price */
.pack-pricing {
  display: flex;
  justify-content: space-between;
  align-items: end;
  gap: 12px;
  margin-top: clamp(18px, 1.8vw, 24px);
  padding-top: clamp(16px, 1.6vw, 20px);
  border-top: 1px solid color-mix(in srgb, var(--accent) 16%, transparent);
}
.pack-price, .pack-per-credit { display: grid; gap: 3px; margin: 0; }
.pack-price strong { color: var(--pricing-paper); font: 530 clamp(26px, 2.3vw, 33px)/1.05 var(--pricing-sans); letter-spacing: -.045em; font-variant-numeric: tabular-nums; }
.pack-price.on-sale strong { color: var(--brand-accent); }
.pack-price del { color: var(--muted); font-size: 14px; }
.pack-per-credit { justify-items: end; text-align: right; }
.pack-per-credit strong { color: color-mix(in srgb, var(--accent) 70%, #fff); font: 550 14px/1.2 var(--pricing-sans); font-variant-numeric: tabular-nums; letter-spacing: -.01em; }
.pack-price span, .pack-per-credit span { color: #aaa5a8; font-size: 12px; line-height: 1.4; }

/* Row 4 — action */
.pack-action { min-width: 0; margin-top: clamp(18px, 1.8vw, 22px); }
.pack-action :deep(button) {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  min-height: 46px;
  padding: 0 16px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: var(--accent);
  color: #161317;
  font: 600 14px/1.3 var(--pricing-sans);
  white-space: nowrap;
}
.pack-action :deep([data-slot='trailingIcon']) { width: 16px; height: 16px; }
.pack-action :deep(button:enabled:hover) { background: var(--highlight); }
.pack-action :deep(button:focus-visible) { outline: 2px solid var(--highlight); outline-offset: 4px; }
.pack-action :deep(button:disabled) {
  border-color: color-mix(in srgb, var(--accent) 24%, transparent);
  background: color-mix(in srgb, var(--accent) 9%, #161519);
  color: color-mix(in srgb, var(--accent) 50%, #c3bbbd);
  opacity: 1;
}
.pack-action :deep(.error) { margin: 10px 0 0; font-size: 13px; line-height: 1.45; }

/* Row 5 — benefits */
.pack-benefits { margin-top: clamp(24px, 2.4vw, 30px); }
.benefits-label {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 14px;
  color: #8f8a8e;
  font: 550 10px/1.4 var(--pricing-sans);
  letter-spacing: .16em;
  text-transform: uppercase;
}
.benefits-label::after { content: ''; flex: 1; height: 1px; background: linear-gradient(90deg, #ffffff1c, transparent); }
.pack-benefits ul { display: grid; gap: 11px; margin: 0; padding: 0; list-style: none; }
.pack-benefits li {
  display: grid;
  grid-template-columns: 18px 1fr;
  align-items: start;
  gap: 11px;
  color: #d4d0ce;
  font-size: 13.5px;
  line-height: 1.4;
}
.benefit-check {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  margin-top: 0;
  border-radius: 50%;
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  color: var(--accent);
}
.benefit-check > span { width: 11px; height: 11px; }

.credit-pack:focus-within .pack-art::before { opacity: 1; }
@media (hover: hover) and (pointer: fine) {
  .credit-pack:hover .pack-art::before { opacity: 1; }
}
@media (prefers-reduced-motion: no-preference) {
  .pack-rim::before { animation: rim-lap var(--lap) linear infinite; animation-play-state: var(--pricing-motion, running); }
  .credit-pack, .contact-strip { transition: transform 320ms ease; }
  .pack-art::before { transition: opacity 320ms ease; }
  .pack-action :deep(button) { transition: background-color 180ms ease; }
}
@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {
  .credit-pack:hover { transform: translateY(-3px); }
  .credit-pack:hover .contact-strip { transform: translate(-3px, -1px) rotate(-7deg); }
}
@keyframes rim-lap { to { transform: rotate(1turn); } }

@media (min-width: 761px) and (max-width: 980px) {
  .credit-pack { --pack-pad: 18px; }
  .contact-strip { right: -44px; width: 106px; height: 47px; }
  .pack-head { max-width: calc(100% - 52px); }
  .pack-pricing { flex-direction: column; align-items: start; }
  .pack-per-credit { justify-items: start; text-align: left; grid-auto-flow: column; align-items: baseline; gap: 6px; }
  .pack-benefits li { font-size: 13px; }
}
@media (max-width: 760px) {
  .pack-grid { grid-template-columns: 1fr; grid-template-rows: none; gap: 14px; }
  .credit-pack { grid-row: auto; grid-template-rows: none; grid-template-columns: minmax(0, 1fr) auto; column-gap: 16px; --pack-pad: 20px; }
  .pack-head, .pack-action, .pack-benefits { grid-column: 1 / -1; }
  .pack-head { padding-bottom: 18px; max-width: calc(100% - 110px); }
  .pack-amount { grid-column: 1; align-self: end; }
  .pack-quantity { font-size: 54px; }
  .pack-pricing { grid-column: 2; flex-direction: column; align-items: end; gap: 6px; margin: 0; padding: 0; border: 0; align-self: end; }
  .pack-price { justify-items: end; text-align: right; }
  .pack-price strong { font-size: 26px; }
  .pack-action { margin-top: 18px; }
  .pack-benefits { margin-top: 22px; }
  .pack-benefits ul { gap: 9px; }
  .contact-strip { top: 14px; right: -30px; width: 118px; height: 50px; }
}
@media (max-width: 370px) {
  .credit-pack { --pack-pad: 16px; }
  .contact-strip { display: none; }
  .pack-head { max-width: 100%; }
  .packs-heading { gap: 9px; }
  .packs-lede { display: none; }
}
@media (forced-colors: active) {
  .credit-pack, .pack-action :deep(button) { border: 1px solid ButtonText; }
  .pack-rim, .pack-art { display: none; }
  .pack-quantity { -webkit-text-fill-color: currentColor; }
}
</style>
