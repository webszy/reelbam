<script setup lang="ts">
import { formatProductPrice } from '~~/shared/billing-catalog'
import { singleGenerationOffer, type TemplateGenerationOptions, type TemplateInputField, type TemplatePricing } from '~~/shared/templates'

const props = defineProps<{ fields: readonly TemplateInputField[], options: TemplateGenerationOptions, pricing: TemplatePricing }>()
const singleOffer = computed(() => singleGenerationOffer(props.pricing))
</script>

<template>
  <TemplatePromptForm :fields="fields" :options="options">
    <button class="tpl-btn" type="submit" data-testid="generate" aria-describedby="generator-availability">
      Generate video
      <span class="tpl-btn-note">Not open yet</span>
    </button>
    <p id="generator-availability" class="tpl-availability" role="status">
      {{ pricing.creditCost }} Credits<span v-if="singleOffer"> or {{ formatProductPrice(singleOffer) }}</span> per video.
      Generation is not open yet. This button checks your fields without using credits.
    </p>
  </TemplatePromptForm>
</template>
