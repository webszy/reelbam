<script setup lang="ts">
defineProps<{ categories: readonly string[], count: number }>()
const query = defineModel<string>('query', { required: true })
const category = defineModel<string | null>('category', { required: true })
const input = useTemplateRef('input')

function focusSearch() { input.value?.focus() }
function clearSearch() {
  query.value = ''
  focusSearch()
}
defineExpose({ focusSearch })
</script>

<template>
  <div role="search" aria-label="Template library" class="library-search">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
      <circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" />
    </svg>
    <input ref="input" v-model="query" type="search" placeholder="Search templates..." aria-label="Search templates by name">
    <button v-if="query" type="button" aria-label="Clear search" @click="clearSearch"><TemplateMark name="x" /></button>
  </div>
  <div class="library-toolbar">
    <div class="library-categories" role="group" aria-label="Template categories">
      <button type="button" :aria-pressed="category === null" @click="category = null">All templates</button>
      <button v-for="name in categories" :key="name" type="button" :aria-pressed="category === name" @click="category = name">{{ name }}</button>
    </div>
    <p class="library-count" role="status" aria-atomic="true">{{ count }} {{ count === 1 ? 'template' : 'templates' }}</p>
  </div>
</template>

<style scoped>
.library-search {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding-inline: 13px 6px;
  border: 1px solid var(--line);
  border-radius: 5px;
  background: var(--surface);
  color: var(--muted);
}
.library-search:focus-within { border-color: var(--focus-ring); }
.library-search > svg { flex: none; width: 17px; height: 17px; }
.library-search input { flex: 1; min-width: 0; height: 42px; outline: 0; color: var(--paper); font-size: 14px; }
.library-search input::placeholder { color: var(--muted); opacity: 1; }
.library-search input::-webkit-search-cancel-button { appearance: none; }
.library-search button { display: grid; place-items: center; width: 32px; height: 32px; color: var(--subtle); }
.library-search button svg { width: 14px; }
.library-toolbar {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-block: clamp(24px, 2.6vw, 40px) var(--gallery-gap);
  padding-block: 10px;
  border-block: 1px solid var(--line);
}
.library-categories {
  display: flex;
  gap: 3px;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--line) transparent;
}
.library-categories button {
  flex: none;
  min-height: 36px;
  padding-inline: clamp(10px, 1.1vw, 17px);
  border-radius: 4px;
  color: var(--subtle);
  font: 500 13px/1.3 var(--sans);
}
.library-categories button:hover { color: var(--paper); background: var(--surface-raised); }
.library-categories button[aria-pressed='true'] { color: var(--on-primary); background: var(--paper); }
.library-categories button:focus-visible { outline-offset: -2px; }
.library-count { flex: none; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
@media (max-width: 720px) {
  .library-search { margin-top: 20px; }
  .library-search input { font-size: 16px; }
  .library-toolbar { gap: 10px; margin-top: 19px; padding-block: 5px; }
  .library-categories button { min-height: 44px; }
}
</style>
