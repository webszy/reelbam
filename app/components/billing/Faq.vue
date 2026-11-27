<script setup lang="ts">
import { CHECKOUT_CREDIT_PACK_CONTRACTS } from '~~/shared/billing-catalog'

const durationDays = Object.values(CHECKOUT_CREDIT_PACK_CONTRACTS)[0]?.entitlement.duration_days ?? 365

// Every answer mirrors enforced server rules: the frozen quote is the exact
// charge, grants expire `duration_days` after payment, the soonest-expiring
// credits are spent first, and technical failures return credits to the
// original grant (keeping its expiry).
const faqs = [
  {
    q: 'What are credits?',
    a: 'Credits are the single balance you use to create videos on ReelBam. Every pack unlocks the same templates and AI models — larger packs simply hold more credits.',
  },
  {
    q: 'How many credits does a video cost?',
    a: 'It depends on the template and the settings you choose. You always see the exact credit cost before you generate, and that is exactly what is deducted — never more.',
  },
  {
    q: 'Do credits expire?',
    a: `Yes. Credits are valid for ${durationDays} days from the date of purchase. Each pack keeps its own ${durationDays}-day window, and credits closest to expiring are used first.`,
  },
  {
    q: 'Is this a subscription?',
    a: 'No. Every pack is a one-time payment. Nothing renews automatically and there are no recurring charges — buy another pack only when you need more credits.',
  },
  {
    q: 'What happens if a generation fails?',
    a: 'If a generation fails because of a technical error, the credits it used are returned to your balance. Returned credits keep their original expiry date.',
  },
]
</script>

<template>
  <section class="pricing-faq" aria-labelledby="pricing-faq-title">
    <div class="faq-intro">
      <p class="faq-kicker">FAQ</p>
      <h2 id="pricing-faq-title">Good to know.</h2>
      <p class="faq-lede">How credits work, before you buy.</p>
    </div>

    <div class="faq-list">
      <details v-for="item in faqs" :key="item.q" class="faq-item" name="pricing-faq">
        <summary>
          <span>{{ item.q }}</span>
          <span class="faq-toggle" aria-hidden="true" />
        </summary>
        <div class="faq-answer">
          <p>{{ item.a }}</p>
        </div>
      </details>
    </div>
  </section>
</template>

<style scoped>
.pricing-faq {
  display: grid;
  grid-template-columns: minmax(0, 4fr) minmax(0, 7fr);
  gap: clamp(32px, 5vw, 80px);
  align-items: start;
  margin-top: clamp(72px, 9vw, 128px);
  padding-top: clamp(40px, 5vw, 64px);
  border-top: 1px solid #ffffff12;
}
.faq-kicker {
  display: flex;
  align-items: center;
  gap: 12px;
  color: #bdb8b9;
  font: 550 10px/1.4 var(--pricing-sans);
  letter-spacing: .18em;
}
.faq-kicker::before { content: ''; width: 27px; height: 2px; background: #cfafff; }
.faq-intro h2 {
  margin: 16px 0 12px;
  color: var(--pricing-paper);
  font: 400 clamp(34px, 3.2vw, 46px)/1 var(--pricing-serif);
  letter-spacing: -.04em;
}
.faq-lede { color: #a9a5a7; font-size: 14px; line-height: 1.5; }

.faq-list { border-top: 1px solid #ffffff17; }
.faq-item { border-bottom: 1px solid #ffffff17; }
.faq-item summary {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 20px;
  min-height: 64px;
  padding: 16px 4px;
  color: #e9e5e2;
  font: 500 clamp(15px, 1.25vw, 17px)/1.4 var(--pricing-sans);
  letter-spacing: -.01em;
  cursor: pointer;
  list-style: none;
}
.faq-item summary::-webkit-details-marker { display: none; }
.faq-item summary:hover, .faq-item[open] summary { color: #fff; }
.faq-item summary:focus-visible { outline: 2px solid #ffc5ac; outline-offset: 2px; border-radius: 4px; }
.faq-toggle {
  position: relative;
  flex: none;
  width: 28px;
  height: 28px;
  border: 1px solid #ffffff21;
  border-radius: 50%;
}
.faq-toggle::before, .faq-toggle::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  width: 10px;
  height: 1.5px;
  border-radius: 1px;
  background: currentColor;
  translate: -50% -50%;
}
.faq-toggle::after { rotate: 90deg; }
.faq-item[open] .faq-toggle { border-color: #ffc5ac66; color: #ffc5ac; }
.faq-item[open] .faq-toggle::after { rotate: 0deg; }
.faq-answer { padding: 0 52px 22px 4px; }
.faq-answer p { max-width: 62ch; color: #b4b0b2; font-size: 14.5px; line-height: 1.65; text-wrap: pretty; }

@media (prefers-reduced-motion: no-preference) {
  .faq-toggle, .faq-toggle::after { transition: rotate 240ms ease, border-color 240ms ease, color 240ms ease; }
  .faq-item summary { transition: color 180ms ease; }
  @supports (interpolate-size: allow-keywords) {
    .faq-item { interpolate-size: allow-keywords; }
    .faq-item::details-content {
      height: 0;
      overflow: clip;
      opacity: 0;
      transition: height 280ms ease, opacity 280ms ease, content-visibility 280ms allow-discrete;
    }
    .faq-item[open]::details-content { height: auto; opacity: 1; }
  }
}
@media (max-width: 980px) {
  .pricing-faq { grid-template-columns: 1fr; gap: 24px; }
}
@media (max-width: 560px) {
  .faq-answer { padding-right: 8px; }
}
</style>
