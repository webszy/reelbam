import { getRequestHeaders, sendWebResponse } from 'h3'
import { ownedOutput, outputResponse, recordOutputAvailability } from '@reelbam/data/video/creations'
import { isImageAssetId } from '@reelbam/video-core/input-image'
import { deleteOwnedImage, inputPhotoResponse } from '@reelbam/data/video/images'
import { getDatabase } from '../../../database/client'
import { requireSameOrigin, videoUser, webVideoEnv } from '../../../utils/video-access'

export default defineEventHandler(async (event) => {
  if (!['GET', 'HEAD', 'DELETE'].includes(event.method)) throw createError({ statusCode: 405 })
  if (event.method === 'DELETE') requireSameOrigin(event)
  const user = await videoUser(event)
  const id = getRouterParam(event, 'id') ?? ''
  const bucket = webVideoEnv(event).VIDEO_BUCKET
  if (!bucket) throw createError({ statusCode: 503 })
  if (event.method === 'DELETE') {
    const result = await deleteOwnedImage(getDatabase(event), bucket, user.id, id, new Date()).catch(() => {
      throw createError({ statusCode: 503, statusMessage: 'Image deletion temporarily unavailable' })
    })
    if (result === 'not_found') throw createError({ statusCode: 404 })
    if (result === 'in_use') throw createError({ statusCode: 409, statusMessage: 'Image is in use by a generation' })
    setResponseStatus(event, 204)
    return null
  }
  if (isImageAssetId(id)) {
    const image = await inputPhotoResponse(getDatabase(event), bucket, user.id, id, event.method === 'HEAD')
      .catch(() => new Response(null, { status: 503, headers: { 'cache-control': 'private, no-store' } }))
    return sendWebResponse(event, image)
  }
  const database = getDatabase(event)
  const asset = await ownedOutput(database, user.id, id)
  if (!asset) throw createError({ statusCode: 404 })
  const headers = new Headers()
  for (const [name, value] of Object.entries(getRequestHeaders(event))) if (value !== undefined) headers.set(name, value)
  const response = await outputResponse(asset, bucket, headers, getQuery(event).download === '1', event.method === 'HEAD')
    .catch(() => new Response(null, { status: 503, headers: { 'cache-control': 'private, no-store' } }))
  if ((response.status === 404 && !asset.outputUnavailable) || ((response.ok || response.status === 304) && asset.outputUnavailable)) {
    // The flag is a library hint. Serve the verified media response even if a concurrent flag write fails.
    await recordOutputAvailability(database, user.id, id, response.status === 404).catch(() => {})
  }
  return sendWebResponse(event, response)
})
