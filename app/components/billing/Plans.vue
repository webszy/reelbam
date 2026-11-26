<script setup lang="ts">
import { CHECKOUT_CREDIT_PACK_CONTRACTS } from '~~/shared/billing-catalog'

const config = useRuntimeConfig()
const purchasesUnavailable = !config.public.clerkConfigured || !config.public.creemPaymentEnabled
const money = (amount: number, currency: string) => new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount / 100)

function describePack(priceCode: string) {
  const details = `${priceCode}-name ${priceCode}-price ${priceCode}-validity`
  return purchasesUnavailable ? `${details} pricing-availability` : details
}
</script>

<template>
  <section class="credit-packs" aria-labelledby="credit-packs-title">
    <div class="packs-heading">
      <h2 id="credit-packs-title">Credit packs</h2>
      <span class="packs-rule" aria-hidden="true" />
      <p v-if="purchasesUnavailable" id="pricing-availability">Purchases unavailable</p>
    </div>

    <div class="pack-grid">
      <article
        v-for="(plan, priceCode) in CHECKOUT_CREDIT_PACK_CONTRACTS"
        :key="priceCode"
        class="credit-pack"
        :aria-labelledby="`${priceCode}-name`"
      >
        <div class="pack-rim" aria-hidden="true" />
        <div class="pack-art" aria-hidden="true">
          <div class="contact-strip"><span /><span /></div>
        </div>

        <h3 :id="`${priceCode}-name`" class="pack-name">
          <span class="pack-quantity">{{ plan.entitlement.quantity }}</span> Credits
        </h3>
        <p :id="`${priceCode}-price`" class="pack-price">
          <strong>{{ money(plan.amount, plan.currency) }}</strong>
          <span>One-time purchase</span>
        </p>
        <p :id="`${priceCode}-validity`" class="pack-validity">
          <UIcon name="i-lucide-clock-3" aria-hidden="true" />
          Valid for {{ plan.entitlement.duration_days }} days
        </p>
        <div class="pack-action">
          <BillingCheckoutButton
            :price-code="priceCode"
            :described-by="describePack(priceCode)"
          />
        </div>
      </article>
    </div>
  </section>
</template>

<style scoped>
.packs-heading { display: flex; align-items: center; gap: 15px; margin-bottom: 13px; }
.packs-heading h2 { flex: none; margin: 0; color: #d8d5d4; font: 550 11px/1.4 var(--pricing-sans); letter-spacing: .16em; text-transform: uppercase; }
.packs-rule { flex: 1; height: 1px; background: #ffffff24; }
.packs-heading p { color: #aca8ac; font-size: 12px; line-height: 1.4; }
.pack-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: clamp(12px, 1.45vw, 21px); }
.credit-pack {
  --accent: #ffae81;
  --spectrum: #fc7048;
  --highlight: #fff0c9;
  --field: #201613;
  --still: url('/exhibition/coastal-haze-still.webp');
  --frame-position: 53%;
  --phase: 306deg;
  --lap: 12s;
  --pack-radius: 14px;
  position: relative;
  isolation: isolate;
  display: grid;
  grid-template-columns: 1fr auto;
  align-content: start;
  min-width: 0;
  padding: clamp(18px, 2vw, 28px);
  border-radius: var(--pack-radius);
  background: radial-gradient(ellipse at 92% -8%, color-mix(in srgb, var(--spectrum) 16%, transparent), transparent 65%),
    linear-gradient(150deg, var(--field), #141416 76%);
  box-shadow: 0 10px 25px #0002;
}
.credit-pack:nth-child(3n + 2) {
  --accent: #cfafff;
  --spectrum: #aa72f1;
  --highlight: #f5daff;
  --field: #1c1723;
  --still: url('/exhibition/night-walk-still.webp');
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
  top: 19px;
  right: -24px;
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
.pack-name {
  grid-column: 1 / -1;
  display: flex;
  align-items: baseline;
  gap: 9px;
  margin: 0 0 17px;
  padding: 0 0 20px;
  border-bottom: 1px solid color-mix(in srgb, var(--accent) 16%, transparent);
  color: var(--accent);
  font: 500 16px/1.3 var(--pricing-sans);
}
.pack-quantity { color: var(--pricing-paper); font: 420 clamp(45px, 4.1vw, 62px)/1 var(--pricing-sans); letter-spacing: -.075em; }
.pack-price { display: grid; gap: 3px; }
.pack-price strong { color: var(--pricing-paper); font: 530 clamp(26px, 2.35vw, 34px)/1.1 var(--pricing-sans); letter-spacing: -.05em; font-variant-numeric: tabular-nums; }
.pack-price span, .pack-validity { color: #c1bcbf; font-size: 12px; line-height: 1.45; }
.pack-validity { display: flex; align-items: center; align-self: end; gap: 5px; }
.pack-validity > span { flex: none; width: 13px; height: 13px; color: var(--accent); }
.pack-action { grid-column: 1 / -1; min-width: 0; margin-top: 20px; }
.pack-action :deep(button) {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  min-height: 44px;
  padding: 0 15px;
  border: 1px solid transparent;
  border-radius: 6px;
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

@media (min-width: 761px) and (max-width: 920px) {
  .credit-pack { padding: 17px; }
  .contact-strip { right: -38px; width: 106px; height: 47px; }
  .pack-price { grid-column: 1 / -1; display: flex; justify-content: space-between; align-items: baseline; }
  .pack-validity { grid-column: 1 / -1; margin-top: 6px; }
}
@media (max-width: 760px) {
  .pack-grid { grid-template-columns: 1fr; gap: 12px; }
  .credit-pack { grid-template-columns: minmax(0, 1fr) minmax(122px, .65fr); gap: 13px 12px; padding: 17px 20px; }
  .pack-name { grid-area: 1 / 1; align-self: center; margin: 0; padding: 0; border: 0; }
  .pack-quantity { font-size: 41px; }
  .pack-price { grid-area: 1 / 2; justify-items: end; }
  .pack-price strong { font-size: 25px; }
  .pack-validity { grid-area: 2 / 1; align-self: center; }
  .pack-action { grid-area: 2 / 2; margin: 0; }
  .pack-action :deep(button) { padding-inline: 11px; }
  .contact-strip { top: 12px; right: auto; left: 47%; width: clamp(48px, 15vw, 105px); height: 42px; translate: -50% 0; }
  .contact-strip span { flex-basis: 55px; }
}
@media (max-width: 370px) {
  .credit-pack { padding-inline: 14px; gap: 12px 8px; }
  .pack-name { gap: 5px; font-size: 14px; }
  .contact-strip { display: none; }
  .packs-heading { gap: 9px; }
}
@media (forced-colors: active) {
  .credit-pack, .pack-action :deep(button) { border: 1px solid ButtonText; }
  .pack-rim, .pack-art { display: none; }
}
</style>
