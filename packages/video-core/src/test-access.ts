export interface TestGenerationSettings {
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
  return testGenerationEnabled(env) && !!userId && (env.GENERATION_TEST_USER_IDS ?? '').split(',').some(id => id.trim() === userId)
}

export function generationBudget(env: TestGenerationSettings) {
  function limit(value: string | undefined) {
    const n = Number(value)
    return value && /^\d+$/.test(value) && Number.isSafeInteger(n) && n > 0 ? n : 0
  }
  return { maxConcurrent: limit(env.GENERATION_MAX_CONCURRENT_TASKS), dailyMicros: limit(env.GENERATION_DAILY_BUDGET_MICROS),
    maxTaskMicros: limit(env.GENERATION_MAX_TASK_COST_MICROS) }
}
