import { falModelRegistry } from './fal-catalog.ts'
import type { ProviderAdapter } from './provider.ts'
import { FalProviderAdapter } from './providers/fal.ts'
import { ProviderRegistry } from './providers/registry.ts'
import { videoMappers } from './mapper-catalog.ts'
import { testGenerationEnabled, type TestGenerationSettings } from './test-access.ts'

/** The web server resolves the same catalog without supplying Worker credentials. */
export function generationCatalog(settings: TestGenerationSettings, secrets: { FAL_KEY?: string } = {}, localAdapters: ProviderAdapter[] = [],
  mappers = videoMappers) {
  const falEnabled = settings.GENERATION_ENABLE_FAL === undefined || settings.GENERATION_ENABLE_FAL === 'true'
  return {
    models: falModelRegistry(settings.GENERATION_ENABLE_PRO === 'true', falEnabled, mappers),
    providers: new ProviderRegistry([
      new FalProviderAdapter({ key: secrets.FAL_KEY ?? '', enabled: falEnabled && testGenerationEnabled(settings), mappers }),
      ...localAdapters,
    ]),
  }
}
