import { runMaintenance } from '@reelbam/data/video/maintenance'
import type { VideoWorkerEnv } from './bindings.ts'
import { engineDeps } from './generation-runner.ts'

export async function runScheduledMaintenance(env: VideoWorkerEnv): Promise<void> {
  const deps = engineDeps(env)
  await runMaintenance({ ...deps, queue: env.VIDEO_QUEUE })
}
