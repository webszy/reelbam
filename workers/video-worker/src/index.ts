import type { VideoQueueBatch, VideoWorkerEnv } from './bindings.ts'
import { runScheduledMaintenance } from './maintenance.ts'
import { consumeQueueBatch } from './queue.ts'
import { submissionTransport } from './generation-runner.ts'
import { serveSignedInput } from './input-media.ts'

export default {
  async queue(batch: VideoQueueBatch, env: VideoWorkerEnv): Promise<void> {
    await consumeQueueBatch(batch, env)
  },
  async scheduled(_controller: unknown, env: VideoWorkerEnv): Promise<void> {
    await runScheduledMaintenance(env)
  },
  async fetch(request: Request, env: VideoWorkerEnv): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/api/video/input/')) return serveSignedInput(request, env)
    if (url.hostname === 'video.internal' && request.method === 'GET' && url.pathname.startsWith('/ready/')) {
      const ready = submissionTransport(env, request.headers.get('x-reelbam-user') ?? '', url.pathname.slice(7))
      const headers = new Headers({ 'cache-control': 'no-store' })
      if (ready) headers.set('x-reelbam-input-max-bytes', String(ready.maxBytes))
      return new Response(null, { status: ready ? 204 : 503, headers })
    }
    return new Response(null, { status: 404 })
  },
}
