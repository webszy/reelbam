import assert from 'node:assert/strict'
import test from 'node:test'
import { falMediaUrl } from '../../../packages/video-core/src/providers/kling.ts'
import { MOCK_FIXTURE_BYTES } from '../src/fixture.ts'
import { MAX_VIDEO_BYTES, persistRemoteVideo } from '../src/remote-output.ts'
import { Mp4Inspector } from '../src/mp4.ts'
import { OUTPUT_LIMITS, outputMetadata } from '../../../packages/data/src/video/output.ts'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Miniflare } from './local-runtime.mjs'

const url = 'https://v3b.fal.media/files/result.mp4'
const output = { kind: 'remote', url }
const context = { ...OUTPUT_LIMITS, objectKey: 'final', tempKey: 'tmp/a', userId: 'owner', generationId: 'task',
  providerRequestId: 'request', providerId: 'fal', providerModelId: 'kling', assetId: 'asset', expectedHash: null }

function stagingBucket() {
  const counts = { started: 0, aborted: 0, parts: 0 }
  const bucket = {
    async head() { return null },
    async createMultipartUpload() {
      counts.started++
      return {
        async uploadPart(partNumber) { counts.parts++; return { partNumber, etag: 'test' } },
        async complete() { assert.fail('invalid media reached multipart completion') },
        async abort() { counts.aborted++ },
      }
    },
    async get() { assert.fail('invalid media reached the final copy') },
    async put() { assert.fail('invalid media was published') },
    async delete() {},
  }
  return { bucket, counts }
}

test('each media redirect is validated before the next unauthenticated fetch', async () => {
  const { bucket, counts } = stagingBucket()
  const visited = []
  const get = async (href, init) => {
    visited.push(href)
    assert.equal(init.redirect, 'manual')
    assert.equal(new Headers(init.headers).has('authorization'), false)
    return new Response(null, { status: 302, headers: { location: visited.length === 1 ? '/files/next.mp4' : 'https://untrusted.example/file' } })
  }
  await assert.rejects(persistRemoteVideo(bucket, context, output, falMediaUrl, get), /output_url_untrusted/)
  assert.deepEqual(visited, [url, 'https://v3b.fal.media/files/next.mp4'])
  assert.equal(counts.started, 0)
})

test('the processor enforces HTTPS and public hostnames independently of an adapter policy', async () => {
  const { bucket } = stagingBucket()
  for (const address of ['http://media.example/files/video', 'https://localhost/video', 'https://127.0.0.1/video',
    'https://[::1]/video', 'https://x.internal/video', 'https://media.example:444/video', 'https://user:pass@media.example/video']) {
    await assert.rejects(persistRemoteVideo(bucket, context, { ...output, url: address }, url => new URL(url),
      () => assert.fail('unauthorized fetch')), { message: 'output_url_untrusted' })
  }
})

test('MP4 validation spans individual header bytes, extended sizes and a terminal mdat extending to EOF', () => {
  const bytes = Buffer.from(MOCK_FIXTURE_BYTES)
  const mdat = bytes.indexOf('mdat') - 4
  const free = Buffer.alloc(16)
  free.writeUInt32BE(1)
  free.write('free', 4)
  free.writeBigUInt64BE(16n, 8)
  bytes.writeUInt32BE(0, mdat)
  const valid = Buffer.concat([bytes.subarray(0, mdat), free, bytes.subarray(mdat)])
  const inspector = new Mp4Inspector(MAX_VIDEO_BYTES)
  for (let at = 0; at < valid.length; at++) inspector.write(valid.subarray(at, at + 1))
  inspector.finish()
  const malformed = Buffer.from(MOCK_FIXTURE_BYTES)
  malformed.writeUInt32BE(0xffff, malformed.indexOf('hdlr') - 4)
  assert.throws(() => new Mp4Inspector(MAX_VIDEO_BYTES).write(malformed), /invalid_video_output/)
})

test('MIME, declared size, file bytes and a video track are checked before publishing', async () => {
  const audioOnly = Buffer.from(MOCK_FIXTURE_BYTES)
  const handler = audioOnly.indexOf('vide')
  assert.ok(handler > 0)
  audioOnly.write('soun', handler)
  for (const [body, headers, staged] of [
    [MOCK_FIXTURE_BYTES, { 'content-type': 'text/html' }, 0],
    ['{"error":true}', { 'content-type': 'application/json' }, 0],
    [MOCK_FIXTURE_BYTES, { 'content-length': String(MAX_VIDEO_BYTES + 1) }, 0],
    [new Uint8Array(), {}, 1],
    [MOCK_FIXTURE_BYTES.slice(0, -20), {}, 1],
    ['<html>error</html>', { 'content-type': 'video/mp4' }, 1],
    ['this is not an MP4', { 'content-type': 'video/mp4' }, 1],
    [audioOnly, { 'content-type': 'video/mp4' }, 1],
    [MOCK_FIXTURE_BYTES, { 'content-length': String(MOCK_FIXTURE_BYTES.length + 1) }, 1],
  ]) {
    const { bucket, counts } = stagingBucket()
    await assert.rejects(persistRemoteVideo(bucket, context, output, falMediaUrl,
      async () => new Response(body, { headers })), /invalid_video_output|output_too_large|output_length_mismatch/)
    assert.equal(counts.started, staged)
    assert.equal(counts.aborted, staged)
  }
})

test('a chunked response that grows past the byte limit cancels the reader and aborts the upload', async () => {
  const { bucket, counts } = stagingBucket()
  const padding = Buffer.alloc(1024 * 1024)
  padding.writeUInt32BE(padding.length)
  padding.write('free', 4)
  let cancelled = false
  const stream = new ReadableStream({
    start(controller) { controller.enqueue(MOCK_FIXTURE_BYTES) },
    pull(controller) { controller.enqueue(padding) },
    cancel() { cancelled = true },
  })
  await assert.rejects(persistRemoteVideo(bucket, context, output, falMediaUrl,
    async () => new Response(stream)), /output_too_large/)
  assert.ok(counts.parts > 1)
  assert.equal(counts.aborted, 1)
  assert.equal(cancelled, true)
})

test('CDN denial, missing files, backpressure, outages and redirect limits have safe error codes', async () => {
  for (const [status, code] of [[403, 'remote_denied'], [404, 'remote_missing'], [410, 'remote_missing'],
    [429, 'rate_limited'], [503, 'source_unavailable'], [307, 'redirect_limit']]) {
    const { bucket, counts } = stagingBucket()
    let calls = 0
    await assert.rejects(persistRemoteVideo(bucket, context, output, falMediaUrl, async () => {
      calls++
      return new Response(null, { status, headers: { location: url } })
    }), { message: `output_${code}` })
    assert.equal(counts.started, 0)
    assert.equal(calls, status === 307 ? 4 : 1)
  }
})

test('timeout during a stalled body cancels the reader and aborts its multipart upload', async () => {
  const { bucket, counts } = stagingBucket()
  let cancelled = false
  const body = new ReadableStream({ cancel() { cancelled = true } })
  await assert.rejects(persistRemoteVideo(bucket, { ...context, downloadTimeoutMs: 20 }, output, falMediaUrl,
    async () => new Response(body)), { message: 'output_download_timeout' })
  assert.equal(cancelled, true)
  assert.equal(counts.aborted, 1)
})

test('mid-stream disconnect and upload-part failure both abort staging, preserving distinct causes', async () => {
  for (const disconnect of [true, false]) {
    const { bucket, counts } = stagingBucket()
    const create = bucket.createMultipartUpload
    bucket.createMultipartUpload = async () => ({ ...await create(), async uploadPart() { throw new Error('fixture storage failure') } })
    const body = new ReadableStream({
      start(c) { c.enqueue(MOCK_FIXTURE_BYTES) },
      pull(c) { if (disconnect) c.error(new Error('signed detail')); else c.close() },
    })
    await assert.rejects(persistRemoteVideo(bucket, context, output, falMediaUrl, async () => new Response(body)),
      { message: disconnect ? 'output_download_interrupted' : 'storage_unavailable' })
    assert.equal(counts.aborted, 1)
  }
})

test('parallel unknown-length multipart transfers converge on one checked R2 object and refuse conflicting metadata', async () => {
  const require = createRequire(realpathSync(fileURLToPath(new URL('../../../node_modules/wrangler/package.json', import.meta.url))))
  // Keep the final R2-to-R2 copy inside workerd so the source body retains its native length.
  const bundle = await require('esbuild').build({ bundle: true, write: false, format: 'esm', external: ['node:crypto'], stdin: {
    resolveDir: fileURLToPath(new URL('.', import.meta.url)), contents: `
      import { persistRemoteVideo } from '../src/remote-output.ts'
      import { falMediaUrl } from '../../../packages/video-core/src/providers/fal-media.ts'
      import { MOCK_FIXTURE_BYTES } from '../src/fixture.ts'
      export default { async fetch(req, env) {
        const { context, output, network, mode } = await req.json()
        let method
        let firstVersion
        const bucket = {
          head: key => env.R2.head(key), get: key => env.R2.get(key), delete: key => env.R2.delete(key),
          createMultipartUpload(key, options) { method = 'multipart'; return env.R2.createMultipartUpload(key, options) },
          async put(key, body, options) {
            if (key === context.tempKey) {
              method = 'fixed'
              if (mode === 'write-failure') throw Error('fixture write failure')
            }
            if (mode === 'published-concurrently' && key === context.objectKey) {
              firstVersion = (await env.R2.put(key, MOCK_FIXTURE_BYTES, options)).version
            }
            return env.R2.put(key, body, options)
          },
        }
        const request = async () => {
          if (!network) throw Error('unexpected download')
          if (mode) {
            if (mode === 'decoded') return new Response(MOCK_FIXTURE_BYTES, { headers: { 'content-encoding': 'gzip', 'content-length': '123' } })
            const bytes = mode === 'truncated' ? MOCK_FIXTURE_BYTES.slice(0, 100) : MOCK_FIXTURE_BYTES
            return new Response(new ReadableStream({ start(c) { c.enqueue(bytes); c.close() } }),
              { headers: { 'content-type': 'video/mp4', 'content-length': String(MOCK_FIXTURE_BYTES.length) } })
          }
          const padding = Buffer.alloc(5 * 1024 * 1024)
          padding.writeUInt32BE(padding.length)
          padding.write('free', 4)
          return new Response(new ReadableStream({ start(c) { c.enqueue(MOCK_FIXTURE_BYTES); c.enqueue(padding); c.close() } }))
        }
        try { return Response.json({ ...await persistRemoteVideo(bucket, context, output, falMediaUrl, request), method, firstVersion }) }
        catch (e) { return new Response(e.message, { status: 422 }) }
      } }
    ` } })
  const mf = new Miniflare({ modules: true, script: bundle.outputFiles[0].text, r2Buckets: ['R2'], compatibilityDate: '2026-07-28',
    compatibilityFlags: ['nodejs_compat'] })
  try {
    const bucket = await mf.getR2Bucket('R2')
    const padding = Buffer.alloc(5 * 1024 * 1024)
    padding.writeUInt32BE(padding.length)
    padding.write('free', 4)
    const hash = createHash('sha256').update(MOCK_FIXTURE_BYTES).update(padding).digest('hex')
    const persist = async (override, network = false, declared = output, mode) => {
      const response = await mf.dispatchFetch('http://test.local/', { method: 'POST',
        body: JSON.stringify({ context: { ...context, ...override }, network, output: declared, mode }) })
      if (!response.ok) throw new Error(await response.text())
      return response.json()
    }
    const results = await Promise.all(['a', 'b'].map(lease => persist({ tempKey: `tmp/${lease}` }, true)))
    assert.ok(results.every(value => value.contentHash === hash && value.byteSize === padding.length + MOCK_FIXTURE_BYTES.length))
    assert.ok(results.some(value => value.method === 'multipart'))
    assert.deepEqual(results.map(value => value.recovered).sort(), [false, true])
    assert.deepEqual((await bucket.list()).objects.map(row => row.key), ['final'])
    assert.deepEqual((await bucket.head('final')).customMetadata, outputMetadata(context))
    assert.equal((await persist({})).recovered, true)
    for (const override of [{ assetId: 'other' }, { generationId: 'other' }, { providerModelId: 'other' }, { expectedHash: '0'.repeat(64) }]) {
      await assert.rejects(persist(override), /storage_object_mismatch/)
    }
    assert.equal((await persist({}, false, { ...output, fileSize: 10 })).byteSize, padding.length + MOCK_FIXTURE_BYTES.length)
    for (const mode of ['known', 'decoded']) {
      const result = await persist({ objectKey: mode }, true, { ...output, fileSize: MAX_VIDEO_BYTES + 1 }, mode)
      assert.equal(result.byteSize, MOCK_FIXTURE_BYTES.length)
      assert.equal(result.method, mode === 'decoded' ? 'multipart' : 'fixed')
    }
    await bucket.put('legacy', MOCK_FIXTURE_BYTES, { httpMetadata: { contentType: 'video/mp4' },
      sha256: createHash('sha256').update(MOCK_FIXTURE_BYTES).digest('hex') })
    await assert.rejects(persist({ objectKey: 'legacy' }), /storage_object_mismatch/)
    assert.equal((await persist({ objectKey: 'legacy', expectedHash: createHash('sha256').update(MOCK_FIXTURE_BYTES).digest('hex') })).recovered, true)
    for (const [mode, code] of [['truncated', 'output_length_mismatch'], ['write-failure', 'storage_unavailable']]) {
      await assert.rejects(persist({ objectKey: 'fixed' }, true, output, mode), { message: code })
      assert.equal(await bucket.head('fixed'), null)
      assert.equal(await bucket.head(context.tempKey), null)
    }
    assert.equal((await persist({ objectKey: 'fixed' }, true, output, 'known')).method, 'fixed')
    const raced = await persist({ objectKey: 'raced' }, true, output, 'published-concurrently')
    assert.equal(raced.recovered, true)
    assert.equal((await bucket.head('raced')).version, raced.firstVersion)
  }
  finally { await mf.dispose() }
})
