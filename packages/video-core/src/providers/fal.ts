import type { JsonObject, ProviderJobHandle, RouteSnapshot } from '@reelbam/video-contracts/internal'
import { ProviderError, type ProviderAdapter, type ProviderErrorCode, type ProviderStatus, type ProviderSubmission, type SubmitResult } from '../provider.ts'
import { isRecord } from '../value.ts'
import { falMediaUrl } from './fal-media.ts'
import { videoMappers } from '../mapper-catalog.ts'
import type { MapperRegistry } from '../mappers.ts'

const queueOrigin = 'https://queue.fal.run'
export const FAL_ADAPTER_VERSION = 'fal-queue-v1'
const cost = { kind: 'unknown' } as const

function queueUrl(value: unknown): string {
  let url: URL
  try { url = new URL(typeof value === 'string' ? value : '') }
  catch { throw new ProviderError('invalid_result', 'Invalid queue URL') }
  if (url.origin !== queueOrigin || url.username || url.password || url.hash) throw new ProviderError('invalid_result', 'Untrusted queue URL')
  return url.href
}

function requestUrl(value: unknown, requestId: string, suffix = '') {
  if (typeof value !== 'string' || !value) return
  try {
    const url = new URL(queueUrl(value))
    if (!url.search && url.pathname.endsWith(`/requests/${requestId}${suffix}`)) return url.href
  }
  catch { /* A missing or malformed link cannot identify this job. */ }
}

function classify(status: number, body: Record<string, unknown>): ProviderErrorCode {
  // Only use upstream details for classification; messages can contain prompts and asset URLs.
  const detail = JSON.stringify([body.error_type, body.type, body.detail, body.error]).toLowerCase()
  if (/content_policy|content.policy|safety|moderation/.test(detail)) return 'content_policy'
  if (/cancel/.test(detail)) return 'cancelled'
  if (status === 402 || /balance|exhausted_balance/.test(detail)) return 'provider_balance'
  if (status === 401 || status === 403) return 'authentication_error'
  if (status === 429) return 'rate_limited'
  if (status === 400 || status === 413 || status === 422) return 'invalid_input'
  return 'provider_unavailable'
}

async function jsonRecord(response: Response) {
  const data: unknown = await response.json()
  if (!isRecord(data)) throw new ProviderError('invalid_result', 'Invalid queue response')
  return data
}

export class FalProviderAdapter implements ProviderAdapter {
  readonly id = 'fal'
  readonly adapterVersion = FAL_ADAPTER_VERSION
  readonly submissionIdempotency = 'unsupported' as const
  readonly trustedMediaUrl = falMediaUrl
  readonly requiresModelMappers = true
  private readonly mappers: MapperRegistry
  constructor(private readonly options: { key?: string, enabled?: boolean, request?: typeof fetch, mappers?: MapperRegistry } = {}) {
    this.mappers = options.mappers ?? videoMappers
  }

  readyForSubmission() {
    return this.options.enabled === true && Boolean(this.options.key?.trim())
  }

  private async request(url: unknown, init: RequestInit = {}) {
    const safe = queueUrl(url)
    if (!this.options.key) throw new ProviderError('authentication_error', 'Provider credentials unavailable')
    let response: Response
    try {
      response = await (this.options.request ?? fetch)(safe, { ...init, redirect: 'manual', signal: AbortSignal.timeout(12_000),
        headers: { ...init.headers, Authorization: `Key ${this.options.key}` } })
    }
    catch { throw new ProviderError('provider_timeout', 'Queue request interrupted') }
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel()
      throw new ProviderError('invalid_result', 'Unexpected queue redirect')
    }
    return response
  }

  async submit(input: ProviderSubmission): Promise<SubmitResult> {
    const { snapshot, assets } = input
    const config = snapshot.execution
    const reject = (code: ProviderErrorCode): SubmitResult => ({ kind: 'rejected', failure: { code, message: code } })
    if (!this.options.enabled) return reject('generation_disabled')
    if (!this.options.key?.trim()) return reject('authentication_error')
    if (!config) return reject('invalid_input')
    let body
    try {
      const mapper = this.mappers.validate(snapshot, assets?.image)
      body = JSON.stringify(await mapper.map(snapshot.input, { snapshot, ...assets }))
    }
    catch { return reject('invalid_input') }
    const unknown = (reason: string): SubmitResult => ({ kind: 'unknown', recoveryMetadata: { reason } })
    try {
      const res = await this.request(`${queueOrigin}/${config.endpointId}`, { method: 'POST', body, headers: {
        'Content-Type': 'application/json', 'X-Fal-No-Retry': '1', 'X-Fal-Store-IO': '0',
        'X-Fal-Object-Lifecycle-Preference': '{"expiration_duration_seconds":86400}',
        'X-Fal-Request-Start-Timeout': '3600', 'x-app-fal-disable-fallback': 'true',
      } })
      if (!res.ok) {
        if ([400, 401, 402, 403, 404, 413, 422, 429].includes(res.status)) return reject(classify(res.status, await jsonRecord(res).catch(() => ({}))))
        return unknown('submission_unconfirmed')
      }
      const data = await jsonRecord(res)
      if (typeof data.request_id !== 'string' || !/^[\w-]{1,128}$/.test(data.request_id)) return unknown('missing_request_id')
      // Preserve a known request ID even if fal returns malformed links. Polling never reconstructs them.
      const metadata: Record<string, string | number> = { submittedAtMs: input.submittedAtMs }
      for (const [field, suffix] of Object.entries({ status_url: '/status', response_url: '', cancel_url: '/cancel' })) {
        const url = requestUrl(data[field], data.request_id, suffix)
        if (url) metadata[field] = url
      }
      if (['IN_QUEUE', 'IN_PROGRESS', 'COMPLETED'].includes(String(data.status))) metadata.status = String(data.status)
      return { kind: 'accepted', handle: { providerId: this.id, providerModelId: input.snapshot.providerModelId,
        adapterVersion: this.adapterVersion, jobId: data.request_id, metadata } }
    }
    catch { return unknown('submission_unconfirmed') }
  }

  async getStatus(handle: ProviderJobHandle, snapshot: RouteSnapshot, saveMetadata?: (metadata: JsonObject) => Promise<void>): Promise<ProviderStatus> {
    const observed = await this.request(requestUrl(handle.metadata.status_url, handle.jobId, '/status'))
    if (!observed.ok) {
      await observed.body?.cancel()
      throw new ProviderError(observed.status === 410 ? 'provider_result_expired' : classify(observed.status, {}), 'Status unavailable')
    }
    const data = await jsonRecord(observed).catch(() => { throw new ProviderError('invalid_result', 'Status unavailable') })
    if (data.request_id !== handle.jobId) throw new ProviderError('invalid_result', 'Request identity mismatch')
    const responseUrl = requestUrl(data.response_url, handle.jobId) ?? requestUrl(handle.metadata.response_url, handle.jobId)
    const completed = data.status === 'COMPLETED'
    if ((responseUrl && responseUrl !== handle.metadata.response_url) || (completed && handle.metadata.status !== 'COMPLETED')) {
      await saveMetadata?.({ ...handle.metadata, ...(responseUrl ? { response_url: responseUrl } : {}), ...(completed ? { status: 'COMPLETED' } : {}) })
    }
    if (data.status === 'IN_QUEUE' || data.status === 'IN_PROGRESS') return { state: 'pending', phase: data.status }
    if (data.status !== 'COMPLETED') throw new ProviderError('invalid_result', 'Unknown queue state')
    const failed = (code: ProviderErrorCode): ProviderStatus => ({ state: 'failed', failure: { code, message: code }, cost })
    if (data.error || data.error_type) return failed(classify(0, data))
    const resultStarted = Date.now()
    const response = await this.request(responseUrl)
    if (response.status === 404 || response.status === 410) {
      await response.body?.cancel()
      throw new ProviderError('provider_result_expired', 'Result missing or expired')
    }
    if ([202, 401, 403, 429].includes(response.status) || response.status >= 500) {
      await response.body?.cancel()
      throw new ProviderError('provider_unavailable', 'Result unavailable')
    }
    const result = await jsonRecord(response).catch(() => { throw new ProviderError('invalid_result', 'Invalid result response') })
    if (response.status === 400 && result.detail === 'Request is still in progress') {
      if (result.request_id != null && result.request_id !== handle.jobId) throw new ProviderError('invalid_result', 'Request identity mismatch')
      return { state: 'pending', phase: 'IN_PROGRESS' }
    }
    if (!response.ok || result.error || result.error_type || result.detail) return failed(classify(response.status, result))
    if (!snapshot.execution) throw new ProviderError('invalid_result', 'Output mapper unavailable')
    const mapper = this.mappers.output(snapshot.execution.outputMapper, snapshot.input.mode)
    try {
      const seconds = isRecord(data.metrics) && data.metrics.inference_time
      const output = mapper.map(result, snapshot)
      console.info(JSON.stringify({ event: 'video_provider_result', providerId: this.id, providerModelId: handle.providerModelId,
        providerRequestId: handle.jobId, resultFetchDurationMs: Date.now() - resultStarted,
        ...(typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 ? { inferenceDurationMs: Math.round(seconds * 1000) } : {}) }))
      return { state: 'completed', output, cost,
        ...(typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 ? { inferenceSeconds: seconds } : {}) }
    }
    catch { return failed('invalid_result') }
  }

  async cancel(handle: ProviderJobHandle) {
    const cancelUrl = requestUrl(handle.metadata.cancel_url, handle.jobId, '/cancel')
    if (cancelUrl) {
      const response = await this.request(cancelUrl, { method: 'PUT' })
      if (response.status === 200 && (await jsonRecord(response)).status === 'OK') return { kind: 'confirmed' as const }
    }
    return { kind: 'unknown' as const }
  }
}
