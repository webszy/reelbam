export interface TestGenerationSettings {
  APP_ENVIRONMENT?: string
  LOCAL_VIDEO_GUEST?: string
  ENABLE_REAL_VIDEO_GENERATION?: string
  GENERATION_TEST_ONLY?: string
  GENERATION_TEST_USER_IDS?: string
  GENERATION_ENABLE_FAL?: string
  GENERATION_ENABLE_PRO?: string
  GENERATION_MAX_CONCURRENT_TASKS?: string
  GENERATION_DAILY_BUDGET_MICROS?: string
  GENERATION_MAX_TASK_COST_MICROS?: string
}

export function testGenerationEnabled(env: TestGenerationSettings) {
  return env.ENABLE_REAL_VIDEO_GENERATION === 'true' && env.GENERATION_TEST_ONLY === 'true'
}

export function authorizedTester(env: TestGenerationSettings, userId: string) {
  const ids = (env.GENERATION_TEST_USER_IDS ?? '').split(',').map(id => id.trim())
  const guest = env.APP_ENVIRONMENT === 'development' && env.LOCAL_VIDEO_GUEST === 'true'
    && /^local-video-[0-9a-f]{64}$/.test(userId) && ids.includes('local-video-guests')
  return testGenerationEnabled(env) && !!userId && (ids.includes(userId) || guest)
}

export function generationBudget(env: TestGenerationSettings) {
  function limit(value: string | undefined) {
    const n = Number(value)
    return value && /^\d+$/.test(value) && Number.isSafeInteger(n) && n > 0 ? n : 0
  }
  return { maxConcurrent: limit(env.GENERATION_MAX_CONCURRENT_TASKS), dailyMicros: limit(env.GENERATION_DAILY_BUDGET_MICROS),
    maxTaskMicros: limit(env.GENERATION_MAX_TASK_COST_MICROS) }
}
