import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

// Check the operator's three local files ahead of the first paid run. Report field names only.
function settings(path) {
  try { return parseEnv(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')) }
  catch { console.error(`Missing or unreadable: ${path}`); process.exitCode = 1; return {} }
}
function check(ok, field) {
  if (!ok) { console.error(`Check ${field}`); process.exitCode = 1 }
}
const web = settings('.dev.vars')
const video = settings('workers/video-worker/.dev.vars')
const guest = web.LOCAL_VIDEO_GUEST === 'true'
check(guest === (video.LOCAL_VIDEO_GUEST === 'true'), 'both LOCAL_VIDEO_GUEST switches')
if (guest) {
  check(web.GENERATION_TEST_USER_IDS === 'local-video-guests' || /^local-video-[a-f0-9]{64}$/.test(web.GENERATION_TEST_USER_IDS), 'local video guest allowlist')
} else {
  const build = settings('.env')
  for (const field of ['NUXT_PUBLIC_CLERK_PUBLISHABLE_KEY', 'NUXT_CLERK_SECRET_KEY']) {
    check(build[field]?.trim() && build[field] === web[field], `.env and .dev.vars ${field}`)
  }
  check(!build.FAL_KEY, '.env must omit FAL_KEY')
}
check(video.FAL_KEY?.trim(), 'workers/video-worker/.dev.vars FAL_KEY')
check(!web.FAL_KEY, 'FAL_KEY belongs only in workers/video-worker/.dev.vars')
for (const [config, path] of [[web, '.dev.vars'], [video, 'workers/video-worker/.dev.vars']]) {
  for (const [key, value] of Object.entries({ APP_ENVIRONMENT: 'development', ENABLE_REAL_VIDEO_GENERATION: 'false', GENERATION_TEST_ONLY: 'true',
    GENERATION_ENABLE_FAL: 'true', GENERATION_ENABLE_PRO: 'false', GENERATION_MAX_TASK_COST_MICROS: '210000' })) {
    check(config[key] === value, `${path} ${key}`)
  }
}
check(web.GENERATION_TEST_USER_IDS?.trim() && !web.GENERATION_TEST_USER_IDS.includes(',') && web.GENERATION_TEST_USER_IDS === video.GENERATION_TEST_USER_IDS, 'both GENERATION_TEST_USER_IDS (one ReelBam user)')
check(web.GENERATION_MAX_CONCURRENT_TASKS === '1' && web.GENERATION_DAILY_BUDGET_MICROS === '210000', '.dev.vars concurrency and daily budget')
check(video.VIDEO_INPUT_TRANSPORT === 'base64', 'workers/video-worker/.dev.vars VIDEO_INPUT_TRANSPORT')
const limit = video.VIDEO_INPUT_BASE64_MAX_BYTES ?? '5242880'
check(/^\d+$/.test(limit) && Number(limit) > 0 && Number(limit) <= 5242880, 'workers/video-worker/.dev.vars VIDEO_INPUT_BASE64_MAX_BYTES')
if (!process.exitCode) console.log('Local configuration present. Both submission switches are off. Check the D1 budget before enabling.')
