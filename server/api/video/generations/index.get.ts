import { creationFilters, type CreationFilter } from '../../../../shared/creation'
import { listCreations } from '../../../../packages/data/src/video/creations'
import { getDatabase } from '../../../database/client'
import { videoUser, webVideoEnv } from '../../../utils/video-access'

export default defineEventHandler(async (event) => {
  const user = await videoUser(event)
  const { before: cursor, filter = 'all' } = getQuery(event)
  if (!creationFilters.includes(filter as CreationFilter)) throw createError({ statusCode: 400 })
  const bucket = webVideoEnv(event).VIDEO_BUCKET
  const match = typeof cursor === 'string' && /^(\d{1,14})\.(gen_[\w-]{1,100})$/.exec(cursor)
  if (cursor !== undefined && !match) throw createError({ statusCode: 400 })
  return listCreations(getDatabase(event), user.id, match ? { time: Number(match[1]), id: match[2]! } : undefined, bucket, filter as CreationFilter)
    .catch(() => { throw createError({ statusCode: 503, statusMessage: 'Video library temporarily unavailable' }) })
})
