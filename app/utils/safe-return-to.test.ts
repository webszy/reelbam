import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createMemoryHistory, createRouter } from 'vue-router'
import { googleRecoveryUrls, googleVerificationExpiry, isReturningGoogleSignIn } from './google-sign-up-recovery.ts'
import { loginCompletionUrl, resolvePendingLoginDestination, resolveSafeReturnTo } from './safe-return-to.ts'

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

describe('Google sign-up recovery', () => {
  const destination = '/templates/christmas-snow-effect?source=gallery&tag=a%2Fb&tag=c#create'
  const page = new URL('https://preview.example/templates/christmas-snow-effect?source=gallery#/create/sso-callback')

  it('requires a dated challenge on an unfinished Google sign-up', () => {
    const google = { status: 'missing_requirements', verifications: { externalAccount: { strategy: 'oauth_google' } }, protectCheck: { expiresAt: 100 } }
    assert.equal(googleVerificationExpiry(google), 100)
    assert.equal(googleVerificationExpiry({ ...google, status: 'complete' }), undefined)
    assert.equal(googleVerificationExpiry({ ...google, protectCheck: null }), undefined)
    assert.equal(googleVerificationExpiry({ ...google, protectCheck: {} }), undefined)
    assert.equal(googleVerificationExpiry({ ...google, verifications: { externalAccount: { strategy: 'oauth_github' } } }), undefined)
  })

  it('only resumes the transferable sign-in on a Google callback', () => {
    const verification = { strategy: 'oauth_google', status: 'transferable' }
    assert.equal(isReturningGoogleSignIn(page, verification), true)
    assert.equal(isReturningGoogleSignIn(new URL('?intent=signUp#/create/sso-callback', page), verification), false)
    assert.equal(isReturningGoogleSignIn(new URL('#/create/protect-check', page), verification), false)
    assert.equal(isReturningGoogleSignIn(page, { ...verification, status: 'unverified' }), false)
    assert.equal(isReturningGoogleSignIn(page, { ...verification, strategy: 'oauth_github' }), false)
  })

  it('keeps both Clerk checks on their own routes and returns to the exact original URL', () => {
    for (const entry of [page, new URL('/login?returnTo=%2Ftemplates', page)]) {
      const { callback, redirectUrl, redirectUrlComplete } = googleRecoveryUrls(entry, destination)
      assert.equal(callback.reloadResource, 'signIn')
      const completion = new URL(redirectUrlComplete)
      assert.equal(completion.origin, page.origin)
      assert.equal(completion.pathname, '/login')
      assert.equal(completion.hash, '')
      assert.equal(completion.searchParams.get('returnTo'), destination)
      assert.equal(callback.signUpForceRedirectUrl, redirectUrlComplete)
      assert.equal(callback.signInForceRedirectUrl, redirectUrlComplete)
      assert.equal(new URL(redirectUrl).hash, '#/create/sso-callback')
      assert.equal(new URL(callback.signInProtectCheckUrl).hash, '#/protect-check')
      const next = new URL(callback.signUpProtectCheckUrl)
      assert.equal(next.hash, '#/create/protect-check')
      assert.equal(next.pathname, entry.pathname)
      if (entry.pathname === '/login') assert.equal(next.searchParams.get('returnTo'), destination)
      else assert.equal(next.search, '?source=gallery&tag=a%2Fb&tag=c')
    }
  })
})

describe('resolveSafeReturnTo', () => {
  it('preserves the entry page, query string and fragment', () => {
    for (const destination of [
      '/',
      '/templates',
      '/templates/christmas-snow-effect?source=gallery#create',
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

  it('restores the business anchor even when the OAuth round trip drops the outer fragment and session storage is empty', async () => {
    const destination = '/templates/christmas-snow-effect?source=gallery&tag=a%2Fb&tag=c%20d#create'
    const completion = loginCompletionUrl('https://preview.example', destination)
    const oauth = new URL('https://preview.example/templates/christmas-snow-effect#/create/sso-callback')
    const params = new URLSearchParams({ sign_in_force_redirect_url: completion.href })
    oauth.hash += '?' + params.toString()
    const returned = new URL(new URLSearchParams(oauth.hash.split('?')[1]).get('sign_in_force_redirect_url')!)
    await router.push(returned.pathname + returned.search)
    assert.equal(resolvePendingLoginDestination(null, router), destination)
  })
})

describe('resolvePendingLoginDestination', () => {
  const saved = '/templates/christmas-snow-effect?source=gallery#create'

  it('keeps the original URL through Google callbacks and verification', async () => {
    for (const callback of [
      '/templates/christmas-snow-effect?source=gallery#/sso-callback',
      '/templates/christmas-snow-effect#/create/sso-callback',
      '/templates/christmas-snow-effect#/create/protect-check',
      '/templates/christmas-snow-effect?source=gallery',
      '/templates/christmas-snow-effect',
      saved,
    ]) {
      await router.push(callback)
      assert.equal(resolvePendingLoginDestination(saved, router), saved)
      assert.equal(resolvePendingLoginDestination(null, router), null)
    }
  })

  it('retains the spelling and order of parameters across a callback', async () => {
    const original = '/pricing?filter=a%2Fb&view=all&filter=c%20d#credit%2Dpacks'
    await router.push('/pricing#/create/sso-callback')
    assert.equal(resolvePendingLoginDestination(original, router), original)
  })

  it('uses a valid explicit returnTo on /login and otherwise restores the pending URL', async () => {
    const explicit = '/pricing?pack=large#credits'
    for (const [returnTo, expected] of [[explicit, explicit], ['/', '/'], ['//other.example', saved]] as const) {
      await router.push({ path: '/login', query: { returnTo }, hash: '#/create/protect-check' })
      assert.equal(resolvePendingLoginDestination(saved, router), expected)
    }
    await router.push('/login')
    assert.equal(resolvePendingLoginDestination(saved, router), saved)
    assert.equal(resolvePendingLoginDestination('/login', router), '/')
    assert.equal(resolvePendingLoginDestination(null, router), '/')
  })

  it('discards a pending login when the user navigates elsewhere', async () => {
    for (const page of ['/pricing#/sso-callback', '/templates/christmas-snow-effect?source=other', '/templates/christmas-snow-effect#about']) {
      await router.push(page)
      assert.equal(resolvePendingLoginDestination(saved, router), null)
    }
  })
})
