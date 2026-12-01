import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { Readable } from 'node:stream'
import { once } from 'node:events'

/** Local browser, real h3 media handler and local R2. The fixture cookie supplies the test session. */
export async function browserOutputSmoke(api, assetUrl, expectedHash, filename) {
  const { chromium } = createRequire(import.meta.url)(process.env.REELBAM_PLAYWRIGHT || 'playwright')
  const session = randomUUID()
  const ranges = []
  const server = createServer(async (req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': `session=${session}; HttpOnly; SameSite=Strict` })
      res.end(`<video src="${assetUrl}" controls muted playsinline></video><a href="${assetUrl}?download=1">Download</a>`)
      return
    }
    if (!req.url.startsWith(assetUrl)) { res.writeHead(404).end(); return }
    try {
      const response = await api(req.url, { method: req.method, headers: req.headers }, req.headers.cookie === `session=${session}` ? 'runtime-clerk' : null)
      if (req.headers.range) ranges.push(response.status)
      res.writeHead(response.status, Object.fromEntries(response.headers))
      if (response.body) Readable.fromWeb(response.body).pipe(res)
      else res.end()
    }
    catch { res.writeHead(500).end() }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  let browser
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true })
    const page = await browser.newPage()
    await page.goto(`http://127.0.0.1:${server.address().port}/`)
    await page.locator('video').evaluate(video => video.play())
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0)
    const decoded = await page.locator('video').evaluate(async video => {
      video.pause()
      const seeked = new Promise(resolve => video.addEventListener('seeked', resolve, { once: true }))
      video.currentTime = 0.7
      await seeked
      return { width: video.videoWidth, height: video.videoHeight, duration: video.duration, seek: video.currentTime }
    })
    assert.deepEqual(decoded, { width: 160, height: 90, duration: 1, seek: 0.7 })
    assert.ok(ranges.includes(206))
    const downloadEvent = page.waitForEvent('download')
    await page.getByText('Download', { exact: true }).click()
    const file = await downloadEvent
    assert.equal(file.suggestedFilename(), filename)
    assert.equal(createHash('sha256').update(await readFile(await file.path())).digest('hex'), expectedHash)
    console.info(JSON.stringify({ event: 'browser_output_smoke', browser: browser.version(), ...decoded, rangeStatus: 206, downloadHash: expectedHash }))
  }
  finally {
    try { await browser?.close() }
    finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }
  }
}
