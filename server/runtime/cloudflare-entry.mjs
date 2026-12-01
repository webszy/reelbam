import cloudflare from 'nitropack/presets/cloudflare/runtime/cloudflare-module'
import { MAX_IMAGE_BYTES } from '../../packages/data/src/video/images.ts'

const tooLarge = () => Response.json({ statusMessage: 'Image exceeds the upload limit' }, {
  status: 413, headers: { 'cache-control': 'no-store' },
})

export default {
  ...cloudflare,
  async fetch(request, env, context) {
    // Nitro's Cloudflare preset buffers POST bodies before it dispatches an h3 route.
    if (request.method !== 'POST' || !/^\/api\/video\/assets\/?$/i.test(new URL(request.url).pathname) || !request.body) {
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
