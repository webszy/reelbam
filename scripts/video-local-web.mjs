import web from '../.output/server/index.mjs'
import { createHash, randomUUID } from 'node:crypto'

// Wrangler sends local scheduled events to the primary worker in a multi-config session.
export default {
  ...web,
  async fetch(request, env, context) {
    const url = new URL(request.url)
    if (env.APP_ENVIRONMENT !== 'development' || env.LOCAL_VIDEO_GUEST !== 'true'
      || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return web.fetch(request, env, context)
    const document = request.method === 'GET' && request.headers.get('accept')?.includes('text/html') && !url.pathname.startsWith('/api/')
    const videoApi = url.pathname.startsWith('/api/video/')
    if (!document && !videoApi) return web.fetch(request, env, context)
    if (videoApi && !['GET', 'HEAD'].includes(request.method) && request.headers.get('origin') !== url.origin) {
      return new Response(null, { status: 403 })
    }
    const cookie = /(?:^|;\s*)reelbam_local_video=([a-f0-9-]{36})(?:;|$)/.exec(request.headers.get('cookie') ?? '')?.[1]
    const token = cookie ?? (document ? randomUUID() : null)
    if (!token) return web.fetch(request, env, context)
    const owner = `local-video-${createHash('sha256').update(token).digest('hex')}`
    const response = await web.fetch(request, { ...env, [Symbol.for('reelbam.localVideoOwner')]: owner }, context)
    if (!document) return response
    const page = new Response(response.body, response)
    page.headers.set('cache-control', 'private, no-store')
    if (!cookie) page.headers.append('set-cookie', `reelbam_local_video=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000`)
    return page
  },
  async scheduled(controller, env) {
    await env.VIDEO_ENGINE.scheduled({ cron: controller.cron })
    console.info('Local video maintenance completed')
  },
}
