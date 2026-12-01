import type { VideoObjectStore } from '../../../packages/data/src/video/protocol.ts'
import type { VideoObjectBinding } from './bindings.ts'
import { headVideoObject, persistRemoteVideo } from './remote-output.ts'

export function r2ObjectStore(bucket: VideoObjectBinding): VideoObjectStore {
  return {
    persistRemote: (context, output, trustedUrl) => persistRemoteVideo(bucket, context, output, trustedUrl),
    async put(key, body, contentType, contentHash) {
      await bucket.put(key, body, { httpMetadata: { contentType, cacheControl: 'private, no-store' },
        onlyIf: { etagDoesNotMatch: '*' }, sha256: contentHash })
    },
    head: key => headVideoObject(bucket, key),
    async delete(key) {
      await bucket.delete(key)
    },
    async list(prefix, limit, cursor) {
      const page = await bucket.list({ prefix, limit, ...(cursor ? { cursor } : {}) })
      return { objects: page.objects.map(object => ({ key: object.key, uploadedAtMs: object.uploaded.getTime() })),
        ...(page.truncated && page.cursor ? { cursor: page.cursor } : {}) }
    },
  }
}
