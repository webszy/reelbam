<script setup lang="ts">
import { CHECKOUT_CREDIT_PACK_CONTRACTS } from '~~/shared/billing-catalog'

const durationDays = Object.values(CHECKOUT_CREDIT_PACK_CONTRACTS)[0]?.entitlement.duration_days ?? 365

const promises = [
  {
    icon: 'i-lucide-ticket',
    title: 'Pay once. Create anytime.',
    body: 'One-time credit packs with no recurring charges.',
  },
  {
    icon: 'i-lucide-layers',
    title: 'One balance. All templates.',
    body: 'Use your credits across all published video templates.',
  },
  {
    icon: 'i-lucide-scan-eye',
    title: 'Transparent credit costs.',
    body: 'Know exactly how many credits you need before generating.',
  },
  {
    icon: 'i-lucide-calendar-check',
    title: `${durationDays} days of creative freedom.`,
    body: `Use your purchased credits within ${durationDays} days.`,
  },
]
</script>

<template>
  <section class="pack-promise" aria-labelledby="pack-promise-title">
    <div class="promise-intro">
      <p class="promise-kicker">Included with every pack</p>
      <h2 id="pack-promise-title">Every pack. <em>Full creative freedom.</em></h2>
    </div>

    <ol class="promise-grid">
      <li v-for="(item, index) in promises" :key="item.title" class="promise-item">
        <div class="promise-mark" aria-hidden="true">
          <span class="promise-icon"><UIcon :name="item.icon" /></span>
          <span class="promise-number">{{ String(index + 1).padStart(2, '0') }}</span>
        </div>
        <h3>{{ item.title }}</h3>
        <p>{{ item.body }}</p>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.pack-promise {
  display: grid;
  grid-template-columns: minmax(0, 4fr) minmax(0, 7fr);
  gap: clamp(32px, 5vw, 80px);
  align-items: start;
  margin-top: clamp(72px, 9vw, 128px);
}
.promise-kicker {
  display: flex;
  align-items: center;
  gap: 12px;
  color: #bdb8b9;
  font: 550 10px/1.4 var(--pricing-sans);
  letter-spacing: .18em;
  text-transform: uppercase;
}
.promise-kicker::before { content: ''; width: 27px; height: 2px; background: var(--ember, #ff7653); }
.promise-intro h2 {
  margin: 16px 0 0;
  color: var(--pricing-paper);
  font: 400 clamp(38px, 3.9vw, 58px)/1 var(--pricing-serif);
  letter-spacing: -.045em;
  text-wrap: balance;
}
.promise-intro h2 em {
  display: block;
  margin-top: 4px;
  color: #ffc5ac;
  font-family: Georgia, 'Times New Roman', serif;
  font-weight: 400;
}

.promise-grid {
  position: relative;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  margin: 0;
  padding: 0;
  list-style: none;
  border: 1px solid #ffffff14;
  border-radius: 18px;
  background:
    radial-gradient(ellipse 60% 80% at 0% 0%, #ff8a5c0d, transparent 70%),
    radial-gradient(ellipse 60% 80% at 100% 100%, #7aa8ff0b, transparent 70%),
    #ffffff04;
  overflow: hidden;
}
/* A quiet, static spectrum hairline that echoes the packs without their motion. */
.promise-grid::before {
  content: '';
  position: absolute;
  inset: 0 12% auto;
  height: 1px;
  background: linear-gradient(90deg, transparent, #ffae8166 22%, #cfafff66 50%, #9ddcfb66 78%, transparent);
}
.promise-item {
  display: grid;
  align-content: start;
  gap: 8px;
  padding: clamp(22px, 2.4vw, 34px);
}
.promise-item:nth-child(even) { border-left: 1px solid #ffffff0f; }
.promise-item:nth-child(n + 3) { border-top: 1px solid #ffffff0f; }
.promise-mark { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
.promise-icon {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border: 1px solid #ffffff17;
  border-radius: 10px;
  background: #ffffff08;
  color: #ffc5ac;
}
.promise-item:nth-child(2) .promise-icon { color: #d8c1ff; }
.promise-item:nth-child(3) .promise-icon { color: #b5e4fb; }
.promise-item:nth-child(4) .promise-icon { color: #f6dfb2; }
.promise-icon > span { width: 17px; height: 17px; }
.promise-number { color: #ffffff38; font: italic 400 15px/1 var(--pricing-serif); font-variant-numeric: tabular-nums; }
.promise-item h3 { margin: 0; color: var(--pricing-paper); font: 550 16px/1.3 var(--pricing-sans); letter-spacing: -.01em; }
.promise-item p { max-width: 34ch; color: #aaa6a8; font-size: 14px; line-height: 1.55; text-wrap: pretty; }

@media (max-width: 980px) {
  .pack-promise { grid-template-columns: 1fr; gap: 28px; }
}
@media (max-width: 560px) {
  .promise-grid { grid-template-columns: 1fr; }
  .promise-item:nth-child(even) { border-left: 0; }
  .promise-item + .promise-item { border-top: 1px solid #ffffff0f; }
  .promise-mark { margin-bottom: 8px; }
}
@media (forced-colors: active) {
  .promise-grid { border-color: CanvasText; }
}
</style>
