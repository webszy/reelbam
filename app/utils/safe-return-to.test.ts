import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createMemoryHistory, createRouter } from 'vue-router'
import { resolveSafeReturnTo } from './safe-return-to.ts'

const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/', name: 'index' },
    { path: '/pricing', name: 'pricing' },
    { path: '/templates', name: 'templates' },
    { path: '/templates/:slug', name: 'templates-slug' },
    { path: '/demo_templates', name: 'demo_templates' },
    { path: '/login', name: 'login' },
  ].map(route => ({ ...route, component: {} })),
})

describe('resolveSafeReturnTo', () => {
  it('preserves the entry page, query string and fragment', () => {
    for (const destination of [
      '/',
      '/templates',
      '/templates/night-walk?source=gallery#create',
      '/demo_templates?template=soft-portrait',
      '/pricing?order=abc&filter=a%2Fb#credits',
    ]) {
      assert.equal(resolveSafeReturnTo(destination, router), destination)
    }
  })

  it('falls back to home for non-page destinations and login loops', () => {
    const rejected = [
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      '/%2f%2fevil.example',
      '/dashboard',
      '/api/me',
      '/pricing/extra',
      'pricing',
      '',
      '   ',
      null,
      undefined,
      42,
      ['/templates', '/pricing'],
      '/login',
      '/LOGIN/?returnTo=%2Fpricing#register',
      '/templates/../login',
      '/templates/..//other.example',
    ]

    for (const value of rejected) {
      assert.equal(resolveSafeReturnTo(value, router), '/')
    }
  })

  it('round-trips a destination inside the separate login page URL', () => {
    const destination = '/demo_templates?template=soft-portrait&caption=a%26b#create'
    const loginLink = router.resolve({ path: '/login', query: { returnTo: destination } })
    const loginRoute = router.resolve(loginLink.href)
    assert.equal(resolveSafeReturnTo(loginRoute.query.returnTo, router), destination)
  })
})
