<script setup lang="ts">
const { currentDestination } = useLoginModal()
useSeoMeta({ title: 'Sign in', robots: 'noindex, nofollow' })
</script>
<template><section class="auth-page"><h1>Welcome back.</h1><p>Sign in or create an account to get started.</p><AuthLoginPanel :destination="currentDestination" /></section></template>
