import { sendWebResponse } from 'h3'
import { videoRequestUrl, webVideoEnv } from '../../../utils/video-access'

export default defineEventHandler(async (event) => {
  const worker = webVideoEnv(event).VIDEO_ENGINE
  const id = getRouterParam(event, 'id') ?? ''
  if (!worker || !['GET', 'HEAD'].includes(event.method) || !/^img_[\w-]+$/.test(id)) throw createError({ statusCode: 404 })
  const url = videoRequestUrl(event)
  url.pathname = `/api/video/input/${id}`
  // A service outage must not send the signed request URL to Nitro's uncaught-error logger.
  const response = await worker.fetch(url.href, { method: event.method }).catch(() =>
    new Response(null, { status: 503, headers: { 'cache-control': 'no-store' } }))
  return sendWebResponse(event, response)
})
