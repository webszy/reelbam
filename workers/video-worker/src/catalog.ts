import { createLocalMockRegistries } from '@reelbam/video-core/development-catalog'
import { MOCK_FIXTURE_ID } from '@reelbam/data/video/protocol'
import { MOCK_FIXTURE_BYTES, MOCK_FIXTURE_SHA256 } from './fixture.ts'

/** Development and test only. Production does not construct a provider. */
export function localMockRegistries(environment: string, clock: { nowMs(): number }) {
  return createLocalMockRegistries(environment, clock, MOCK_FIXTURE_ID)
}

export function localEngineFixture(environment: string) {
  const adapter = localMockRegistries(environment, { nowMs: Date.now }).providers.get('mock-local', 'mock-v1')!
  return { adapter, fixture: { fixtureId: MOCK_FIXTURE_ID, bytes: MOCK_FIXTURE_BYTES, contentType: 'video/mp4', contentHash: MOCK_FIXTURE_SHA256 } }
}
