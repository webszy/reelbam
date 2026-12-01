import { getRequestHeaders, sendWebResponse } from 'h3'
import { ownedOutput, outputResponse } from '../../../../packages/data/src/video/creations'
import { isImageAssetId } from '../../../../packages/video-core/src/input-image'
import { deleteOwnedImage, inputPhotoResponse } from '../../../../packages/data/src/video/images'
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
  const asset = await ownedOutput(getDatabase(event), user.id, id)
  if (!asset) throw createError({ statusCode: 404 })
  const headers = new Headers()
  for (const [name, value] of Object.entries(getRequestHeaders(event))) if (value !== undefined) headers.set(name, value)
  const response = await outputResponse(asset, bucket, headers, getQuery(event).download === '1', event.method === 'HEAD')
    .catch(() => new Response(null, { status: 503, headers: { 'cache-control': 'private, no-store' } }))
  return sendWebResponse(event, response)
})
