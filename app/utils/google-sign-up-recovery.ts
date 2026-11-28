import { loginCompletionUrl } from './safe-return-to.ts'

type GoogleSignUp = {
  status: string | null
  verifications: { externalAccount: { strategy: string | null } }
  protectCheck: { expiresAt?: number } | null
}

export function googleVerificationExpiry(signUp: GoogleSignUp | undefined) {
  if (signUp?.status !== 'missing_requirements' || signUp.verifications.externalAccount.strategy !== 'oauth_google') return
  const expiresAt = signUp.protectCheck?.expiresAt
  if (typeof expiresAt === 'number' && Number.isFinite(expiresAt)) return expiresAt
}

export function isReturningGoogleSignIn(url: URL, verification?: { strategy: string | null, status: string | null }) {
  const step = url.hash.split('?')[0]
  return (step === '#/create/sso-callback' || step === '#/sso-callback')
    && url.searchParams.get('intent') !== 'signUp'
    && verification?.strategy === 'oauth_google' && verification.status === 'transferable'
}

export function googleRecoveryUrls(page: URL, destination: string) {
  const completion = loginCompletionUrl(page.origin, destination)
  // The modal is mounted on the original page. The standalone login page carries its returnTo explicitly.
  const base = new URL(page.pathname === '/login' ? completion.href : destination, page.origin)
  base.hash = ''
  const step = (path: string) => base.href + '#/' + path
  return {
    redirectUrl: step('create/sso-callback'),
    redirectUrlComplete: completion.href,
    callback: {
      reloadResource: 'signIn' as const,
      transferable: true,
      signInForceRedirectUrl: completion.href,
      signUpForceRedirectUrl: completion.href,
      signInUrl: base.href,
      signUpUrl: step('create'),
      firstFactorUrl: step('factor-one'),
      secondFactorUrl: step('factor-two'),
      resetPasswordUrl: step('reset-password'),
      signInProtectCheckUrl: step('protect-check'),
      signUpProtectCheckUrl: step('create/protect-check'),
      continueSignUpUrl: step('create/continue'),
      verifyEmailAddressUrl: step('create/verify-email-address'),
      verifyPhoneNumberUrl: step('create/verify-phone-number'),
      enterpriseConnectionsUrl: step('create/enterprise-connections'),
    },
  }
}
