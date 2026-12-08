import type { ModuleOptions } from '@clerk/nuxt'
import { fileURLToPath } from 'node:url'

const clerkConfigured = process.env.REELBAM_CLERK_BUILD === '1'
  || Boolean(process.env.NUXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() && process.env.NUXT_CLERK_SECRET_KEY?.trim())
const clerkModule: [string, ModuleOptions] = ['@clerk/nuxt', {
  signInUrl: '/login',
  signInFallbackRedirectUrl: '/',
  signUpFallbackRedirectUrl: '/',
}]
const stripePaymentEnabled = process.env.NUXT_STRIPE_PAYMENT_ENABLED === 'true'
// Local Nuxt dev and the local Clerk build preview the sale. Release builds default to regular prices.
const sale = process.env.REELBAM_CHRISTMAS_SALE ?? String(process.env.NODE_ENV === 'development' || process.env.REELBAM_CLERK_BUILD === '1')
if (sale !== 'true' && sale !== 'false') throw new Error('REELBAM_CHRISTMAS_SALE must be true or false')
const priceSetting = { 'process.env.REELBAM_CHRISTMAS_SALE': JSON.stringify(sale) }
export default defineNuxtConfig({
  compatibilityDate: '2026-07-24',
  devtools: { enabled: true },
  // Exclude the simulator and its mock data from the production route graph.
  ignore: process.env.NODE_ENV === 'development' || process.env.REELBAM_GENERATOR_PREVIEW === '1'
    ? [] : ['**/pages/preview/**'],
  modules: ['@nuxt/eslint', '@nuxt/ui', ...(clerkConfigured ? [clerkModule] : [])],
  build: { transpile: ['@clerk/nuxt'] },
  css: ['~/assets/css/main.css'],
  vite: { define: priceSetting },
  nitro: { preset: 'cloudflare-module', replace: priceSetting },
  hooks: {
    'nitro:config'(config) {
      if (!config.dev && config.preset === 'cloudflare-module') {
        config.entry = fileURLToPath(new URL('./server/runtime/cloudflare-entry.mjs', import.meta.url))
      }
    },
  },
  runtimeConfig: {
    stripePaymentEnabled,
    wrangler: { configPath: './wrangler.jsonc', persistDir: './.wrangler/state/v3' },
    clerk: { secretKey: '' },
    public: {
      siteName: 'ReelBam', siteUrl: 'http://localhost:3000', siteDescription: 'Explore AI video templates and create videos with ReelBam.',
      clerkConfigured, stripePaymentEnabled, generatorPreview: process.env.NODE_ENV === 'development',
      clerk: { publishableKey: '' },
    },
  },
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      viewport: 'width=device-width, initial-scale=1',
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg', sizes: 'any' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png', sizes: '180x180' },
      ],
    },
  },
  typescript: { strict: true, typeCheck: true },
  icon: { clientBundle: { icons: ['lucide:film', 'lucide:play', 'lucide:download', 'lucide:arrow-left-right', 'lucide:trash-2', 'lucide:shield-check'] } },
  ui: { fonts: false, colorMode: false },
})
