<script setup lang="ts">
defineProps<{ to?: string }>()
const emit = defineEmits<{ preview: [] }>()
</script>

<template>
  <NuxtLink v-if="to" :to="to" no-prefetch draggable="false"><slot /></NuxtLink>
  <button v-else type="button" @click="emit('preview')"><slot /></button>
</template>
