import { getDatabase } from '../../../database/client'
import { videoUser } from '../../../utils/video-access'
import { readGenerationByKey } from '../../../../packages/data/src/video/rows'

export default defineEventHandler(async (event) => {
  const user = await videoUser(event)
  const key = getRequestHeader(event, 'idempotency-key') ?? ''
  if (!/^[\w-]{8,128}$/.test(key)) throw createError({ statusCode: 400 })
  const row = await readGenerationByKey(getDatabase(event), user.id, key)
  return { id: row?.templateId ? row.id : null }
})
