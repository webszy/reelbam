import type { H3Event } from 'h3'
import { eq } from 'drizzle-orm'
import { users } from '@reelbam/data/schema'
import { getDatabase } from '../database/client'
import { localVideoOwner, type WebVideoEnv } from '../services/video/access'

export function webVideoEnv(event: H3Event): WebVideoEnv {
  const env = event.context.cloudflare?.env ?? {}
  // The opt-in loopback guest is only for a build without Clerk middleware.
  return typeof event.context.auth === 'function' && env.LOCAL_VIDEO_GUEST === 'true' ? { ...env, LOCAL_VIDEO_GUEST: 'false' } : env
}

export async function videoUser(event: H3Event) {
  setResponseHeader(event, 'cache-control', 'private, no-store')
  const guest = localVideoOwner(webVideoEnv(event))
  if (guest) {
    const db = getDatabase(event)
    const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.id, guest)).limit(1)
    if (!existing) {
      const now = new Date()
      await db.insert(users).values({ id: guest, clerkUserId: guest, createdAt: now, updatedAt: now, lastSeenAt: now }).onConflictDoNothing()
    }
    return { id: guest }
  }
  const auth = event.context.auth?.({ acceptsToken: 'session_token' })
  if (!auth?.isAuthenticated || !auth.userId) throw createError({ statusCode: 401, statusMessage: 'Sign in required' })
  const [user] = await getDatabase(event).select({ id: users.id }).from(users).where(eq(users.clerkUserId, auth.userId)).limit(1)
  if (user) return user
  const { ensureLocalUser } = await import('../services/users')
  return ensureLocalUser(event)
}

export function videoRequestUrl(event: H3Event) {
  const request: Request | undefined = event.context.cloudflare?.request
  return request ? new URL(request.url) : getRequestURL(event)
}

export function requireSameOrigin(event: H3Event) {
  const origin = getRequestHeader(event, 'origin')
  if (getRequestHeader(event, 'sec-fetch-site') === 'cross-site' || (origin && origin !== videoRequestUrl(event).origin)) {
    throw createError({ statusCode: 403, statusMessage: 'Cross-site request refused' })
  }
}
