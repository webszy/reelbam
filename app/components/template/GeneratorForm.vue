<script setup lang="ts">
import type { TemplateGenerationOptions, TemplateInputField } from '~~/shared/templates'

defineProps<{ fields: readonly TemplateInputField[], options: TemplateGenerationOptions }>()
</script>

<template>
  <TemplatePromptForm :fields="fields" :options="options">
    <button class="tpl-btn" type="submit" data-testid="generate" aria-describedby="generator-availability">
      Generate video
      <span class="tpl-btn-note">Not open yet</span>
    </button>
    <p id="generator-availability" class="tpl-availability" role="status">
      Video generation is not open yet. This button only checks the fields. It does not create a video or use credits.
    </p>
  </TemplatePromptForm>
</template>
