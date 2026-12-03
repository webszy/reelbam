import web from '../.output/server/index.mjs'

// Wrangler sends local scheduled events to the primary worker in a multi-config session.
export default {
  ...web,
  async scheduled(controller, env) {
    await env.VIDEO_ENGINE.scheduled({ cron: controller.cron })
    console.info('Local video maintenance completed')
  },
}
