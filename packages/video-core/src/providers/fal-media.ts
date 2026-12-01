import { ProviderError } from '../provider.ts'

const fileHosts = new Set(['fal.media', 'v2.fal.media', 'v3.fal.media', 'v3b.fal.media'])

export function falMediaUrl(value: unknown): URL {
  let url: URL
  try { url = new URL(typeof value === 'string' ? value : '') }
  catch { throw new ProviderError('invalid_result', 'Invalid media URL') }
  const falCdn = fileHosts.has(url.hostname) && url.pathname.startsWith('/files/')
  const falBucket = url.hostname === 'storage.googleapis.com' && url.pathname.startsWith('/falserverless/')
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash || !(falCdn || falBucket)) {
    throw new ProviderError('invalid_result', 'Untrusted media URL')
  }
  return url
}
