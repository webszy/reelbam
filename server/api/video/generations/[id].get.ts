import { getCreation } from '../../../../packages/data/src/video/creations'
import { getDatabase } from '../../../database/client'
import { videoUser, webVideoEnv } from '../../../utils/video-access'

export default defineEventHandler(async (event) => {
  const user = await videoUser(event)
  const task = await getCreation(getDatabase(event), user.id, getRouterParam(event, 'id') ?? '', webVideoEnv(event).VIDEO_BUCKET)
    .catch(() => { throw createError({ statusCode: 503, statusMessage: 'Video status temporarily unavailable' }) })
  if (!task) throw createError({ statusCode: 404 })
  return task
})
