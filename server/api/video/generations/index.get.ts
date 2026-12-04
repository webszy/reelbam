import { creationFilters, creationPageSize, type CreationFilter } from '../../../../shared/creation'
import { listCreations } from '@reelbam/data/video/creations'
import { getDatabase } from '../../../database/client'
import { videoUser, webVideoEnv } from '../../../utils/video-access'

export default defineEventHandler(async (event) => {
  const user = await videoUser(event)
  const { before: cursor, filter = 'all', ids: selection } = getQuery(event)
  if (!creationFilters.includes(filter as CreationFilter)) throw createError({ statusCode: 400 })
  const ids = typeof selection === 'string' ? selection.split(',') : undefined
  if (selection !== undefined && (!ids || ids.length > creationPageSize || cursor !== undefined || filter !== 'all'
    || ids.some(id => !/^[\w-]{1,128}$/.test(id)))) throw createError({ statusCode: 400 })
  const bucket = webVideoEnv(event).VIDEO_BUCKET
  const match = typeof cursor === 'string' && /^(\d{1,14})\.([\w-]{1,128})$/.exec(cursor)
  if (cursor !== undefined && !match) throw createError({ statusCode: 400 })
  return listCreations(getDatabase(event), user.id, match ? { time: Number(match[1]), id: match[2]! } : undefined, bucket, filter as CreationFilter, ids)
    .catch(() => { throw createError({ statusCode: 503, statusMessage: 'Video library temporarily unavailable' }) })
})
