<script setup lang="ts">
import { legalPolicies } from '~/utils/legal-policies'
</script>
<template>
  <nav class="nav" aria-label="Legal"><NuxtLink v-for="item in legalPolicies" :key="item.path" :to="item.path">{{ item.title }}</NuxtLink></nav>
</template>
