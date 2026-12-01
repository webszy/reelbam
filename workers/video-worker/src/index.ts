import type { VideoQueueBatch, VideoWorkerEnv } from './bindings.ts'
import { runScheduledMaintenance } from './maintenance.ts'
import { consumeQueueBatch } from './queue.ts'
import { canSubmit } from './generation-runner.ts'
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
      const ready = canSubmit(env, request.headers.get('x-reelbam-user') ?? '', url.pathname.slice(7))
      return new Response(null, { status: ready ? 204 : 503, headers: { 'cache-control': 'no-store' } })
    }
    return new Response(null, { status: 404 })
  },
}
