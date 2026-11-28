import type { ModuleOptions } from '@clerk/nuxt'

const clerkConfigured = Boolean(process.env.NUXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() && process.env.NUXT_CLERK_SECRET_KEY?.trim())
const clerkModule: [string, ModuleOptions] = ['@clerk/nuxt', {
  signInUrl: '/login',
  signInFallbackRedirectUrl: '/',
  signUpFallbackRedirectUrl: '/',
}]
const creemPaymentEnabled = process.env.NUXT_CREEM_PAYMENT_ENABLED === 'true'
export default defineNuxtConfig({
  compatibilityDate: '2026-07-24',
  devtools: { enabled: true },
  modules: ['@nuxt/eslint', '@nuxt/ui', ...(clerkConfigured ? [clerkModule] : [])],
  build: { transpile: ['@clerk/nuxt'] },
  css: ['~/assets/css/main.css'],
  nitro: { preset: 'cloudflare-module' },
  runtimeConfig: {
    creemPaymentEnabled,
    wrangler: { configPath: './wrangler.jsonc', persistDir: './.wrangler/state/v3' },
    clerk: { secretKey: '' },
    public: {
      siteName: 'ReelBam', siteUrl: 'http://localhost:3000', siteDescription: 'Explore AI video templates and create videos with ReelBam.',
      clerkConfigured, creemPaymentEnabled,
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
  ui: { fonts: false, colorMode: false },
})
