<script setup lang="ts">
defineProps<{ to?: string, passive?: boolean }>()
const emit = defineEmits<{ select: [] }>()
</script>

<template>
  <NuxtLink v-if="to" :to="to" no-prefetch draggable="false"><slot /></NuxtLink>
  <div v-else-if="passive" role="group" tabindex="-1"><slot /></div>
  <button v-else type="button" @click="emit('select')"><slot /></button>
</template>
