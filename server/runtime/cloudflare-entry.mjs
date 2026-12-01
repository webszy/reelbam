import { toWebHandler } from 'h3'
import cloudflare from 'nitropack/presets/cloudflare/runtime/cloudflare-module'
import { useNitroApp } from 'nitropack/runtime'
import { MAX_IMAGE_BYTES } from '../../packages/data/src/video/images.ts'

const tooLarge = () => Response.json({ statusMessage: 'Image exceeds the upload limit' }, {
  status: 413, headers: { 'cache-control': 'no-store' },
})
const mediaHead = toWebHandler(useNitroApp().h3App)

export default {
  ...cloudflare,
  async fetch(request, env, context) {
    const url = new URL(request.url)
    // Nitro's Node HTTP bridge drops Content-Length on HEAD. Run the same routes and middleware through h3's web adapter.
    if (request.method === 'HEAD' && /^\/api\/video\/(?:assets|input)\/[^/]+\/?$/i.test(url.pathname)) {
      const headers = new Headers(request.headers)
      if (!headers.has('host')) headers.set('host', url.host)
      if (url.protocol === 'https:') headers.set('x-forwarded-proto', 'https')
      return mediaHead(new Request(request, { headers }), {
        cf: request.cf, cloudflare: { request, env, context, url }, waitUntil: promise => context.waitUntil(promise),
      })
    }
    // Nitro's Cloudflare preset buffers POST bodies before it dispatches an h3 route.
    if (request.method !== 'POST' || !/^\/api\/video\/assets\/?$/i.test(url.pathname) || !request.body) {
      return cloudflare.fetch(request, env, context)
    }
    if (Number(request.headers.get('content-length')) > MAX_IMAGE_BYTES) return tooLarge()
    let received = 0
    const body = request.body.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        received += chunk.byteLength
        if (received > MAX_IMAGE_BYTES) controller.error(new Error('image_too_large'))
        else controller.enqueue(chunk)
      },
    }))
    try {
      return await cloudflare.fetch(new Request(request, { body, duplex: 'half' }), env, context)
    }
    catch (error) {
      if (received > MAX_IMAGE_BYTES) return tooLarge()
      throw error
    }
  },
}
