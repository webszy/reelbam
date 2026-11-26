<script setup lang="ts">
const props = withDefaults(defineProps<{
  background?: 'light' | 'dark'
  variant?: 'full' | 'symbol'
  height?: number
  compactOnMobile?: boolean
}>(), { background: 'light', variant: 'full', height: 25 })

const source = computed(() => props.variant === 'symbol'
  ? '/brand/symbol.svg'
  : `/brand/logo-${props.background}-bg.svg`)
</script>

<template>
  <picture class="brand-logo">
    <source v-if="compactOnMobile && variant === 'full'" media="(max-width: 420px)" srcset="/brand/symbol.svg" width="32" height="32">
    <img :src="source" alt="ReelBam" :width="variant === 'symbol' ? height : Math.round(height * 1862 / 337)" :height="height" :style="{ height: height + 'px' }">
  </picture>
</template>

<style scoped>
.brand-logo, .brand-logo img { display: block; }
.brand-logo img { width: auto; }
</style>
